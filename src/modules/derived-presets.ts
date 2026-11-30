import { createRequire } from 'node:module'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import {
  DerivedPresetStore,
  normalizeCustomPresets,
  PresetValidationError,
} from './derived-presets-store.js'

export const name = 'derived-presets'
export const ROUTE = '/dsh-better-gui/presets'

const require = createRequire(import.meta.url)
const standardPatchPath = require.resolve('@deepseek-ai/dsh-web-app/presets/standard.patch.yml')
const MAX_BODY_BYTES = 1024 * 1024

export type PromptMode = 'replace' | 'append'

export interface CustomPreset {
  id: string
  name: string
  prompt: string
  mode: PromptMode
  order?: number
  description?: string
}

export interface PluginRow {
  id: string
  config?: any
  [key: string]: any
}

interface Logger {
  info?: (message: string) => void
  warn?: (message: string) => void
}

interface AgentPresetRegistry {
  register(definition: ReturnType<typeof buildCustomDefinition>): Promise<() => Promise<void>>
}

export interface DerivedPresetOptions {
  isEnabled?: () => boolean
  filePath?: string
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Read the shipped standard declaration with DSH's own !!js-aware patch parser. */
export function readStandardConfig(): any {
  const patches = loadOverlayPatches('dsh-better-gui', standardPatchPath)
  for (const patch of patches) {
    for (const row of patch.insert ?? []) {
      if (row.id === 'preset-standard') return row.config
    }
  }
  throw new Error(`dsh-better-gui: preset-standard not found in ${standardPatchPath}`)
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

/** Clone the complete standard declaration and alter only the persona prompt. */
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

/** Serialized registry reconciliation: old revisions are released before replacements mount. */
export class DerivedPresetRegistry {
  private readonly disposers = new Map<string, () => Promise<void>>()
  private current: CustomPreset[] = []
  private signature = '[]'
  private queue: Promise<void> = Promise.resolve()
  private disposed = false

  constructor(private readonly service: AgentPresetRegistry, private readonly logger?: Logger) {}

  get activeIds(): string[] {
    return [...this.disposers.keys()]
  }

  private async uninstall(): Promise<void> {
    const previous = [...this.disposers.values()]
    this.disposers.clear()
    const outcomes = await Promise.allSettled(previous.map(dispose => dispose()))
    const failure = outcomes.find(result => result.status === 'rejected') as PromiseRejectedResult | undefined
    if (failure) throw failure.reason
  }

  private async replace(next: CustomPreset[]): Promise<void> {
    const previous = this.current
    await this.uninstall()
    const installed: Array<() => Promise<void>> = []
    try {
      for (const preset of next) {
        const dispose = await this.service.register(buildCustomDefinition(preset))
        installed.push(dispose)
        this.disposers.set(preset.id, dispose)
      }
      this.current = next
      this.logger?.info?.(`[dsh-better-gui] active custom presets: ${next.map(item => item.id).join(', ') || '(none)'}`)
    } catch (error) {
      await Promise.allSettled(installed.map(dispose => dispose()))
      this.disposers.clear()
      // A validation or ownership failure must not silently erase the working roster.
      try {
        for (const preset of previous) {
          this.disposers.set(preset.id, await this.service.register(buildCustomDefinition(preset)))
        }
        this.current = previous
      } catch (rollbackError) {
        this.current = []
        this.logger?.warn?.(`[dsh-better-gui] preset rollback failed: ${errorMessage(rollbackError)}`)
      }
      throw error
    }
  }

  sync(value: unknown): Promise<void> {
    const next = normalizeCustomPresets(value)
    if (this.disposed) return Promise.resolve()
    const signature = JSON.stringify(next)
    if (signature === this.signature) return Promise.resolve()
    this.signature = signature
    const run = this.queue.then(() => this.replace(next))
    this.queue = run.catch(() => {
      if (this.signature === signature) this.signature = JSON.stringify(this.current)
    })
    return run
  }

  dispose(): Promise<void> {
    if (this.disposed) return this.queue
    this.disposed = true
    this.signature = '[]'
    const run = this.queue.then(async () => {
      await this.uninstall()
      this.current = []
    })
    this.queue = run.catch(() => undefined)
    return run
  }
}

function isLoopback(req: IncomingMessage): boolean {
  const address = req.socket?.remoteAddress
  // Direct test harnesses do not carry a socket address; real HTTP requests do.
  return address === undefined || address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let settled = false
    req.on('data', (chunk: Buffer) => {
      if (settled) return
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) {
        settled = true
        req.pause()
        reject(new PresetValidationError('request body is too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!settled) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', error => {
      if (!settled) reject(error)
    })
  })
}

/** Host storage, settings HTTP API, and live roster lifecycle for custom presets. */
export function apply(ctx: any, options: DerivedPresetOptions = {}): void {
  const isEnabled = options.isEnabled ?? (() => true)
  const store = new DerivedPresetStore(options.filePath)

  ctx.inject(['agentPresets', 'webServer'], (child: any) => {
    const service = child.agentPresets ?? child.get?.('agentPresets')
    const webServer = child.webServer ?? child.get?.('webServer')
    if (!service || !webServer) return
    const registry = new DerivedPresetRegistry(service, child.logger ?? ctx.logger)
    let lastEnabled: boolean | undefined
    let lastError: string | null = null

    const syncFromDisk = async (force = false): Promise<void> => {
      const enabled = isEnabled()
      if (!force && lastEnabled === enabled) return
      lastEnabled = enabled
      try {
        await registry.sync(enabled ? store.read() : [])
        lastError = null
      } catch (error) {
        lastError = errorMessage(error)
        ;(child.logger ?? ctx.logger)?.warn?.(`[dsh-better-gui] custom preset sync failed: ${lastError}`)
      }
    }

    const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      if (!isEnabled()) return sendJson(res, 404, {ok: false, error: 'derived presets module disabled'})
      if (!isLoopback(req)) return sendJson(res, 403, {ok: false, error: 'loopback required'})
      try {
        if (req.method === 'GET' || req.method === 'HEAD') {
          await syncFromDisk(true)
          return sendJson(res, 200, {presets: store.read(), error: lastError})
        }
        if (req.method !== 'POST') return sendJson(res, 405, {ok: false, error: 'method not allowed'})
        let payload: unknown
        try {
          payload = JSON.parse(await readBody(req) || '{}')
        } catch (error) {
          if (error instanceof PresetValidationError) throw error
          return sendJson(res, 400, {ok: false, error: 'request body must be valid JSON'})
        }
        if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
          throw new PresetValidationError('request body must be an object')
        }
        const next = normalizeCustomPresets((payload as Record<string, unknown>).presets)
        const previous = store.read()
        await registry.sync(next)
        try {
          store.replace(next)
        } catch (error) {
          await registry.sync(previous).catch(() => undefined)
          throw error
        }
        lastError = null
        return sendJson(res, 200, {presets: next, error: null})
      } catch (error) {
        lastError = errorMessage(error)
        const status = error instanceof PresetValidationError ? 400 : /duplicate agent preset/i.test(lastError) ? 409 : 500
        return sendJson(res, status, {ok: false, error: lastError})
      }
    }

    child.effect(() => {
      const registration = webServer.register({kind: 'exact', path: ROUTE, handler})
      const off = child.on?.('settings/document-updated', (ns: string) => {
        if (ns === 'better-gui' || ns === 'include:better-gui') void syncFromDisk()
      })
      void syncFromDisk()
      return async () => {
        if (typeof off === 'function') off()
        if (typeof registration === 'function') registration()
        await registry.dispose()
      }
    }, 'dsh-better-gui: derived preset storage and registry')
  })
}
