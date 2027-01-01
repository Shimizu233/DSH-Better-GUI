// dsh-mode-switch — model-facing self-serve agent-preset (mode) switching,
// plus cross-version survival patches that used to require editing the dsh
// install by hand after every upgrade:
//
//   1. MID-SESSION SWITCHING. Host releases ship a `turnBoundary` guard inside
//      `agentPresets.select()` that refuses any session which already produced
//      content. We do NOT edit that file: at boot we wrap the LIVE service
//      instance so a locked refusal falls back to `recompose()` — the very
//      primitive the guarded path calls right after its check. If a future
//      release drops the guard, the original path simply succeeds and the
//      fallback never runs (forward compatible). An upgrade cannot remove it.
//
//   2. DISPLAY-ONLY VISIBILITY. We wrap `remoteExportList()` and hide only
//      official presets explicitly marked in the local presentation config.
//      Ids, composition and custom presets are untouched. The model-facing tool
//      still lists hidden presets on purpose, so a hidden mode stays reachable.
//
// The dbg migration deliberately excludes self-heal and every install-tree edit.
// The Client half shadows the official header label through its public slot
// cell and priority contract, without modifying official artifacts or the DOM.

import type { ModePresentationMap } from '../config.js'

export const name = 'dsh-mode-switch'

const ROSTER_ROUTE = '/dsh-better-gui/mode-roster'
const OFFICIAL_PRESET_IDS = new Set(['standard', 'chat', 'ptc', 'minimal', 'cordis'])

// The unified parent declares the synchronous tools dependency. `agentPresets`
// remains a delayed module-local injection below.

const LOCKED_CODE = 'agent-preset/locked'

/** Official presets have no custom display name in the registry; custom presets always do. */
function isOfficialPreset(row: any): boolean {
  return typeof row?.id === 'string' && row?.name === undefined && OFFICIAL_PRESET_IDS.has(row.id)
}

function findSettingsRow(ctx: any, ns: string): any {
  const settings = ctx?.get?.('settings')
  if (typeof settings?.describe !== 'function') return undefined
  try {
    const rows = settings.describe()
    return Array.isArray(rows) ? rows.find((row: any) => row?.ns === ns) : undefined
  } catch {
    return undefined
  }
}

function hasOfficialChatToggle(ctx: any): boolean {
  return findSettingsRow(ctx, 'ui-agent-preset') !== undefined
}

function readOfficialChatEnabled(ctx: any): boolean | undefined {
  const row = findSettingsRow(ctx, 'ui-agent-preset')
  if (row === undefined) return undefined
  return row?.value?.chatEnabled === true
}

function presetAvailability(ap: any, id: string): string | undefined {
  const value = ap?.definitions?.get?.(id)?.config?.availability
  return typeof value === 'string' ? value : undefined
}

function isLockedRefusal(error: any): boolean {
  if (error === null || typeof error !== 'object') return /already started/i.test(String(error))
  const code = error.code ?? error.details?.code
  if (code === LOCKED_CODE) return true
  const message = typeof error.message === 'string' ? error.message : ''
  return /agent-preset\/locked|already started|its agent preset is fixed/i.test(message)
}

/** Serialize per-agent switches so two concurrent fallbacks cannot interleave. */
const queues = new Map<string, Promise<void>>()

function enqueue(agentId: string, task: () => any): Promise<any> {
  const prev = queues.get(agentId) ?? Promise.resolve()
  const run = prev.then(task, task)
  const guard = run.then(() => void 0, () => void 0)
  queues.set(agentId, guard)
  guard.then(() => { if (queues.get(agentId) === guard) queues.delete(agentId) })
  return run
}

/**
 * Wrap one AgentPresets service instance. Idempotent per instance.
 * @param ap - the live service (`ctx.agentPresets`).
 * @param log - logger.
 * @returns {boolean} whether the instance is patched.
 */
