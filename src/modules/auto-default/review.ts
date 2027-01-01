import { readReviewSettings } from './config.js'
import { isLegacyBareJsonReviewPrompt } from './review-policy.js'

function messageHasCompactionInstruction(message: any): boolean {
  const content = message?.content
  if (typeof content === 'string') return content.includes('type="compaction instruction"')
  if (Array.isArray(content)) {
    return content.some(block =>
      block?.type === 'text' &&
      typeof block.text === 'string' &&
      block.text.includes('type="compaction instruction"'),
    )
  }
  return false
}

function isCompactionRequest(options: any): boolean {
  const messages = options?.messages
  if (!Array.isArray(messages) || messages.length === 0) return false
  return messageHasCompactionInstruction(messages[messages.length - 1])
}

/**
 * Intercept only `purpose === 'auto-review'` review requests on the documented
 * `llm/stream` waterfall; compaction requests and every other call pass through
 * untouched. Reviewer model and reasoning effort are managed natively by DSH.
 *
 * Both `llm.stream(options)` and `prepareCall(...).stream(options)` dispatch
 * through `llm/stream`. Short-circuiting through `llm.stream(inner)` preserves
 * the host's prepared model/effort/output configuration while replacing only
 * `system`.
 */
export function installReviewerPromptOverride(context: any, llm: any, rootConfig: any, isEnabled: () => boolean = () => true) {
  context.effect(() => {
    if (typeof context.on !== 'function' || typeof llm?.stream !== 'function') {
      context.logger?.warn?.('auto-default: llm/stream or llm.stream is unavailable; reviewer prompt override skipped')
      return undefined
    }
    const innerRequests = new WeakSet<object>()
    let legacyPromptWarned = false
    const listener = (options: any, next: () => any) => {
      if (!isEnabled() || options?.purpose !== 'auto-review') return next()
      if (innerRequests.has(options)) return next()
      if (isCompactionRequest(options)) return next()
      const settings = readReviewSettings(rootConfig)
      if (settings.promptEnabled !== true) return next()
      const prompt = typeof settings.prompt === 'string' ? settings.prompt : ''
      if (prompt.trim() === '') {
        throw new Error('auto-default: reviewer prompt override is enabled but the prompt is empty')
      }
      const usesVerdictTool = Array.isArray(options?.tools) && options.tools.some((tool: any) => tool?.name === 'verdict')
      if (usesVerdictTool && isLegacyBareJsonReviewPrompt(prompt)) {
        if (!legacyPromptWarned) {
          legacyPromptWarned = true
          context.logger?.warn?.(
            'auto-default: ignoring legacy bare-JSON reviewer prompt because DSH 0.4.1+ auto-review requires the verdict tool; update or reset the prompt in Better GUI settings',
          )
        }
        return next()
      }
      const inner = Object.freeze({ ...options, system: prompt })
      innerRequests.add(inner)
      return llm.stream(inner)
    }
    const dispose = context.on('llm/stream', listener, { global: true, prepend: true })
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, 'auto-default: reviewer llm/stream prompt override')
}

export { installReviewerPromptOverride as installReviewerModelOverride }
