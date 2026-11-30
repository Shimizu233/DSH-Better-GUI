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
//   2. HIDDEN BUILT-IN PRESETS. We wrap `remoteExportList()` (the roster the
//      browser reads) and drop the configured ids, so they vanish from both the
//      new-task picker and Settings -> Agent presets without touching the
//      profile patch. Un-hide by editing HIDDEN_PRESETS and restarting. The
//      model-facing tool still lists them on purpose, so a hidden mode is never
//      unreachable.
//
// The dbg migration deliberately excludes self-heal and every install-tree edit.
// The Client half owns its header UI without modifying official artifacts.

export const name = 'dsh-mode-switch'

// Inject ONLY the tool registry at apply time. `agentPresets` is a host-plane
// service that may publish later; it is resolved through ctx.inject below and
// never in this top-level list (an unresolved top-level inject stalls the whole
// row, and its tools then never appear).
export const inject = ['tools']

/** Preset ids that must not appear in the browser roster. Edit + restart. */
const HIDDEN_PRESETS = new Set(['minimal', 'ptc'])

const LOCKED_CODE = 'agent-preset/locked'

/** @param {any} error */
function isLockedRefusal(error) {
  if (error === null || typeof error !== 'object') return /already started/i.test(String(error))
  const code = error.code ?? error.details?.code
  if (code === LOCKED_CODE) return true
  const message = typeof error.message === 'string' ? error.message : ''
  return /agent-preset\/locked|already started|its agent preset is fixed/i.test(message)
}

/** Serialize per-agent switches so two concurrent fallbacks cannot interleave. */
const queues = new Map()

/** @param {string} agentId @param {() => any} task */
function enqueue(agentId, task) {
  const prev = queues.get(agentId) ?? Promise.resolve()
  const run = prev.then(task, task)
  const guard = run.then(() => void 0, () => void 0)
  queues.set(agentId, guard)
  guard.then(() => { if (queues.get(agentId) === guard) queues.delete(agentId) })
  return run
}

/**
 * Wrap one AgentPresets service instance. Idempotent per instance.
 * @param {any} ap - the live service (`ctx.agentPresets`).
 * @param {any} log - logger.
 * @returns {boolean} whether the instance is patched.
 */
