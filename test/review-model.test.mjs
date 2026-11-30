import assert from 'node:assert/strict'
import test from 'node:test'
import { Config, readReviewSettings } from '../dist/modules/auto-default/config.js'
import { OFFICIAL_REVIEW_POLICY } from '../dist/modules/auto-default/review-policy.js'
import { installReviewerModelOverride } from '../dist/modules/auto-default/review.js'

function harness(rootConfig) {
  const disposers = []
  const ctx = {
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
  }
  const llm = { stream: (options) => options }
  installReviewerModelOverride(ctx, llm, rootConfig)
  return { llm, disposers }
}

test('Config resolves the independent model override as disabled by default', () => {
  const result = Config['~standard'].validate({})
  assert.equal(result.issues, undefined)
  assert.deepEqual(readReviewSettings(result.value), {
    modelEnabled: false,
    provider: '',
    model: '',
    effortEnabled: false,
    reasoningEffort: '',
    promptEnabled: false,
    prompt: OFFICIAL_REVIEW_POLICY,
  })
  assert.equal(Config.dict.review.meta.volatile, true)
})

test('only auto-review requests receive the configured provider and model', () => {
  const rootConfig = {
    review: {
      modelEnabled: true,
      provider: 'deepseek',
      model: 'deepseek-reasoner',
    },
  }
  const { llm } = harness(rootConfig)
  const main = { purpose: 'main', provider: 'main-provider', model: 'main-model' }
  assert.strictEqual(llm.stream(main), main)

  const review = { purpose: 'auto-review', provider: 'main-provider', model: 'main-model' }
  const routed = llm.stream(review)
  assert.notStrictEqual(routed, review)
  assert.equal(routed.provider, 'deepseek')
  assert.equal(routed.model, 'deepseek-reasoner')
  assert.equal(routed.purpose, 'auto-review')
  assert.equal(Object.isFrozen(routed), true)
})

test('the model switch is independent and live; incomplete routes fail closed', () => {
  const rootConfig = { review: { modelEnabled: false, provider: '', model: '' } }
  const { llm, disposers } = harness(rootConfig)
  const review = { purpose: 'auto-review', provider: 'main-provider', model: 'main-model' }
  assert.strictEqual(llm.stream(review), review)

  rootConfig.review.provider = 'deepseek'
  rootConfig.review.model = 'deepseek-chat'
  assert.strictEqual(llm.stream(review), review, 'route values alone do not enable the override')

  rootConfig.review.modelEnabled = true
  assert.equal(llm.stream(review).model, 'deepseek-chat')
  rootConfig.review.model = '   '
  assert.throws(() => llm.stream(review), /provider\/model is incomplete/)

  for (const dispose of disposers) dispose()
  assert.strictEqual(llm.stream(review), review, 'disposal restores the original stream method')
})