export function patchAgentPresets(
  ap: any,
  log: any,
  isEnabled: () => boolean = () => true,
  readPresentation: () => ModePresentationMap = () => ({}),
  ownerCtx?: any,
): boolean {
  if (ap === null || typeof ap !== 'object') return false
  if (ap.__dshModeSwitchPatched === true) return true

  const originalSelect = ap.select
  if (typeof originalSelect !== 'function') {
    log?.warn?.('[dsh-mode-switch] agentPresets.select missing; switching stays as shipped')
    return false
  }

  // ── 1) mid-session switching ──────────────────────────────────────────────
  ap.select = function select(agent: any, agentPreset: any) {
    const self = this
    if (!isEnabled()) return originalSelect.call(self, agent, agentPreset)
    return enqueue(agent.id, async () => {
      try {
        // Preferred path: the host's own implementation (its queue, generation
        // short-circuit, event append). On an unguarded release this succeeds
        // and nothing below runs.
        return await originalSelect.call(self, agent, agentPreset)
      } catch (error) {
        if (!isLockedRefusal(error)) throw error
        // Guarded release: reproduce the committed swap minus the turnBoundary
        // check. DSH <= 0.4.0 exposes `recompose()`; DSH 0.4.1+ exposes `mount()`.
        let preset: any
        const recompose = self.recompose
        if (typeof recompose === 'function') {
          preset = await recompose.call(self, agent.ctx, agentPreset)
        } else if (typeof self.mount === 'function') {
          const targetId = typeof self.canonicalId === 'function'
            ? self.canonicalId(agentPreset)
            : agentPreset
          preset = await self.mount(agent.ctx, targetId)
          if (typeof self.owner?.emit === 'function') {
            self.owner.emit('tools/change')
          } else if (typeof ownerCtx?.emit === 'function') {
            ownerCtx.emit('tools/change')
          } else if (typeof agent?.ctx?.emit === 'function') {
            agent.ctx.emit('tools/change')
          }
        } else {
          log?.warn?.('[dsh-mode-switch] locked switch and neither recompose() nor mount() available; re-throwing')
          throw error
        }
        if (typeof agent?.session?.append === 'function') {
          agent.session.append('agent-preset/selected', { agentPreset: preset.id })
        } else {
          log?.warn?.('[dsh-mode-switch] composition switched but session log append unavailable')
        }
        log?.info?.(`[dsh-mode-switch] unlocked mid-session switch -> ${preset.id}`)
        return preset.id
      }
    })
  }

  // ── 2) display-only visibility overrides (synced with DSH 0.4.1+ native switches) ──
  const originalOffered = ap.offered
  if (typeof originalOffered === 'function') {
    ap.offered = function offered(id: string) {
      if (!isEnabled()) return originalOffered.call(this, id)
      const def = this.definitions?.get?.(id)?.config
      const availability = def?.availability
      if (availability === 'legacy') return originalOffered.call(this, id)
      if (id === 'chat' && hasOfficialChatToggle(ownerCtx)) return originalOffered.call(this, id)
      if (availability === 'hidden' && isOfficialPreset({ id, name: def?.name })) {
        return readPresentation()[id]?.hidden === false
      }
      if (availability === undefined && isOfficialPreset({ id, name: def?.name })) {
        return originalOffered.call(this, id) && readPresentation()[id]?.hidden !== true
      }
      return originalOffered.call(this, id)
    }
  }

  const originalRemoteList = ap.remoteExportList
  if (typeof originalRemoteList === 'function') {
    ap.__dshModeSwitchOriginalRemoteList = originalRemoteList
    ap.remoteExportList = async function remoteExportList(...args: any[]) {
      const roster = await originalRemoteList.apply(this, args)
      if (!isEnabled()) return roster
      if (typeof originalOffered === 'function') return roster
      if (roster === null || typeof roster !== 'object' || !Array.isArray(roster.presets)) return roster
      const presentation = readPresentation()
      const legacyManaged = typeof roster.legacyEnabled === 'boolean'
      const legacyIds = new Set(Array.isArray(roster.legacyIds) ? roster.legacyIds : [])
      const chatManaged = hasOfficialChatToggle(ownerCtx)
      return {
        ...roster,
        presets: roster.presets.filter((row: any) => {
          if (!isOfficialPreset(row)) return true
          if (legacyManaged && legacyIds.has(row.id)) return true
          if (row.id === 'chat' && chatManaged) return true
          return presentation[row.id]?.hidden !== true
        }),
      }
    }
  }

  ap.__dshModeSwitchPatched = true
  ap.__dshModeSwitchRestore = () => {
    ap.select = originalSelect
    if (typeof originalOffered === 'function') ap.offered = originalOffered
    if (typeof originalRemoteList === 'function') ap.remoteExportList = originalRemoteList
    delete ap.__dshModeSwitchPatched
    delete ap.__dshModeSwitchRestore
    delete ap.__dshModeSwitchOriginalRemoteList
  }
  log?.info?.('[dsh-mode-switch] agentPresets patched with local display overrides')
  return true
}

