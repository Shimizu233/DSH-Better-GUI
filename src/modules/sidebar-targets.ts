import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { SIDEBAR_ROW_KEYS, type SidebarRowKey, type SidebarVisibility } from '../config.js'

export const SIDEBAR_TARGETS_ROUTE = '/dsh-better-gui/sidebar-targets'

export interface SidebarTargetSpec {
  bundles: readonly string[]
  entries: readonly string[]
}

export const SIDEBAR_TARGET_SPECS: Record<SidebarRowKey, SidebarTargetSpec> = {
  agentsAnywhere: {
    bundles: ['@agents-anywhere/dsh-bridge-next'],
    entries: ['@agents-anywhere/dsh-bridge-next'],
  },
  remote: {
    bundles: ['ds-harness-remote'],
    entries: ['ds-harness-remote'],
  },
  guizangDesign: {
    bundles: ['dsh-guizang-design'],
    entries: ['dsh-guizang-design'],
  },
  forgeReview: {
    bundles: ['@deepseek-ai/dsh-experimental-forge-bundle'],
    entries: ['@deepseek-ai/dsh-experimental-client-ui-forge'],
  },
  toolkitDock: {
    bundles: ['dsh-plugin-toolkit'],
    entries: ['dsh-plugin-toolkit'],
  },
}

function readSelectedBundles(ctx: any): Set<string> {
  const profileContext = ctx?.get?.('profileContext')
  const selected = new Set<string>()
  if (typeof profileContext?.dir === 'string' && profileContext.dir !== '') {
    try {
      const manifest = JSON.parse(readFileSync(join(profileContext.dir, 'package.json'), 'utf8'))
      const bundles = manifest?.dsh?.profile?.bundles
      if (Array.isArray(bundles)) {
        for (const name of bundles) {
          if (typeof name === 'string' && name !== '') selected.add(name)
        }
        return selected
      }
    } catch {
      /* fall through to startedBundles */
    }
  }
  const started = profileContext?.startedBundles
  if (started && typeof started[Symbol.iterator] === 'function') {
    for (const name of started) {
      if (typeof name === 'string' && name !== '') selected.add(name)
    }
  }
  return selected
}

/** Detect which built-in sidebar-hider target plugins are installed and enabled on the Host. */
export function detectSidebarTargets(ctx: any): SidebarVisibility {
  const selectedBundles = readSelectedBundles(ctx)
  const matchedEntries = new Set<string>()
  const enabledEntries = new Set<string>()
  const loader = ctx?.get?.('loader')
  if (typeof loader?.entries === 'function') {
    for (const entry of loader.entries()) {
      if (entry?.options?.group) continue
      const moduleName = entry?.options?.name
      if (typeof moduleName !== 'string' || moduleName === '') continue
      matchedEntries.add(moduleName)
      if (!entry.disabled) enabledEntries.add(moduleName)
    }
  }

  const targets = {} as SidebarVisibility
  for (const key of SIDEBAR_ROW_KEYS) {
    const spec = SIDEBAR_TARGET_SPECS[key]
    const hasLoaderEntry = spec.entries.some(name => matchedEntries.has(name))
    if (hasLoaderEntry) {
      targets[key] = spec.entries.some(name => enabledEntries.has(name))
    } else {
      targets[key] = spec.bundles.some(name => selectedBundles.has(name))
    }
  }
  return targets
}

function isLoopback(req: IncomingMessage): boolean {
  const address = req.socket?.remoteAddress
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

/** Expose installed sidebar targets regardless of whether sidebarRowHider is enabled. */
export function apply(ctx: any): void {
  ctx.inject(['webServer'], (child: any) => {
    const webServer = child.webServer ?? child.get?.('webServer')
    if (!webServer || typeof webServer.register !== 'function') return
    child.effect(() => {
      const registration = webServer.register({
        kind: 'exact',
        path: SIDEBAR_TARGETS_ROUTE,
        handler: async (req: IncomingMessage, res: ServerResponse) => {
          if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback required' })
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            return sendJson(res, 405, { ok: false, error: 'method not allowed' })
          }
          return sendJson(res, 200, { targets: detectSidebarTargets(ctx) })
        },
      })
      return () => {
        if (typeof registration === 'function') registration()
      }
    }, 'dsh-better-gui: sidebar targets route')
  })
}
