import assert from 'node:assert/strict'
import test from 'node:test'
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit'
import { Context } from '@deepseek-ai/cordis'
import { OFFICIAL_REVIEW_POLICY } from '../dist/modules/auto-default/review-policy.js'
import { readReviewSettings } from '../dist/modules/auto-default/config.js'
import { createModelCatalogLoader } from '../client/modules/auto-default.ts'

function createForm(initial = {}) {
  let snapshot = {
    status: 'ready',
    value: {
      review: readReviewSettings({ review: initial }),
      modules: { autoDefault: { enabled: true } },
    },
    base: undefined,
    user: undefined,
    revision: 1,
    writable: true,
  }
  const listeners = new Set()
  const operations = []
  return {
    operations,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async mutate(ops) {
      operations.push(structuredClone(ops))
      const review = { ...snapshot.value.review }
      for (const op of ops) {
        assert.equal(op.path[0], 'review')
        const field = op.path[1]
        if (op.op === 'set') review[field] = op.value
        else if (op.op === 'unset' && field === 'prompt') review.prompt = OFFICIAL_REVIEW_POLICY
        else if (op.op === 'unset') delete review[field]
        else throw new Error(`Unsupported operation: ${JSON.stringify(op)}`)
      }
      snapshot = { ...snapshot, revision: snapshot.revision + 1, value: { ...snapshot.value, review } }
      for (const listener of listeners) listener()
      return true
    },
  }
}

const catalog = {
  groups: [
    {
      id: 'deepseek',
      name: 'DeepSeek',
      models: [
        {
          id: 'deepseek-chat',
          name: 'DeepSeek Chat',
          reasoning: { defaultEffort: 'medium', efforts: [
            { id: 'low', name: 'Low' },
            { id: 'medium', name: 'Medium' },
            { id: 'high', name: 'High' },
          ] },
        },
        {
          id: 'deepseek-reasoner',
          name: 'DeepSeek Reasoner',
          reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }] },
        },
      ],
    },
  ],
}