export function restoreAgentPresets(ap: any): void {
  if (ap === null || ap === undefined) return
  const restore = ap.__dshModeSwitchRestore
  if (typeof restore === 'function') restore()
}

// ── tiny self-contained defineTool subset (mirrors dsh-plugin-guard) ─────────
function hoistRequired(schema: any): any {
  if (!schema || typeof schema !== 'object') return schema
  if (Array.isArray(schema)) { for (const item of schema) hoistRequired(item); return schema }
  if (schema.type === 'object' && schema.properties && typeof schema.properties === 'object') {
    const required = []
    for (const [key, prop] of Object.entries(schema.properties as Record<string, any>)) {
      if (prop && prop.required === true) { delete prop.required; required.push(key) }
    }
    if (required.length > 0) schema.required = required
    for (const prop of Object.values(schema.properties)) hoistRequired(prop)
  }
  if (schema.items) hoistRequired(schema.items)
  return schema
}

function compileParameters(spec: any): any {
  return hoistRequired({ type: 'object', properties: { ...spec } })
}

function validateArgs(parameters: any, args: any): string[] {
  const violations: string[] = []
  const walk = (schema: any, value: any, path: string): void => {
    if (schema.type === 'object') {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        violations.push(`${path || 'value'} must be an object`); return
      }
      if (Array.isArray(schema.required)) {
        for (const key of schema.required) {
          if (value[key] === undefined) violations.push(`${path ? `${path}.` : ''}${key} is required`)
        }
      }
      for (const [key, prop] of Object.entries(schema.properties || {})) {
        if (value[key] !== undefined) walk(prop, value[key], `${path ? `${path}.` : ''}${key}`)
      }
    } else if (schema.type === 'string') {
      if (typeof value !== 'string') violations.push(`${path} must be a string`)
      else if (Array.isArray(schema.enum) && !schema.enum.includes(value)) violations.push(`${path} must be one of: ${schema.enum.join(', ')}`)
    } else if (schema.type === 'boolean') {
      if (typeof value !== 'boolean') violations.push(`${path} must be a boolean`)
    } else if (schema.type === 'array') {
      if (!Array.isArray(value)) violations.push(`${path} must be an array`)
    }
  }
  walk(parameters, args, '')
  return violations
}

function defineTool(options: any): any {
  const parameters = compileParameters(options.parameters || {})
  return {
    name: options.name,
    description: options.description,
    parameters,
    output: {
      schema: hoistRequired(JSON.parse(JSON.stringify(options.output.schema))),
      render: options.output.render,
    },
    async execute(args: any, exec: any) {
      const violations = validateArgs(parameters, args === undefined ? {} : args)
      if (violations.length > 0) throw new Error(`invalid arguments: ${violations.join('; ')}`)
      return options.execute(args, exec)
    },
    isConcurrencySafe: options.isConcurrencySafe ?? (() => false),
  }
}

const renderText = (_args: any, value: any) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]

async function listPresetIds(agentPresets: any): Promise<string[]> {
  try {
    const rows = await agentPresets.list()
    return Array.isArray(rows) ? rows.map((r) => (typeof r?.id === 'string' ? r.id : '')).filter(Boolean) : []
  } catch { return [] }
}

/** @param {any} agentPresets @param {any} agent */
async function currentPresetId(agentPresets: any, agent: any): Promise<string> {
  try {
    if (typeof agentPresets.composedPreset === 'function') {
      const p = agentPresets.composedPreset(agent.ctx)
      if (typeof p === 'string' && p !== '') return p
    }
  } catch { /* fall through */ }
  const projected = agent?.session?.projectionValues?.agentPreset
  return typeof projected === 'string' ? projected : ''
}

/**
 * Resolve the live service and make sure the wrapper is installed.
 * Called from three places so a missed boot-time inject cannot leave the host
 * half unpatched: the ctx.inject callback, a bounded retry timer, and the tool
 * execution path.
 * @param ctx
 * @param log
 * @returns whether the instance is patched.
 */
export function ensurePatched(
  ctx: any,
  log: any,
  isEnabled: () => boolean = () => true,
  readPresentation: () => ModePresentationMap = () => ({}),
): boolean {
  try {
    const ap = ctx.get?.('agentPresets')
    return patchAgentPresets(ap, log ?? ctx.logger, isEnabled, readPresentation, ctx)
  } catch (error) {
    log?.warn?.(`[dsh-mode-switch] ensurePatched failed: ${String(error)}`)
    return false
  }
}

