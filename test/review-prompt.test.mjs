import assert from 'node:assert/strict'
import test from 'node:test'
import { Config, readReviewSettings } from '../dist/modules/auto-default/config.js'
import { OFFICIAL_REVIEW_POLICY } from '../dist/modules/auto-default/review-policy.js'
import { installReviewerModelOverride } from '../dist/modules/auto-default/review.js'

function harness(review) {
  const llm = { stream: (options) => options }
  const ctx = { effect(callback) { return callback() } }
  installReviewerModelOverride(ctx, llm, { review })
  return llm
}

test('the saved prompt default is the official review policy', () => {
  const result = Config['~standard'].validate({})
  assert.equal(result.issues, undefined)
  const settings = readReviewSettings(result.value)
  assert.equal(settings.promptEnabled, false)
  assert.equal(settings.prompt, OFFICIAL_REVIEW_POLICY)
  assert.ok(settings.prompt.startsWith('REVIEW_POLICY\nYou are the final authorization reviewer'))
  assert.ok(settings.prompt.endsWith('Stop immediately after the closing brace.'))
})

test('prompt override is independent from model and effort overrides', () => {
  const llm = harness({
    modelEnabled: false,
    effortEnabled: false,
    promptEnabled: true,
    prompt: 'CUSTOM_REVIEW_POLICY\nReturn the required decision JSON.',
  })
  const review = {
    purpose: 'auto-review',
    provider: 'main-provider',
    model: 'main-model',
    reasoningEffort: 'high',
    system: OFFICIAL_REVIEW_POLICY,
  }
  const routed = llm.stream(review)
  assert.equal(routed.provider, 'main-provider')
  assert.equal(routed.model, 'main-model')
  assert.equal(routed.reasoningEffort, 'high')
  assert.equal(routed.system, 'CUSTOM_REVIEW_POLICY\nReturn the required decision JSON.')
  assert.equal(review.system, OFFICIAL_REVIEW_POLICY)
})

test('all three overrides compose and empty enabled prompt fails closed', () => {
  const reviewConfig = {
    modelEnabled: true,
    provider: 'deepseek',
    model: 'deepseek-chat',
    effortEnabled: true,
    reasoningEffort: 'medium',
    promptEnabled: true,
    prompt: 'PROMPT_V2',
  }
  const llm = harness(reviewConfig)
  const routed = llm.stream({ purpose: 'auto-review', provider: 'old', model: 'old' })
  assert.equal(routed.provider, 'deepseek')
  assert.equal(routed.model, 'deepseek-chat')
  assert.equal(routed.reasoningEffort, 'medium')
  assert.equal(routed.system, 'PROMPT_V2')

  reviewConfig.prompt = '  \n '
  assert.throws(() => llm.stream({ purpose: 'auto-review' }), /prompt is empty/)
  reviewConfig.promptEnabled = false
  const official = { purpose: 'auto-review', system: OFFICIAL_REVIEW_POLICY }
  const withoutPromptOverride = llm.stream(official)
  assert.equal(withoutPromptOverride.system, OFFICIAL_REVIEW_POLICY)
})
