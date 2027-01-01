import assert from 'node:assert/strict'
import test from 'node:test'
import { Config, readReviewSettings } from '../dist/modules/auto-default/config.js'
import { OFFICIAL_REVIEW_POLICY, isLegacyBareJsonReviewPrompt } from '../dist/modules/auto-default/review-policy.js'
import { installReviewerPromptOverride } from '../dist/modules/auto-default/review.js'
import { createLlmHarness } from './helpers/llm-harness.mjs'

function harness(review) {
  const env = createLlmHarness()
  const warnings = []
  env.ctx.logger.warn = (message) => warnings.push(message)
  installReviewerPromptOverride(env.ctx, env.llm, { review })
  return { ...env, warnings }
}

test('the saved prompt default is the DSH 0.4.1 verdict-tool standard policy', () => {
  const result = Config['~standard'].validate({})
  assert.equal(result.issues, undefined)
  const settings = readReviewSettings(result.value)
  assert.deepEqual(Object.keys(settings), ['promptEnabled', 'prompt'])
  assert.equal(settings.promptEnabled, false)
  assert.equal(settings.prompt, OFFICIAL_REVIEW_POLICY)
  assert.ok(settings.prompt.startsWith('You are the auto-permission reviewer.'))
  assert.ok(settings.prompt.includes('call the verdict tool once'))
  assert.equal(isLegacyBareJsonReviewPrompt(OFFICIAL_REVIEW_POLICY), false)
  assert.equal(isLegacyBareJsonReviewPrompt('Return exactly one JSON object and no other text.\nStop immediately after the closing brace.'), true)
})

test('prompt-only override preserves provider, model, and effort even when legacy keys are present', () => {
  const env = harness({
    modelEnabled: true,
    provider: 'legacy-provider',
    model: 'legacy-model',
    effortEnabled: true,
    reasoningEffort: 'high',
    promptEnabled: true,
    prompt: 'CUSTOM_REVIEW_POLICY\nCall the verdict tool once with your decision.',
  })
  const {direct, viaPrepared} = env.callBoth({
    purpose: 'auto-review',
    provider: 'main-provider',
    model: 'main-model',
    tools: [{ name: 'verdict' }],
    system: OFFICIAL_REVIEW_POLICY,
  })
  for (const routed of [direct, viaPrepared]) {
    assert.equal(routed.provider, 'main-provider')
    assert.equal(routed.model, 'main-model')
    assert.equal(routed.system, 'CUSTOM_REVIEW_POLICY\nCall the verdict tool once with your decision.')
  }
  assert.equal(viaPrepared.reasoningEffort, 'low')
  assert.equal(direct.reasoningEffort, undefined)
  env.disposeAll()
})

test('empty enabled prompt fails closed on both stream paths', () => {
  const reviewConfig = {
    promptEnabled: true,
    prompt: '  \n ',
  }
  const env = harness(reviewConfig)
  assert.throws(() => env.llm.stream({ purpose: 'auto-review' }), /prompt is empty/)
  const prepared = env.llm.prepareCall({provider: 'old', model: 'old', temperature: 0})
  assert.throws(() => prepared.stream({...prepared.config, purpose: 'auto-review'}), /prompt is empty/)

  reviewConfig.promptEnabled = false
  const official = { purpose: 'auto-review', system: OFFICIAL_REVIEW_POLICY }
  const withoutPromptOverride = env.llm.stream(official)
  assert.equal(withoutPromptOverride.system, OFFICIAL_REVIEW_POLICY)
  env.disposeAll()
})

test('auto-review compaction requests bypass prompt override', () => {
  const env = harness({
    promptEnabled: true,
    prompt: 'CUSTOM_REVIEW_POLICY\nCall the verdict tool once.',
  })
  const compaction = env.llm.stream({
    purpose: 'auto-review',
    provider: 'main-provider',
    model: 'main-model',
    system: OFFICIAL_REVIEW_POLICY,
    tools: [{ name: 'verdict' }],
    messages: [
      { role: 'user', content: [{ type: 'text', text: '<dsh-auto type="compaction instruction" auth="context" round="2">\nSummarize\n</dsh-auto>' }] },
    ],
  })
  assert.equal(compaction.system, OFFICIAL_REVIEW_POLICY)
  env.disposeAll()
})

test('legacy bare-JSON prompt is ignored with a warning when verdict tool is active', () => {
  const env = harness({
    promptEnabled: true,
    prompt: 'REVIEW_POLICY\nReturn exactly one JSON object and no other text.\nStop immediately after the closing brace.',
  })
  const request = {
    purpose: 'auto-review',
    provider: 'main-provider',
    model: 'main-model',
    tools: [{ name: 'verdict' }],
    system: OFFICIAL_REVIEW_POLICY,
  }
  const out = env.llm.stream(request)
  assert.equal(out.system, OFFICIAL_REVIEW_POLICY)
  assert.equal(env.warnings.length, 1)
  assert.match(env.warnings[0], /verdict/)
  env.disposeAll()
})
