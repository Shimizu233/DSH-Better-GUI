import z from '@deepseek-ai/schemastery'
import { OFFICIAL_REVIEW_POLICY } from './review-policy.js'

/** Reviewer settings are live-updatable without remounting the Host plugin. */
export const reviewerSchema = z.object({
  promptEnabled: z.boolean().default(false).description('Override the Auto review system prompt.'),
  prompt: z.string().default(OFFICIAL_REVIEW_POLICY).description('System prompt used when the reviewer prompt override is enabled.'),
}).default({}).volatile()

/** Loader and Settings share this schema. */
export const Config = z.object({
  enabled: z.boolean().default(true),
  safePreset: z.string().default(''),
  forceNewSessions: z.boolean().default(false),
  defaultPreset: z.string().default('auto').volatile(),
  review: reviewerSchema,
})

export const REVIEW_DEFAULTS = Object.freeze({
  promptEnabled: false,
  prompt: OFFICIAL_REVIEW_POLICY,
})

/** Read both Loader volatile references and plain objects used by tests. */
export function readReviewSettings(rootConfig: any) {
  const rawReview = rootConfig?.review
  const source = typeof rawReview?.get === 'function' ? rawReview.get() : rawReview
  const result: Record<string, any> = { ...REVIEW_DEFAULTS }
  if (source !== null && typeof source === 'object') {
    for (const key of Object.keys(REVIEW_DEFAULTS)) {
      if (source[key] !== undefined) result[key] = source[key]
    }
  }
  return result
}

function readVolatile(value: any): any {
  return typeof value?.get === 'function' ? value.get() : value
}

/** Current new-session choice; supports both the unified and standalone shapes. */
export function readAutoDefaultPreset(rootConfig: any): string {
  const modules = readVolatile(rootConfig?.modules)
  const module = readVolatile(modules?.autoDefault)
  const selected = readVolatile(module?.defaultPreset) ?? readVolatile(rootConfig?.defaultPreset)
  return typeof selected === 'string' && selected.trim() !== '' ? selected.trim() : 'auto'
}
