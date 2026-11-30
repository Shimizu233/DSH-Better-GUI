import assert from 'node:assert/strict'
import test from 'node:test'
import { installReviewerModelOverride } from '../dist/modules/auto-default/review.js'

function harness(review) {
  const disposers = []
  const ctx = { effect(callback) { disposers.push(callback()) } }
  const llm = { stream: (options) => options }
  installReviewerModelOverride(ctx, llm, { review })
  return { llm, disposers }
}

test('effort override works without enabling the reviewer model override', () => {
  const { llm } = harness({ modelEnabled: false, effortEnabled: true, reasoningEffort: 'high' })
  const review = {
    purpose: 'auto-review',
    provider: 'main-provider',
    model: 'main-model',
    reasoningEffort: 'low',
  }
  const routed = llm.stream(review)
  assert.equal(routed.provider, 'main-provider')
  assert.equal(routed.model, 'main-model')
  assert.equal(routed.reasoningEffort, 'high')
  assert.equal(review.reasoningEffort, 'low', 'the frozen caller input is not mutated')
  assert.equal(Object.isFrozen(routed), true)
})

test('model override leaves the official effort default alone when effort is disabled', () => {
  const { llm } = harness({
    modelEnabled: true,
    provider: 'deepseek',
    model: 'deepseek-reasoner',
    effortEnabled: false,
    reasoningEffort: 'max',
  })
  const review = { purpose: 'auto-review', provider: 'old', model: 'old' }
  const routed = llm.stream(review)
  assert.equal(routed.model, 'deepseek-reasoner')
  assert.equal(Object.hasOwn(routed, 'reasoningEffort'), false)
})

test('empty enabled effort fails closed and non-review traffic is untouched', () => {
  const reviewConfig = { modelEnabled: false, effortEnabled: false, reasoningEffort: '' }
  const { llm, disposers } = harness(reviewConfig)
  const main = { purpose: 'main', provider: 'main', model: 'main' }
  assert.strictEqual(llm.stream(main), main)
  const review = { purpose: 'auto-review', provider: 'main', model: 'main' }
  assert.strictEqual(llm.stream(review), review)
  reviewConfig.effortEnabled = true
  assert.throws(() => llm.stream(review), /no effort is selected/)
  reviewConfig.reasoningEffort = ' medium '
  assert.equal(llm.stream(review).reasoningEffort, 'medium')
  for (const dispose of disposers) dispose()
  assert.strictEqual(llm.stream(review), review)
})