function isLoopback(req: any): boolean {
  const address = req?.socket?.remoteAddress
  return address === undefined || address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/** Read the unfiltered official roster for Settings; never includes custom prompts or definitions. */
async function officialRoster(ap: any, ownerCtx?: any): Promise<any> {
  const list = ap?.__dshModeSwitchOriginalRemoteList ?? ap?.remoteExportList
  if (typeof list !== 'function') throw new Error('agentPresets roster is unavailable')
  const roster = await list.call(ap)
  if (roster === null || typeof roster !== 'object' || !Array.isArray(roster.presets)) return roster
  const defaultIds = new Set(roster.presets.filter((row: any) => row?.isDefault === true).map((row: any) => row.id))
  let officialRows: any[]
  if (typeof ap.list === 'function') {
    const all = await ap.list()
    officialRows = (Array.isArray(all) ? all : [])
      .filter(isOfficialPreset)
      .map((row: any) => {
        const availability = presetAvailability(ap, row.id)
        return {
          ...row,
          ...(defaultIds.has(row.id) ? { isDefault: true } : {}),
          ...(availability === undefined ? {} : { availability }),
        }
      })
  } else {
    const merged = new Map<string, any>()
    for (const row of roster.presets) {
      if (isOfficialPreset(row)) merged.set(row.id, row)
    }
    if (roster.unavailable && typeof roster.unavailable === 'object') {
      for (const [key, value] of Object.entries(roster.unavailable as Record<string, any>)) {
        if (key === 'cordis' && value?.id !== 'cordis') continue
        if (isOfficialPreset(value) && !merged.has(value.id)) {
          const availability = presetAvailability(ap, value.id)
          merged.set(value.id, {
            ...value,
            ...(availability === undefined ? {} : { availability }),
          })
        }
      }
    }
    officialRows = [...merged.values()]
  }
  return {
    ...roster,
    presets: officialRows,
    legacyIds: Array.isArray(roster.legacyIds) ? roster.legacyIds : [],
    ...(typeof roster.legacyEnabled === 'boolean' ? { legacyEnabled: roster.legacyEnabled } : {}),
    chatManagedByHost: hasOfficialChatToggle(ownerCtx),
  }
}

function registerRosterRoute(ctx: any, ap: any, isEnabled: () => boolean): void {
  const webServer = ctx.get?.('webServer')
  if (!webServer || typeof webServer.register !== 'function') return
  ctx.effect(() => {
    const registration = webServer.register({
      kind: 'exact',
      path: ROSTER_ROUTE,
      handler: async (req: any, res: any) => {
        const send = (status: number, value: any) => {
          const body = JSON.stringify(value)
          res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': Buffer.byteLength(body),
          })
          res.end(body)
        }
        if (!isEnabled()) return send(404, { ok: false, error: 'mode switch module disabled' })
        if (!isLoopback(req)) return send(403, { ok: false, error: 'loopback required' })
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          return send(405, { ok: false, error: 'method not allowed' })
        }
        try {
          return send(200, await officialRoster(ap, ctx))
        } catch (error) {
          return send(500, { ok: false, error: error instanceof Error ? error.message : String(error) })
        }
      },
    })
    return () => { if (typeof registration === 'function') registration() }
  }, 'dsh-mode-switch: official roster for display settings')
}

