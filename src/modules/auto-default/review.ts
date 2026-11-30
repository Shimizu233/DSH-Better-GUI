import { readReviewSettings } from './config.js'

/** Install only the reviewer-model override; every other LLM call passes through. */
export function installReviewerModelOverride(context: any, llm: any, rootConfig: any, isEnabled: () => boolean = () => true) {
  context.effect(() => {
    const previous = llm.stream
    if (typeof previous !== 'function') {
      context.logger?.warn?.('auto-default: llm.stream is unavailable; reviewer model override skipped')
      return undefined
    }
    const original = previous.bind(llm)
    llm.stream = function autoDefaultReviewModelStream(options: any) {
      if (!isEnabled()) return original(options)
      if (options?.purpose !== 'auto-review') return original(options)
      const settings = readReviewSettings(rootConfig)
      if (!settings.modelEnabled && !settings.effortEnabled && !settings.promptEnabled) return original(options)
      const routed = { ...options }
      if (settings.modelEnabled) {
        const provider = settings.provider.trim()
        const model = settings.model.trim()
        if (provider === '' || model === '') {
          throw new Error('auto-default: reviewer model override is enabled but provider/model is incomplete')
        }
        routed.provider = provider
        routed.model = model
      }
      if (settings.effortEnabled) {
        const reasoningEffort = settings.reasoningEffort.trim()
        if (reasoningEffort === '') {
          throw new Error('auto-default: reviewer effort override is enabled but no effort is selected')
        }
        routed.reasoningEffort = reasoningEffort
      }
      if (settings.promptEnabled) {
        if (settings.prompt.trim() === '') {
          throw new Error('auto-default: reviewer prompt override is enabled but the prompt is empty')
        }
        routed.system = settings.prompt
      }
      return original(Object.freeze(routed))
    }
    return () => {
      llm.stream = previous
    }
  }, 'auto-default: reviewer model override')
}
