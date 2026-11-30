/**
 * dsh-auto-default — 让新会话默认使用 Auto review（自动授权审查）。
 *
 * 背景：`@deepseek-ai/dsh-permission-presets` 的 `catalog().defaultOptions`
 * 只包含配置里声明的 presets，`defaultSettings()` 也只认这些名字；Auto 只在
 * `registerAuto()` 集成激活时作为“仅当前会话”的贡献存在。因此上游没有任何
 * 让 Auto 成为新会话默认值的入口。
 *
 * 本插件不改动 dsh 安装目录里的任何文件（那样每次内核升级都会被覆盖），
 * 而是在运行时包住 permissionPresets 与 settings 服务实例上的四个方法：
 *
 *   1. permissionPresets.defaultSettings()  → 返回 { defaultPreset: 'auto' }
 *      这是 pinInitialPermission() 为全新会话播种权限值时读取的入口。
 *   2. permissionPresets.catalog()          → defaultOptions 追加 Auto review，
 *      defaultPreset 报告 'auto'（通用设置的权限行据此渲染选项与当前值）。
 *   3. settings.describe()                  → 把 permission 命名空间的
 *      value.defaultPreset 呈现为 'auto'，让设置行显示 Auto review。
 *   4. settings.mutate()                    → 写 defaultPreset 时把 'auto'
 *      落盘改写为一个合法的具名 preset。宿主构造器只认配置里声明的名字，
 *      若 'auto' 真的写进 profile patch，下次启动会在构造器里抛错（Auto 的
 *      集成此时尚未注册）。这个改写是对该崩溃面的兜底。
 *
 * 所有包装都在 ctx.effect 内安装并在卸载时还原；任一方法在未来版本里消失
 * 时对应包装自动跳过（不抛错），最坏情况退化为“使用宿主自己的默认值”。
 *
 * 运行时只依赖与 DSH 同版本的 @deepseek-ai/schemastery，用于声明可编辑配置；
 * 其余能力通过宿主服务注入，不修改 DSH 安装目录。
 */

import { writeFileSync } from 'node:fs'
import { installReviewerModelOverride } from './review.js'

export { Config } from './config.js'

/** Cordis 插件名。 */
export const name = 'dsh-auto-default'
/**
 * 顶层不声明 inject：宿主平面服务在 apply 时刻未必已发布，未解析的 inject
 * 会让整行静默停摆。改用 ctx.inject 延迟解析。
 */
export const inject = /** @type {string[]} */ ([])

/** @typedef {{enabled: boolean, safePreset: string, forceNewSessions: boolean}} AutoConfig */

/** Auto 预设的机器值。 */
const AUTO = 'auto'

/** 在 defaultOptions 里呈现的 Auto 选项（名称不走 kebab-case，客户端原样显示）。 */
const AUTO_OPTION = {
  value: AUTO,
  name: 'Auto review',
  description:
    '无沙箱运行；每次原生工具调用和 PTC 内层调用前由同一模型进行实验性审查。',
}

/** 插件配置默认值。 */
const DEFAULTS = {
  /** 总开关。false 时完全不安装包装。 */
  enabled: true,
  /** 'auto' 无法落盘时改写成的具名 preset；留空则自动挑选。 */
  safePreset: '',
  /** 兜底：在 session/created 时显式把新会话切到 Auto（默认关，见 README）。 */
  forceNewSessions: false,
}

/**
 * 把行配置规整为已知键的副本。
 * @param {unknown} raw 插件行的 config 对象。
 * @returns 完整配置。
 */
function readConfig(raw) {
  const cfg = /** @type {AutoConfig} */ ({ ...DEFAULTS })
  if (raw !== null && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULTS)) {
      const value = /** @type {Record<string, unknown>} */ (raw)[key]
      if (value !== undefined) {
        /** @type {any} */
        const target = cfg
        target[key] = value
      }
    }
  }
  return cfg
}

/**
 * Auto 集成是否处于激活状态（registerAuto 已调用）。
 * @param {any} pp permissionPresets 服务实例。
 * @returns 是否可用。
 */
function autoLive(pp) {
  try {
    return pp.autoAdmit !== undefined
  } catch {
    return false
  }
}

/**
 * 挑选可以安全落盘的具名 preset。
 * @param {any} pp permissionPresets 服务实例。
 * @param {AutoConfig} cfg 插件配置。
 * @returns preset 名；没有任何配置项时返回 undefined。
 */
