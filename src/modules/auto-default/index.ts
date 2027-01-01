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
 *   1. permissionPresets.defaultSettings()  → 返回 dbg 保存的新会话默认选择。
 *      这是 pinInitialPermission() 为全新会话播种权限值时读取的入口。
 *   2. permissionPresets.catalog()          → defaultOptions 追加「自动审查」，
 *      defaultPreset 报告当前选择（通用设置的权限行据此渲染选项与当前值）。
 *   3. settings.describe()                  → 把 permission 命名空间的
 *      value.defaultPreset 呈现为当前选择，让设置行与实际默认值一致。
 *   4. settings.mutate()                    → 把选择写进 dbg 自己的 volatile
 *      配置。官方 permission.defaultPreset 仅作模块停用时的安全回退，绝不把
 *      官方构造器不认识的 'auto' 写进去。
 *
 * 评审请求覆盖通过公开的 `llm/stream` 中间件安装（同时覆盖直接 stream 与
 * prepareCall 后的 prepared stream）；其余包装在 ctx.effect 内安装并在卸载时还原。
 *
 * 运行时只依赖与 DSH 同版本的 @deepseek-ai/schemastery，用于声明可编辑配置；
 * 其余能力通过宿主服务注入，不修改 DSH 安装目录。
 */

import { writeFileSync } from 'node:fs'
import { installReviewerPromptOverride } from './review.js'
import { readAutoDefaultPreset } from './config.js'

export { Config } from './config.js'

/** Cordis 插件名。 */
export const name = 'dsh-auto-default'
/**
 * 顶层不声明 inject：宿主平面服务在 apply 时刻未必已发布，未解析的 inject
 * 会让整行静默停摆。改用 ctx.inject 延迟解析。
 */
export const inject: string[] = []

interface AutoConfig {
  enabled: boolean
  safePreset: string
  forceNewSessions: boolean
}

/** Auto 预设的机器值。 */
const AUTO = 'auto'

/** 在 defaultOptions 里呈现的 Auto 选项（名称不走 kebab-case，客户端原样显示）。 */
const AUTO_OPTION = {
  value: AUTO,
  name: '自动审查',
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
 * @param raw 插件行的 config 对象。
 * @returns 完整配置。
 */
function readConfig(raw: unknown): AutoConfig {
  const cfg: AutoConfig = { ...DEFAULTS }
  if (raw !== null && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULTS)) {
      const value = (raw as Record<string, unknown>)[key]
      if (value !== undefined) {
        const target: any = cfg
        target[key] = value
      }
    }
  }
  return cfg
}

/**
 * Auto 集成是否处于激活状态（registerAuto 已调用）。
 * @param pp permissionPresets 服务实例。
 * @returns 是否可用。
 */
function autoLive(pp: any): boolean {
  try {
    return pp.autoAdmit !== undefined
  } catch {
    return false
  }
}

/** Read the live user choice without pinning Auto or bypassing validation. */
function currentDefault(pp: any, rootConfig: any, isEnabled: () => boolean): string | undefined {
  if (!isEnabled()) return undefined
  const selected = readAutoDefaultPreset(rootConfig)
  if (selected === AUTO) return autoLive(pp) ? AUTO : undefined
  try {
    return Array.isArray(pp.names) && pp.names.includes(selected) ? selected : undefined
  } catch {
    return undefined
  }
}

/**
 * 用工厂包装实例方法，返回还原函数。原方法不是函数时返回 undefined（特性检测）。
 * @param target 服务实例。
 * @param key 方法名。
 * @param factory 接收已绑定原方法的工厂。
 * @returns 还原函数或 undefined。
 */
function wrapMethod(target: any, key: string, factory: (original: any) => any): (() => void) | undefined {
  const previous = target[key]
  if (typeof previous !== 'function') return undefined
  target[key] = factory(previous.bind(target))
  return () => {
    target[key] = previous
  }
}

/**
 * 安装 permissionPresets 的包装。
 * @param context 已解析 permissionPresets 的 ctx。
 * @param pp 服务实例。
 * @param cfg 插件配置。
 */
