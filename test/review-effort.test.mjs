import assert from 'node:assert/strict'
import test from 'node:test'
import { installReviewerModelOverride } from '../dist/modules/auto-default/review.js'
import { createLlmHarness } from './helpers/llm-harness.mjs'

function harness(review, isEnabled) {
  const env = createLlmHarness()
  installReviewerModelOverride(env.ctx, env.llm, { review }, isEnabled)
  return env
}

test('effort override works without enabling the reviewer model override on both stream paths', () => {
  const env = harness({ modelEnabled: false, effortEnabled: true, reasoningEffort: 'high' })
  const {direct, viaPrepared} = env.callBoth({
    purpose: 'auto-review',
    provider: 'main-provider',
    model: 'main-model',
    reasoningEffort: 'low',
  })
  for (const routed of [direct, viaPrepared]) {
    assert.equal(routed.provider, 'main-provider')
    assert.equal(routed.model, 'main-model')
    assert.equal(routed.reasoningEffort, 'high')
    assert.equal(Object.isFrozen(routed), true)
  }
})

test('model override without effort override drops a prepared config inherited effort', () => {
  const env = harness({
    modelEnabled: true,
    provider: 'deepseek',
    model: 'deepseek-reasoner',
    effortEnabled: false,
    reasoningEffort: 'max',
  })
  // On 0.4 prepared.config supplies the previous model's resolved effort.
  const prepared = env.llm.prepareCall({provider: 'old', model: 'old', temperature: 0})
  const viaPrepared = prepared.stream({...prepared.config, purpose: 'auto-review'})
  assert.equal(viaPrepared.model, 'deepseek-reasoner')
  assert.equal(Object.hasOwn(viaPrepared, 'reasoningEffort'), false)
  assert.equal(Object.hasOwn(viaPrepared, 'maxTokens'), false, 'previous model maxTokens default is not carried over')

  const direct = env.llm.stream({purpose: 'auto-review', provider: 'old', model: 'old'})
  assert.equal(direct.model, 'deepseek-reasoner')
  assert.equal(Object.hasOwn(direct, 'reasoningEffort'), false)
})

test('empty enabled effort fails closed on both stream paths and non-review traffic is untouched', () => {
  const reviewConfig = { modelEnabled: false, effortEnabled: false, reasoningEffort: '' }
  let enabled = true
  const env = harness(reviewConfig, () => enabled)
  const main = { purpose: 'main', provider: 'main', model: 'main' }
  assert.strictEqual(env.llm.stream(main), main)
  const review = { purpose: 'auto-review', provider: 'main', model: 'main' }
  assert.strictEqual(env.llm.stream(review), review)

  reviewConfig.effortEnabled = true
  assert.throws(() => env.llm.stream(review), /no effort is selected/)
  const prepared = env.llm.prepareCall({provider: 'main', model: 'main', temperature: 0})
  assert.throws(() => prepared.stream({...prepared.config, purpose: 'auto-review'}), /no effort is selected/)

  reviewConfig.reasoningEffort = ' medium '
  assert.equal(env.llm.stream(review).reasoningEffort, 'medium')
  assert.equal(prepared.stream({...prepared.config, purpose: 'auto-review'}).reasoningEffort, 'medium')
  // Note: reusing a mock prepared stream is fine for the unit harness; each inner dispatch is distinct.

  enabled = false
  assert.strictEqual(env.llm.stream(review), review, 'module disable passes review traffic straight through')
  env.disposeAll()
  assert.strictEqual(env.llm.stream(review), review)
})
