import { createRequire } from 'node:module'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

export const name = 'derived-browser-preset'
export const inject = ['agentPresets']

const require = createRequire(import.meta.url)
const standardPatchPath = require.resolve('@deepseek-ai/dsh-web-app/presets/standard.patch.yml')

/**
 * @typedef {Object} CustomPreset
 * @property {string} id
 * @property {string} name
 * @property {string} prompt
 * @property {'replace' | 'append'} mode
 * @property {number} [order]
 * @property {string} [description]
 */

/** @typedef {{id: string, config?: any, [key: string]: any}} PluginRow */

/** Read the shipped standard declaration with DSH's own !!js-aware patch parser. */
export function readStandardConfig() {
  const patches = loadOverlayPatches('dsh-derived-presets', standardPatchPath)
  for (const patch of patches) {
    for (const row of patch.insert ?? []) {
      if (row.id === 'preset-standard') return row.config
    }
  }
  throw new Error(`dsh-derived-presets: preset-standard not found in ${standardPatchPath}`)
}

/** @param {(entry: PluginRow) => PluginRow} transformPersona */
function derivePlugins(transformPersona) {
  const base = readStandardConfig()
  if (!Array.isArray(base.plugins)) throw new Error('standard preset has no plugins array')
  const plugins = structuredClone(base.plugins).map((/** @type {PluginRow} */ entry) => {
    if (entry.id !== 'persona') return entry
    return transformPersona(entry)
  })
  return { base, plugins }
}

/**
 * Clone the complete standard declaration and alter only the persona prompt.
 * replace = custom prefix / no suffix; append = standard prefix / custom suffix.
 * @param {CustomPreset} spec
 */
export function buildCustomDefinition(spec) {
  const { base, plugins } = derivePlugins((entry) => {
    const config = { ...entry.config }
    if (spec.mode === 'append') config.suffix = spec.prompt
    else {
      config.prefix = spec.prompt
      delete config.suffix
    }
    return { ...entry, config }
  })
  return {
    ...base,
    id: spec.id,
    name: spec.name,
    description: spec.description ?? '自定义 Prompt 预设；工具与配置跟随上游 standard。',
    order: spec.order ?? 20,
    plugins,
  }
}

/** @param {any} ctx @param {CustomPreset[]} definitions */
export function apply(ctx, definitions = []) {
  ctx.inject(['agentPresets'], (/** @type {any} */ apCtx) => {
    const unregister = /** @type {Array<() => any>} */ ([])
    const ready = (async () => {
      for (const definition of definitions) {
        unregister.push(await apCtx.agentPresets.register(buildCustomDefinition(definition)))
      }
      apCtx.logger?.info?.(`[dsh-better-gui] registered ${definitions.length} custom preset(s)`)
    })()
    apCtx.effect(() => async () => {
      await ready.catch(() => undefined)
      await Promise.all(unregister.map((dispose) => dispose()))
    }, 'derived-browser-preset: unregister')
    return ready
  })
}
