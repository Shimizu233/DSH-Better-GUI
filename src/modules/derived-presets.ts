import { createRequire } from 'node:module'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

export const name = 'derived-browser-preset'
export const inject = ['agentPresets']

const require = createRequire(import.meta.url)
const standardPatchPath = require.resolve('@deepseek-ai/dsh-web-app/presets/standard.patch.yml')

export type PromptMode = 'replace' | 'append';

export interface CustomPreset {
  id: string;
  name: string;
  prompt: string;
  mode: PromptMode;
  order?: number;
  description?: string;
}

export interface PluginRow {
  id: string;
  config?: any;
  [key: string]: any;
}

/** Read the shipped standard declaration with DSH's own !!js-aware patch parser. */
export function readStandardConfig(): any {
  const patches = loadOverlayPatches('dsh-derived-presets', standardPatchPath)
  for (const patch of patches) {
    for (const row of patch.insert ?? []) {
      if (row.id === 'preset-standard') return row.config
    }
  }
  throw new Error(`dsh-derived-presets: preset-standard not found in ${standardPatchPath}`)
}

function derivePlugins(transformPersona: (entry: PluginRow) => PluginRow): {base: any; plugins: PluginRow[]} {
  const base = readStandardConfig()
  if (!Array.isArray(base.plugins)) throw new Error('standard preset has no plugins array')
  const plugins = structuredClone(base.plugins).map((entry: PluginRow) => {
    if (entry.id !== 'persona') return entry
    return transformPersona(entry)
  })
  return { base, plugins }
}

/**
 * Clone the complete standard declaration and alter only the persona prompt.
 * replace = custom prefix / no suffix; append = standard prefix / custom suffix.
 * @param spec
 */
export function buildCustomDefinition(spec: CustomPreset) {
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

export function apply(ctx: any, definitions: CustomPreset[] = []) {
  ctx.inject(['agentPresets'], (apCtx: any) => {
    const unregister: Array<() => any> = []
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