export function patchAgentPresets(ap, log) {
  if (ap === null || typeof ap !== 'object') return false
  if (ap.__dshModeSwitchPatched === true) return true

  const originalSelect = ap.select
  if (typeof originalSelect !== 'function') {
    log?.warn?.('[dsh-mode-switch] agentPresets.select missing; switching stays as shipped')
    return false
  }

  // ── 1) mid-session switching ──────────────────────────────────────────────
  ap.select = function select(/** @type {any} */ agent, /** @type {any} */ agentPreset) {
    const self = this
    return enqueue(agent.id, async () => {
      try {
        // Preferred path: the host's own implementation (its queue, generation
        // short-circuit, event append). On an unguarded release this succeeds
        // and nothing below runs.
        return await originalSelect.call(self, agent, agentPreset)
      } catch (error) {
        if (!isLockedRefusal(error)) throw error
        // Guarded release: reproduce the committed swap minus the turnBoundary
        // check. `recompose` is what the guarded path calls right after its
        // check, so tool re-linking and tools/change stay identical.
        const recompose = self.recompose
        if (typeof recompose !== 'function') {
          log?.warn?.('[dsh-mode-switch] locked switch and no recompose(); re-throwing')
          throw error
        }
        const preset = await recompose.call(self, agent.ctx, agentPreset)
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

  // ── 2) hidden presets (browser roster only) ───────────────────────────────
  const originalRemoteList = ap.remoteExportList
  if (typeof originalRemoteList === 'function' && HIDDEN_PRESETS.size > 0) {
    /** @param {...any} args */
    ap.remoteExportList = async function remoteExportList(...args) {
      const roster = await originalRemoteList.apply(this, args)
      if (roster === null || typeof roster !== 'object' || !Array.isArray(roster.presets)) return roster
      return { ...roster, presets: roster.presets.filter((/** @type {any} */ row) => !HIDDEN_PRESETS.has(row?.id)) }
    }
  }

  ap.__dshModeSwitchPatched = true
  log?.info?.(`[dsh-mode-switch] agentPresets patched (hidden: ${[...HIDDEN_PRESETS].join(', ') || 'none'})`)
  return true
}

// ── tiny self-contained defineTool subset (mirrors dsh-plugin-guard) ─────────
/** @param {any} schema */
function hoistRequired(schema) {
  if (!schema || typeof schema !== 'object') return schema
  if (Array.isArray(schema)) { for (const item of schema) hoistRequired(item); return schema }
  if (schema.type === 'object' && schema.properties && typeof schema.properties === 'object') {
    const required = []
    for (const [key, prop] of Object.entries(schema.properties)) {
      if (prop && prop.required === true) { delete prop.required; required.push(key) }
    }
    if (required.length > 0) schema.required = required
    for (const prop of Object.values(schema.properties)) hoistRequired(prop)
  }
  if (schema.items) hoistRequired(schema.items)
  return schema
}

/** @param {any} spec */
function compileParameters(spec) {
  return hoistRequired({ type: 'object', properties: { ...spec } })
}

/** @param {any} parameters @param {any} args */
function validateArgs(parameters, args) {
  const violations = /** @type {string[]} */ ([])
  const walk = (/** @type {any} */ schema, /** @type {any} */ value, /** @type {string} */ path) => {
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

/** @param {any} options */
function defineTool(options) {
  const parameters = compileParameters(options.parameters || {})
  return {
    name: options.name,
    description: options.description,
    parameters,
    output: {
      schema: hoistRequired(JSON.parse(JSON.stringify(options.output.schema))),
      render: options.output.render,
    },
    async execute(/** @type {any} */ args, /** @type {any} */ exec) {
      const violations = validateArgs(parameters, args === undefined ? {} : args)
      if (violations.length > 0) throw new Error(`invalid arguments: ${violations.join('; ')}`)
      return options.execute(args, exec)
    },
    isConcurrencySafe: options.isConcurrencySafe ?? (() => false),
  }
}

const renderText = (/** @type {any} */ _args, /** @type {any} */ value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]

/** @param {any} agentPresets */
async function listPresetIds(agentPresets) {
  try {
    const rows = await agentPresets.list()
    return Array.isArray(rows) ? rows.map((r) => (typeof r?.id === 'string' ? r.id : '')).filter(Boolean) : []
  } catch { return [] }
}

/** @param {any} agentPresets @param {any} agent */
async function currentPresetId(agentPresets, agent) {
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
 * @param {any} ctx
 * @param {any} log
 * @returns whether the instance is patched.
 */
export function ensurePatched(ctx, log) {
  try {
    const ap = ctx.get?.('agentPresets') ?? ctx.agentPresets
    return patchAgentPresets(ap, log ?? ctx.logger)
  } catch (error) {
    log?.warn?.(`[dsh-mode-switch] ensurePatched failed: ${String(error)}`)
    return false
  }
}

/** @param {any} ctx */
export function apply(ctx) {
  // ── runtime patches on the live service (survive upgrades; no file edits) ──
  ctx.inject(['agentPresets'], (/** @type {any} */ apCtx) => {
    try {
      const ap = apCtx.agentPresets ?? apCtx.get?.('agentPresets')
      patchAgentPresets(ap, ctx.logger)
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-mode-switch] agentPresets patch failed: ${String(error)}`)
    }
  })

  // Bounded retry: a service that publishes late, or an inject that never fires,
  // must not silently leave the host half unpatched. Cheap no-op once patched.
  let attempts = 0
  const timer = setInterval(() => {
    attempts += 1
    if (ensurePatched(ctx, ctx.logger) || attempts >= 40) clearInterval(timer)
  }, 1500)
  if (typeof timer.unref === 'function') timer.unref()
  ctx.effect(() => () => clearInterval(timer), 'dsh-mode-switch: agentPresets patch retry')

  // ── the model-facing tool ─────────────────────────────────────────────────
  const tools = ctx.tools ?? ctx.get('tools')
  if (tools === void 0) {
    ctx.logger?.warn?.('[dsh-mode-switch] tools service unavailable at apply time')
    return
  }

  const tool = defineTool({
    name: 'mode_switch',
    description:
      '把当前会话切换到另一个 agent 预设(模式),例如 neko(猫娘)、standard(标准模式)、cordis(创造模式)、browser(代理模式)。' +
      '切换走宿主 agentPresets.select 路径,成功后本会话的工具与提示词组合变为目标预设,界面上的模式标签会同步更新。' +
      '先不带 preset 用 action=list 查看可用模式。界面被隐藏的模式(如 minimal/ptc)仍会在此列出并可切换。\n' +
      'Switch THIS session to another agent preset (mode). Uses the host agentPresets.select path; the UI mode label updates automatically. ' +
      'Use action=list to enumerate. UI-hidden presets stay reachable here on purpose.',
    parameters: {
      action: {
        type: 'string',
        description: 'list = 只列出可用模式与当前模式(不切换);省略或 "switch" = 执行切换。 list = show available and current modes without switching.',
      },
      preset: {
        type: 'string',
        description: '目标模式 id(如 neko / standard / cordis / browser)。 The target preset id to switch to.',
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
    async execute(/** @type {any} */ rawArgs, /** @type {any} */ exec) {
      const args = rawArgs ?? {}
      const action = typeof args.action === 'string' && args.action !== '' ? args.action : 'switch'
      const agentPresets = ctx.get('agentPresets') ?? ctx.agentPresets
      if (agentPresets === void 0) return { ok: false, message: 'mode_switch: agentPresets service unavailable' }
      // Guarantee the mid-session wrapper is installed before we use the service
      // (covers a boot where the inject callback did not run).
      patchAgentPresets(agentPresets, ctx.logger)
      const agent = exec?.agent
      if (agent === void 0) return { ok: false, message: 'mode_switch: no agent on this execution context' }

      const available = await listPresetIds(agentPresets)
      const current = await currentPresetId(agentPresets, agent)

      if (action === 'list') {
        const hidden = available.filter((id) => HIDDEN_PRESETS.has(id))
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
