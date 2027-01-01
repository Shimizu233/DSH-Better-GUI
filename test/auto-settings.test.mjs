import assert from 'node:assert/strict'
import test from 'node:test'
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit'
import { OFFICIAL_REVIEW_POLICY } from '../dist/modules/auto-default/review-policy.js'
import { readReviewSettings } from '../dist/modules/auto-default/config.js'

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

test('Auto review settings expose prompt-only override with zero catalog calls', async () => {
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
        return { ok: true, value: { groups: [] } }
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
    assert.equal(panel.queryAll('[data-adr-switch]').length, 1)
    assert.equal(panel.query('[data-adr-field="model"]'), null)
    assert.equal(panel.query('[data-adr-field="effort"]'), null)
    assert.equal(panel.queryAll('[data-adr-field="prompt"]').length, 1)
    assert.equal(catalogCalls, 0)
    assert.match(panel.text(), /Auto review/)
    assert.equal(panel.must('[data-adr-input="prompt"]').value, OFFICIAL_REVIEW_POLICY)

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
    panel.expectAria('[data-adr-switch="prompt"]', { role: 'switch', checked: 'true' })

    await panel.click('[data-adr-action="reset-prompt"]')
    assert.deepEqual(form.operations.at(-1), [
      { op: 'unset', path: ['review', 'prompt'] },
    ])
    assert.equal(panel.must('[data-adr-input="prompt"]').value, OFFICIAL_REVIEW_POLICY)
    assert.equal(form.operations.length, 3)
  } finally {
    await panel.unmount()
  }
})