test('Auto review settings operate all three independent controls', async () => {
  const form = createForm()
  const host = createHost()
  let catalogCalls = 0
  host.configForms = {
    get(namespace) {
      assert.equal(namespace, 'better-gui')
      return form
    },
  }
  host.remote = {
    session: {
      async modelCatalog() {
        catalogCalls += 1
        return { ok: true, value: catalog }
      },
    },
  }

  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    resolveFrom: process.cwd(),
    slot: 'settings.section',
  })
  try {
    assert.equal(host.slot('settings.section').definition.id, 'better-gui')
    assert.equal(panel.queryAll('[data-adr-switch]').length, 3)
    assert.equal(catalogCalls, 1)
    assert.match(panel.text(), /Auto review/)
    assert.equal(panel.must('[data-adr-input="prompt"]').value, OFFICIAL_REVIEW_POLICY)

    await panel.click('[data-adr-switch="model"]')
    assert.deepEqual(form.operations.at(-1), [
      { op: 'set', path: ['review', 'modelEnabled'], value: true },
    ])
    panel.expectAria('[data-adr-switch="model"]', { role: 'switch', checked: 'true' })

    await panel.react.act(async () => {
      const select = panel.must('[data-adr-input="model"]')
      select.value = JSON.stringify(['deepseek', 'deepseek-reasoner'])
      select.dispatchEvent(new panel.window.Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.deepEqual(form.operations.at(-1), [
      { op: 'set', path: ['review', 'provider'], value: 'deepseek' },
      { op: 'set', path: ['review', 'model'], value: 'deepseek-reasoner' },
    ])

    await panel.react.act(async () => {
      const select = panel.must('[data-adr-input="effort"]')
      select.value = 'high'
      select.dispatchEvent(new panel.window.Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.deepEqual(form.operations.at(-1), [
      { op: 'set', path: ['review', 'reasoningEffort'], value: 'high' },
    ])
    await panel.click('[data-adr-switch="effort"]')
    assert.deepEqual(form.operations.at(-1), [
      { op: 'set', path: ['review', 'effortEnabled'], value: true },
    ])

    await panel.react.act(async () => {
      const textarea = panel.must('[data-adr-input="prompt"]')
      const setter = Object.getOwnPropertyDescriptor(panel.window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(textarea, 'CUSTOM_REVIEW_PROMPT')
      textarea.dispatchEvent(new panel.window.Event('input', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await panel.click('[data-adr-action="save-prompt"]')
    assert.deepEqual(form.operations.at(-1), [
      { op: 'set', path: ['review', 'prompt'], value: 'CUSTOM_REVIEW_PROMPT' },
    ])
    await panel.click('[data-adr-switch="prompt"]')
    assert.deepEqual(form.operations.at(-1), [
      { op: 'set', path: ['review', 'promptEnabled'], value: true },
    ])

    await panel.click('[data-adr-action="reset-prompt"]')
    assert.deepEqual(form.operations.at(-1), [
      { op: 'unset', path: ['review', 'prompt'] },
    ])
    assert.equal(panel.must('[data-adr-input="prompt"]').value, OFFICIAL_REVIEW_POLICY)
    assert.equal(form.operations.length, 7)
  } finally {
    await panel.unmount()
  }
})

test('Auto review settings mount through the upgraded models Remote namespace', async () => {
  const form = createForm()
  const host = createHost()
  host.configForms = {
    get(namespace) {
      assert.equal(namespace, 'better-gui')
      return form
    },
  }
  let catalogCalls = 0
  host.remote = {
    models: {
      async catalog() {
        catalogCalls += 1
        return { ok: true, value: catalog }
      },
    },
  }
  // Testkit exposes lazily injected names through their exact service keys.
  host['remote.models'] = host.remote.models

  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    resolveFrom: process.cwd(),
    slot: 'settings.section',
  })
  try {
    assert.equal(catalogCalls, 1)
    assert.equal(panel.must('[data-adr-input="model"]').tagName, 'SELECT')
    assert.match(panel.text(), /DeepSeek Reasoner/)
  } finally {
    await panel.unmount()
  }
})

test('Auto review settings keep the unified page visible when no catalog API exists', async () => {
  const form = createForm()
  const host = createHost()
  host.configForms = {
    get(namespace) {
      assert.equal(namespace, 'better-gui')
      return form
    },
  }
  host.remote = {}

  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    resolveFrom: process.cwd(),
    slot: 'settings.section',
  })
  try {
    await panel.react.act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    assert.match(panel.text(), /Could not load the model catalog/)
    assert.match(panel.text(), /The current Host exposes no model catalog API/)
    assert.equal(panel.queryAll('[data-dbg-module]').length, 7)
    assert.equal(panel.queryAll('[data-adr-input="prompt"]').length, 1)
  } finally {
    await panel.unmount()
  }
})

test('catalog loader respects real Cordis optional injection and late publication', async () => {
  const ctx = new Context()
  let legacyCalls = 0
  let modernCalls = 0
  ctx.provide('remote', {
    session: {
      async modelCatalog() {
        legacyCalls += 1
        return {ok: true, value: catalog}
      },
    },
  })
  try {
    const loadCatalog = createModelCatalogLoader(ctx)
    const legacy = await loadCatalog()
    assert.equal(legacy.ok, true)
    assert.equal(legacyCalls, 1)

    ctx.provide('remote.models', {
      async catalog() {
        modernCalls += 1
        return {ok: true, value: catalog}
      },
    })
    await new Promise(resolve => setTimeout(resolve, 10))
    const modern = await loadCatalog()
    assert.equal(modern.ok, true)
    assert.equal(modernCalls, 1)
    assert.equal(legacyCalls, 1)
  } finally {
    await ctx.fiber.dispose()
  }
})