function installPermissionWraps(context: any, pp: any, cfg: AutoConfig, rootConfig: any, isEnabled: () => boolean = () => true) {
  context.effect(() => {
    const restores: Array<() => void> = []

    // 1. 新会话默认值。
    const restoreDefault = wrapMethod(pp, 'defaultSettings', (orig: any) => function defaultSettings() {
      const selected = currentDefault(pp, rootConfig, isEnabled)
      return selected === undefined ? orig() : { defaultPreset: selected }
    })
    if (restoreDefault !== undefined) restores.push(restoreDefault)

    // 2. 目录：注册自动审查，同时保留其它默认项与当前选择。
    const restoreCatalog = wrapMethod(pp, 'catalog', (orig: any) => function catalog() {
      const base = orig()
      const options = Array.isArray(base.defaultOptions) ? base.defaultOptions : []
      const showAuto = isEnabled() && autoLive(pp)
      const defaultOptions = showAuto && !options.some((option: any) => option && option.value === AUTO)
        ? [...options, AUTO_OPTION]
        : options
      const selected = currentDefault(pp, rootConfig, isEnabled)
      return { ...base, defaultOptions, defaultPreset: selected ?? base.defaultPreset }
    })
    if (restoreCatalog !== undefined) restores.push(restoreCatalog)

    // 3. 兜底：显式把新会话切到 Auto。
    if (cfg.forceNewSessions) {
      try {
        context.on('session/created', (session: any) => {
          if (!isEnabled() || !autoLive(pp)) return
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
    context.logger?.info?.('auto-default: 新会话默认权限可在自动审查与具名 preset 间切换')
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
 * @param context 已解析 settings 的 ctx。
 * @param settings settings 服务实例。
 * @param pp permissionPresets 服务实例。
 * @param cfg 插件配置。
 */
function installSettingsWraps(context: any, settings: any, pp: any, rootConfig: any, isEnabled: () => boolean = () => true) {
  context.effect(() => {
    const restores: Array<() => void> = []

    // 3. describe：permission 命名空间呈现真实当前选择。
    const restoreDescribe = wrapMethod(settings, 'describe', (orig: any) => function describe(options: any) {
      const rows = orig(options)
      const selected = currentDefault(pp, rootConfig, isEnabled)
      if (!Array.isArray(rows) || selected === undefined) return rows
      let touched = false
      const next = rows.map((row) => {
        if (row === null || typeof row !== 'object' || row.ns !== 'permission') return row
        touched = true
        return { ...row, value: { ...(row.value ?? {}), defaultPreset: selected } }
      })
      return touched ? next : rows
    })
    if (restoreDescribe !== undefined) restores.push(restoreDescribe)

    // 4. mutate：所有默认选择都存入 dbg，官方配置只保留安全回退。
    const restoreMutate = wrapMethod(settings, 'mutate', (orig: any) => async function mutate(ns: string, ops: any[], expectedRevision: any) {
      if (!isEnabled() || ns !== 'permission' || !Array.isArray(ops)) return orig(ns, ops, expectedRevision)
      const remaining = []
      let selected: any
      for (const op of ops) {
        const isDefaultWrite =
          op !== null &&
          typeof op === 'object' &&
          op.op === 'set' &&
          Array.isArray(op.path) &&
          op.path.length === 1 &&
          op.path[0] === 'defaultPreset'
        if (!isDefaultWrite) {
          remaining.push(op)
          continue
        }
        selected = op.value
      }
      if (selected === undefined) return orig(ns, ops, expectedRevision)
      if (typeof selected !== 'string' || !pp.names.includes(selected)) return orig(ns, ops, expectedRevision)
      if (remaining.length > 0) await orig(ns, remaining, expectedRevision)
      return orig('better-gui', [{
        op: 'set', path: ['modules', 'autoDefault', 'defaultPreset'], value: selected,
      }], undefined)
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
 * @param ctx 根上下文。
 */
function maybeWriteProbe(ctx: any) {
  const target = process.env?.DSH_AUTO_DEFAULT_PROBE
  if (typeof target !== 'string' || target === '') return
  // 等自动审查集成完成注册再采样。
  setTimeout(() => {
    const out: Record<string, any> = { at: new Date().toISOString(), plugin: name }
    try {
      const pp = ctx.get?.('permissionPresets')
      if (pp !== undefined && pp !== null) {
        out.autoLive = pp.autoAdmit !== undefined
        out.defaultSettings = pp.defaultSettings()
        const catalog = pp.catalog()
        out.catalogDefaultPreset = catalog.defaultPreset
        out.catalogDefaultOptions = catalog.defaultOptions.map((option: any) => option.value)
      }
      const settings = ctx.get?.('settings')
      if (settings !== undefined && settings !== null) {
        const row = settings.describe().find((entry: any) => entry.ns === 'permission')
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
 * @param ctx 客户端/宿主 cordis 根上下文。
 * @param config 插件行配置。
 */
export function apply(ctx: any, config: any, isEnabled: () => boolean = () => true) {
  const cfg = readConfig(config)
  if (!cfg.enabled || !isEnabled()) {
    ctx.logger?.info?.('auto-default: 已禁用（enabled: false）')
    return
  }
  ctx.inject(['permissionPresets'], (permissionCtx: any) => {
    const pp = permissionCtx.permissionPresets ?? permissionCtx.get?.('permissionPresets')
    if (pp === undefined || pp === null) {
      permissionCtx.logger?.warn?.('auto-default: 拿不到 permissionPresets 服务，未安装')
      return
    }
    // Auto is contributed by an independently loaded official bundle. Install
    // dynamic wrappers even when it has not registered yet; autoLive() is
    // evaluated at call time, so a late registerAuto() must not be missed.
    if (!autoLive(pp)) {
      permissionCtx.logger?.info?.('auto-default: 官方自动审查尚未注册，等待其动态接入')
    }
    installPermissionWraps(permissionCtx, pp, cfg, config, isEnabled)
    permissionCtx.inject(['settings'], (settingsCtx: any) => {
      const settings = settingsCtx.settings ?? settingsCtx.get?.('settings')
      if (settings === undefined || settings === null) return
      if (typeof settings.configure === 'function') {
        settingsCtx.effect(
          () => settings.configure({ auto: false }, ctx.fiber),
          'auto-default: custom settings presentation',
        )
      }
      installSettingsWraps(settingsCtx, settings, pp, config, isEnabled)
    })
    permissionCtx.inject(['llm'], (llmCtx: any) => {
      const llm = llmCtx.llm ?? llmCtx.get?.('llm')
      if (llm === undefined || llm === null) {
        llmCtx.logger?.warn?.('auto-default: 拿不到 llm 服务，评审 Prompt 覆盖未安装')
        return
      }
      installReviewerPromptOverride(llmCtx, llm, config, isEnabled)
    })
    maybeWriteProbe(ctx)
  })
}