export function apply(
  ctx: any,
  isEnabled: () => boolean = () => true,
  readPresentation: () => ModePresentationMap = () => ({}),
): void {
  // ── runtime patches on the live service (survive upgrades; no file edits) ──
  ctx.inject(['agentPresets'], (apCtx: any) => {
    try {
      const ap = apCtx.agentPresets ?? apCtx.get?.('agentPresets')
      patchAgentPresets(ap, ctx.logger, isEnabled, readPresentation, ctx)
      registerRosterRoute(ctx, ap, isEnabled)
      ctx.effect(() => () => restoreAgentPresets(ap), 'dsh-better-gui: restore agent preset service')
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-mode-switch] agentPresets patch failed: ${String(error)}`)
    }
  })

  // Bounded retry: a service that publishes late, or an inject that never fires,
  // must not silently leave the host half unpatched. Cheap no-op once patched.
  let attempts = 0
  const timer = setInterval(() => {
    attempts += 1
    if (ensurePatched(ctx, ctx.logger, isEnabled, readPresentation) || attempts >= 40) clearInterval(timer)
  }, 1500)
  if (typeof timer.unref === 'function') timer.unref()
  ctx.effect(() => () => clearInterval(timer), 'dsh-mode-switch: agentPresets patch retry')

  // ── the model-facing tool ─────────────────────────────────────────────────
  const tools = ctx.get('tools')
  if (tools === void 0) {
    ctx.logger?.warn?.('[dsh-mode-switch] tools service unavailable at apply time')
    return
  }

  const tool = defineTool({
    name: 'mode_switch',
    description:
      '把当前会话切换到另一个 agent 预设(模式),例如 ptc(智能体模式)、standard(传统模式)。' +
      '切换走宿主 agentPresets.select 路径,成功后本会话的工具与提示词组合变为目标预设,界面上的模式标签会同步更新。' +
      '先不带 preset 用 action=list 查看可用模式。界面被隐藏的模式仍会在此列出并可切换。\n' +
      'Switch THIS session to another agent preset (mode). Uses the host agentPresets.select path; the UI mode label updates automatically. ' +
      'Use action=list to enumerate. UI-hidden presets stay reachable here on purpose.',
    parameters: {
      action: {
        type: 'string',
        description: 'list = 只列出可用模式与当前模式(不切换);省略或 "switch" = 执行切换。 list = show available and current modes without switching.',
      },
      preset: {
        type: 'string',
        description: '目标模式 id(如 ptc / standard)。 The target preset id to switch to.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          current: { type: 'string' },
          target: { type: 'string' },
          available: { type: 'array', items: { type: 'string' } },
          message: { type: 'string' },
        },
      },
      render: renderText,
    },
    async execute(rawArgs: any, exec: any) {
      const args = rawArgs ?? {}
      if (!isEnabled()) return {ok: false, message: 'mode_switch: Better GUI module is disabled'}
      const action = typeof args.action === 'string' && args.action !== '' ? args.action : 'switch'
      const agentPresets = ctx.get('agentPresets')
      if (agentPresets === void 0) return { ok: false, message: 'mode_switch: agentPresets service unavailable' }
      // Guarantee the mid-session wrapper is installed before we use the service
      // (covers a boot where the inject callback did not run).
      patchAgentPresets(agentPresets, ctx.logger, isEnabled, readPresentation, ctx)
      const agent = exec?.agent
      if (agent === void 0) return { ok: false, message: 'mode_switch: no agent on this execution context' }

      const available = await listPresetIds(agentPresets)
      const current = await currentPresetId(agentPresets, agent)

      if (action === 'list') {
        const presentation = readPresentation()
        const chatEnabled = readOfficialChatEnabled(ctx)
        const hidden = available.filter((id) => {
          if (typeof agentPresets.offered === 'function') {
            if (!agentPresets.offered(id)) return true
            if (id === 'chat' && chatEnabled === false && agentPresets.defaultId !== 'chat') return true
            return false
          }
          return presentation[id]?.hidden === true
        })
        return {
          ok: true, current, available,
          message: `当前模式/current: ${current || '(unknown)'}\n可用模式/available: ${available.join(', ') || '(none)'}` +
            (hidden.length > 0 ? `\n(界面隐藏但可用/hidden in UI, still reachable: ${hidden.join(', ')})` : ''),
        }
      }

      const target = typeof args.preset === 'string' ? args.preset.trim() : ''
      if (target === '') {
        return {
          ok: false, current, available,
          message: `mode_switch: 缺少 preset 参数 / missing preset. 可用/available: ${available.join(', ') || '(none)'}`,
        }
      }
      if (available.length > 0 && !available.includes(target)) {
        return {
          ok: false, current, target, available,
          message: `mode_switch: 未知模式 / unknown preset "${target}". 可用/available: ${available.join(', ') || '(none)'}`,
        }
      }

      try {
        const recorded = await agentPresets.select(agent, target)
        return { ok: true, current: recorded, target, available, message: `已切换到 / switched to ${recorded}` }
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        return { ok: false, current, target, available, message: `mode_switch 失败 / failed: ${text}` }
      }
    },
    isConcurrencySafe: () => true,
  })

  const dispose = tools.register(tool)
  ctx.effect(() => dispose, 'dsh-mode-switch: mode_switch tool')
  ctx.logger?.info?.('[dsh-mode-switch] mode_switch tool registered')
}