function safePresetOf(pp, cfg) {
  let presets
  try {
    presets = pp.presets
  } catch {
    presets = undefined
  }
  if (presets === null || typeof presets !== 'object') return undefined
  if (cfg.safePreset && Object.hasOwn(presets, cfg.safePreset)) return cfg.safePreset
  if (Object.hasOwn(presets, 'danger-full-access')) return 'danger-full-access'
  const first = Object.keys(presets)[0]
  return first
}

/**
 * 用工厂包装实例方法，返回还原函数。原方法不是函数时返回 undefined（特性检测）。
 * @param {any} target 服务实例。
 * @param {string} key 方法名。
 * @param {(original: any) => any} factory 接收已绑定原方法的工厂。
 * @returns 还原函数或 undefined。
 */
function wrapMethod(target, key, factory) {
  const previous = target[key]
  if (typeof previous !== 'function') return undefined
  target[key] = factory(previous.bind(target))
  return () => {
    target[key] = previous
  }
}

/**
 * 安装 permissionPresets 的包装。
 * @param {any} context 已解析 permissionPresets 的 ctx。
 * @param {any} pp 服务实例。
 * @param {AutoConfig} cfg 插件配置。
 */
function installPermissionWraps(context, pp, cfg) {
  context.effect(() => {
    const restores = /** @type {Array<() => void>} */ ([])

    // 1. 新会话默认值。
    const restoreDefault = wrapMethod(pp, 'defaultSettings', (/** @type {any} */ orig) => function defaultSettings() {
      if (autoLive(pp)) return { defaultPreset: AUTO }
      return orig()
    })
    if (restoreDefault !== undefined) restores.push(restoreDefault)

    // 2. 目录：让设置行列出并选中 Auto review。
    const restoreCatalog = wrapMethod(pp, 'catalog', (/** @type {any} */ orig) => function catalog() {
      const base = orig()
      if (!autoLive(pp)) return base
      const options = Array.isArray(base.defaultOptions) ? base.defaultOptions : []
      const defaultOptions = options.some((/** @type {any} */ option) => option && option.value === AUTO)
        ? options
        : [...options, AUTO_OPTION]
      return { ...base, defaultOptions, defaultPreset: AUTO }
    })
    if (restoreCatalog !== undefined) restores.push(restoreCatalog)

    // 3. 兜底：显式把新会话切到 Auto。
    if (cfg.forceNewSessions) {
      try {
        context.on('session/created', (/** @type {any} */ session) => {
          if (!autoLive(pp)) return
          try {
            if (typeof pp.current === 'function' && pp.current(session) === AUTO) return
            pp.set(session, AUTO)
          } catch (error) {
            context.logger?.warn?.(
              `auto-default: 无法把新会话切到 Auto review：${error instanceof Error ? error.message : String(error)}`,
            )
          }
        })
      } catch {
        /* 事件系统不可用时忽略这一层兜底 */
      }
    }

    if (restores.length === 0) {
      context.logger?.warn?.('auto-default: permissionPresets 的方法形状与预期不符，已跳过包装')
      return undefined
    }
    context.logger?.info?.('auto-default: 新会话将默认使用 Auto review')
    return () => {
      for (const restore of restores.reverse()) {
        try {
          restore()
        } catch {
          /* 还原失败不影响进程退出 */
        }
      }
    }
  }, 'auto-default: permissionPresets wrappers')
}

/**
 * 安装 settings 的包装（显示一致性与落盘安全）。
 * @param {any} context 已解析 settings 的 ctx。
 * @param {any} settings settings 服务实例。
 * @param {any} pp permissionPresets 服务实例。
 * @param {AutoConfig} cfg 插件配置。
 */
function installSettingsWraps(context, settings, pp, cfg) {
  context.effect(() => {
    const restores = /** @type {Array<() => void>} */ ([])

    // 3. describe：permission 命名空间的当前默认值呈现为 auto。
    const restoreDescribe = wrapMethod(settings, 'describe', (/** @type {any} */ orig) => function describe(/** @type {any} */ options) {
      const rows = orig(options)
      if (!Array.isArray(rows) || !autoLive(pp)) return rows
      let touched = false
      const next = rows.map((row) => {
        if (row === null || typeof row !== 'object' || row.ns !== 'permission') return row
        touched = true
        return { ...row, value: { ...(row.value ?? {}), defaultPreset: AUTO } }
      })
      return touched ? next : rows
    })
    if (restoreDescribe !== undefined) restores.push(restoreDescribe)

    // 4. mutate：绝不把 'auto' 写进配置（宿主构造器只认具名 preset）。
    const restoreMutate = wrapMethod(settings, 'mutate', (/** @type {any} */ orig) => async function mutate(/** @type {string} */ ns, /** @type {any[]} */ ops, /** @type {any} */ expectedRevision) {
      if (ns !== 'permission' || !Array.isArray(ops)) return orig(ns, ops, expectedRevision)
      const safe = safePresetOf(pp, cfg)
      let touched = false
      const rewritten = []
      for (const op of ops) {
        const isDefaultWrite =
          op !== null &&
          typeof op === 'object' &&
          op.op === 'set' &&
          Array.isArray(op.path) &&
          op.path.length === 1 &&
          op.path[0] === 'defaultPreset'
        if (!isDefaultWrite) {
          rewritten.push(op)
          continue
        }
        touched = true
        if (op.value !== AUTO) {
          rewritten.push(op)
          continue
        }
        if (safe !== undefined) rewritten.push({ ...op, value: safe })
      }
      if (!touched) return orig(ns, ops, expectedRevision)
      if (rewritten.length === 0) return orig(ns, ops, expectedRevision)
      return orig(ns, rewritten, expectedRevision)
    })
    if (restoreMutate !== undefined) restores.push(restoreMutate)

    return () => {
      for (const restore of restores.reverse()) {
        try {
          restore()
        } catch {
          /* 忽略还原失败 */
        }
      }
    }
  }, 'auto-default: settings wrappers')
}

