import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CustomPreset, PromptMode } from './derived-presets.js'

export const MAX_CUSTOM_PRESETS = 20
const MAX_ID = 64
const MAX_NAME = 80
const MAX_DESCRIPTION = 240
const MAX_PROMPT = 262144
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const RESERVED_IDS = new Set(['standard', 'chat', 'ptc', 'minimal', 'cordis'])

export class PresetValidationError extends Error {
  override readonly name = 'PresetValidationError'
}

function fail(message: string): never {
  throw new PresetValidationError(message)
}

function text(value: unknown, field: string, max: number, required = true): string {
  if (typeof value !== 'string') fail(`${field} must be a string`)
  const normalized = field === 'prompt' ? value : value.trim()
  if (required && normalized.trim() === '') fail(`${field} must not be empty`)
  if (normalized.length > max) fail(`${field} exceeds ${max} characters`)
  return normalized
}

/** Validate an untrusted settings payload without modifying prompt whitespace. */
export function normalizeCustomPresets(value: unknown): CustomPreset[] {
  if (!Array.isArray(value)) fail('presets must be an array')
  if (value.length > MAX_CUSTOM_PRESETS) fail(`at most ${MAX_CUSTOM_PRESETS} presets are allowed`)
  const ids = new Set<string>()
  return value.map((raw, index) => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) fail(`presets[${index}] must be an object`)
    const input = raw as Record<string, unknown>
    const id = text(input.id, 'id', MAX_ID)
    if (!ID_PATTERN.test(id)) fail(`invalid preset id: ${id}`)
    if (RESERVED_IDS.has(id)) fail(`preset id is reserved: ${id}`)
    if (ids.has(id)) fail(`duplicate preset id: ${id}`)
    ids.add(id)
    const mode = input.mode
    if (mode !== 'replace' && mode !== 'append') fail(`invalid prompt mode for ${id}`)
    const order = input.order === undefined ? 20 : input.order
    if (typeof order !== 'number' || !Number.isInteger(order) || Math.abs(order) > 10000) {
      fail(`invalid order for ${id}`)
    }
    const output: CustomPreset = {
      id,
      name: text(input.name, 'name', MAX_NAME),
      prompt: text(input.prompt, 'prompt', MAX_PROMPT),
      mode: mode as PromptMode,
      order,
    }
    if (input.description !== undefined) {
      const description = text(input.description, 'description', MAX_DESCRIPTION, false)
      if (description !== '') output.description = description
    }
    return output
  })
}

function defaultPath(): string {
  const home = process.env.DSH_HOME?.trim()
  return join(home || join(homedir(), '.dsh'), 'better-gui', 'derived-presets.json')
}

/** Private, atomic JSON storage. Runtime prompts never belong to the package. */
export class DerivedPresetStore {
  readonly filePath: string

  constructor(filePath = defaultPath()) {
    this.filePath = filePath
  }

  read(): CustomPreset[] {
    let source: string
    try {
      source = readFileSync(this.filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(source)
    } catch {
      throw new Error(`Invalid derived preset JSON: ${this.filePath}`)
    }
    if (Array.isArray(parsed)) return normalizeCustomPresets(parsed)
    if (parsed === null || typeof parsed !== 'object') fail('derived preset document must be an object')
    const document = parsed as Record<string, unknown>
    if (document.version !== 1) fail('unsupported derived preset document version')
    return normalizeCustomPresets(document.presets)
  }

  replace(value: unknown): CustomPreset[] {
    const presets = normalizeCustomPresets(value)
    mkdirSync(dirname(this.filePath), { recursive: true })
    if (existsSync(this.filePath)) copyFileSync(this.filePath, `${this.filePath}.bak`)
    const temporary = `${this.filePath}.${process.pid}.tmp`
    writeFileSync(temporary, `${JSON.stringify({version: 1, presets}, null, 2)}\n`, {encoding: 'utf8', mode: 0o600})
    renameSync(temporary, this.filePath)
    return presets
  }
}
