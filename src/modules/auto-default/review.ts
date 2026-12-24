import { readReviewSettings } from './config.js'

/**
 * Intercept only `purpose === 'auto-review'` requests on the documented
 * `llm/stream` waterfall; every other call passes through untouched.
 *
 * Both `llm.stream(options)` and `prepareCall(...).stream(options)` dispatch
 * through `llm/stream`, while a prepared stream bypasses instance `llm.stream`
 * overrides and rejects altered call configs. Short-circuiting through
 * `llm.stream(routed)` instead re-resolves the target route's adapter, model
 * capabilities and defaults, which works for both caller styles.
 */
export function installReviewerModelOverride(context: any, llm: any, rootConfig: any, isEnabled: () => boolean = () => true) {
  context.effect(() => {
    if (typeof context.on !== 'function' || typeof llm?.stream !== 'function') {
      context.logger?.warn?.('auto-default: llm/stream or llm.stream is unavailable; reviewer model override skipped')
      return undefined
    }
    const innerRequests = new WeakSet<object>()
    const listener = (options: any, next: () => any) => {
      if (!isEnabled() || options?.purpose !== 'auto-review') return next()
      if (innerRequests.has(options)) return next()
      const settings = readReviewSettings(rootConfig)
      if (!settings.modelEnabled && !settings.effortEnabled && !settings.promptEnabled) return next()
      const routed = { ...options }
      if (settings.modelEnabled === true) {
        const provider = typeof settings.provider === 'string' ? settings.provider.trim() : ''
        const model = typeof settings.model === 'string' ? settings.model.trim() : ''
        if (provider === '' || model === '') {
          throw new Error('auto-default: reviewer model override is enabled but provider/model is incomplete')
        }
        routed.provider = provider
        routed.model = model
        // A prepared config materializes the previous model's defaults; let
        // the new model resolve its own output cap and default effort.
        delete routed.maxTokens
        if (settings.effortEnabled !== true) delete routed.reasoningEffort
      }
      if (settings.effortEnabled === true) {
        const reasoningEffort = typeof settings.reasoningEffort === 'string' ? settings.reasoningEffort.trim() : ''
        if (reasoningEffort === '') {
          throw new Error('auto-default: reviewer effort override is enabled but no effort is selected')
        }
        routed.reasoningEffort = reasoningEffort
      }
      if (settings.promptEnabled === true) {
        const prompt = typeof settings.prompt === 'string' ? settings.prompt : ''
        if (prompt.trim() === '') {
          throw new Error('auto-default: reviewer prompt override is enabled but the prompt is empty')
        }
        routed.system = prompt
      }
      const inner = Object.freeze(routed)
      innerRequests.add(inner)
      return llm.stream(inner)
    }
    const dispose = context.on('llm/stream', listener, { global: true, prepend: true })
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, 'auto-default: reviewer llm/stream override')
}