/**
 * 可选自检：设置环境变量 `DSH_AUTO_DEFAULT_PROBE=<文件路径>` 时，在装载后把
 * 服务现状写到该文件。用于安装后无浏览器验证；未设置该变量时没有任何副作用。
 * @param {any} ctx 根上下文。
 */
function maybeWriteProbe(ctx) {
  const target = process.env?.DSH_AUTO_DEFAULT_PROBE
  if (typeof target !== 'string' || target === '') return
  // 等自动审查集成完成注册再采样。
  setTimeout(() => {
    const out = /** @type {Record<string, any>} */ ({ at: new Date().toISOString(), plugin: name })
    try {
      const pp = ctx.get?.('permissionPresets')
      if (pp !== undefined && pp !== null) {
        out.autoLive = pp.autoAdmit !== undefined
        out.defaultSettings = pp.defaultSettings()
        const catalog = pp.catalog()
        out.catalogDefaultPreset = catalog.defaultPreset
        out.catalogDefaultOptions = catalog.defaultOptions.map((/** @type {any} */ option) => option.value)
      }
      const settings = ctx.get?.('settings')
      if (settings !== undefined && settings !== null) {
        const row = settings.describe().find((/** @type {any} */ entry) => entry.ns === 'permission')
        out.describePermission = row === undefined ? null : { revision: row.revision, defaultPreset: row.value?.defaultPreset }
      }
    } catch (error) {
      out.error = error instanceof Error ? error.message : String(error)
    }
    try {
      writeFileSync(target, JSON.stringify(out, null, 2))
    } catch {
      /* 自检写盘失败不影响插件功能 */
    }
  }, 4000)
}

/**
 * 插件入口。
 * @param {any} ctx 客户端/宿主 cordis 根上下文。
 * @param {any} config 插件行配置。
 */
export function apply(ctx, config) {
  const cfg = readConfig(config)
  if (!cfg.enabled) {
    ctx.logger?.info?.('auto-default: 已禁用（enabled: false）')
    return
  }
  ctx.inject(['llm'], (/** @type {any} */ llmCtx) => {
    const llm = llmCtx.llm ?? llmCtx.get?.('llm')
    if (llm === undefined || llm === null) {
      llmCtx.logger?.warn?.('auto-default: 拿不到 llm 服务，评审模型覆盖未安装')
      return
    }
    installReviewerModelOverride(llmCtx, llm, config)
  })
  ctx.inject(['settings'], (/** @type {any} */ settingsCtx) => {
    const settings = settingsCtx.settings ?? settingsCtx.get?.('settings')
    if (typeof settings?.configure !== 'function') return
    settingsCtx.effect(
      () => settings.configure({ auto: false }, ctx.fiber),
      'auto-default: custom settings presentation',
    )
  })
  ctx.inject(['permissionPresets'], (/** @type {any} */ permissionCtx) => {
    const pp = permissionCtx.permissionPresets ?? permissionCtx.get?.('permissionPresets')
    if (pp === undefined || pp === null) {
      permissionCtx.logger?.warn?.('auto-default: 拿不到 permissionPresets 服务，未安装')
      return
    }
    installPermissionWraps(permissionCtx, pp, cfg)
    permissionCtx.inject(['settings'], (/** @type {any} */ settingsCtx) => {
      const settings = settingsCtx.settings ?? settingsCtx.get?.('settings')
      if (settings === undefined || settings === null) return
      installSettingsWraps(settingsCtx, settings, pp, cfg)
    })
    maybeWriteProbe(ctx)
  })
}
