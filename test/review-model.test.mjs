import assert from 'node:assert/strict'
import test from 'node:test'
import { Config, readReviewSettings } from '../dist/modules/auto-default/config.js'
import { OFFICIAL_REVIEW_POLICY } from '../dist/modules/auto-default/review-policy.js'
import { installReviewerModelOverride } from '../dist/modules/auto-default/review.js'
import { createLlmHarness } from './helpers/llm-harness.mjs'

function harness(rootConfig, isEnabled) {
  const env = createLlmHarness()
  installReviewerModelOverride(env.ctx, env.llm, rootConfig, isEnabled)
  return env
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

test('only auto-review requests receive the configured provider and model on both stream paths', () => {
  const rootConfig = {
    review: {
      modelEnabled: true,
      provider: 'deepseek',
      model: 'deepseek-reasoner',
    },
  }
  const env = harness(rootConfig)
  const {direct, viaPrepared} = env.callBoth({
    purpose: 'auto-review', provider: 'main-provider', model: 'main-model',
  })
  for (const routed of [direct, viaPrepared]) {
    assert.equal(routed.provider, 'deepseek')
    assert.equal(routed.model, 'deepseek-reasoner')
    assert.equal(routed.purpose, 'auto-review')
    assert.equal(Object.isFrozen(routed), true)
  }
  // Instance llm.stream was never monkey-patched: it stays the prototype method.
  assert.equal(env.llm.stream.name, 'stream')
  assert.equal(env.adapterDispatches.length, 2, 'each caller dispatches exactly once')

  const main = Object.freeze({purpose: 'main', provider: 'main-provider', model: 'main-model'})
  assert.strictEqual(env.llm.stream(main), main)
  const mainPrepared = env.llm.prepareCall({provider: 'main-provider', model: 'main-model', temperature: 0})
  assert.deepEqual(mainPrepared.stream({...mainPrepared.config, purpose: 'main'}).provider, 'main-provider')
  env.disposeAll()
})

test('the model switch is independent and live; incomplete routes fail closed on both stream paths', () => {
  const rootConfig = { review: { modelEnabled: false, provider: '', model: '' } }
  const env = harness(rootConfig)
  const review = { purpose: 'auto-review', provider: 'main-provider', model: 'main-model' }
  assert.strictEqual(env.llm.stream(review), review)

  rootConfig.review.provider = 'deepseek'
  rootConfig.review.model = 'deepseek-chat'
  assert.strictEqual(env.llm.stream(review), review, 'route values alone do not enable the override')

  rootConfig.review.modelEnabled = true
  assert.equal(env.llm.stream(review).model, 'deepseek-chat')
  rootConfig.review.model = '   '
  assert.throws(() => env.llm.stream(review), /provider\/model is incomplete/)
  const prepared = env.llm.prepareCall({provider: 'main-provider', model: 'main-model', temperature: 0})
  const dispatchesBeforeFailure = env.adapterDispatches.length
  assert.throws(
    () => prepared.stream({...prepared.config, purpose: 'auto-review'}),
    /provider\/model is incomplete/,
  )
  assert.equal(env.adapterDispatches.length, dispatchesBeforeFailure, 'incomplete overrides never reach an adapter')

  env.disposeAll()
  assert.strictEqual(env.llm.stream(review), review, 'disposal removes the llm/stream listener')
  assert.equal(env.hooks.filter(hook => !hook.removed).length, 0)
})
