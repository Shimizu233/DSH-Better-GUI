import assert from 'node:assert/strict';
import test from 'node:test';
import {createHost, mountClient} from 'dsh-plugin-toolkit/testkit';

function createForm() {
  let snapshot = {
    status: 'ready', writable: true, revision: 1,
    value: {modules: {derivedPresets: {enabled: true}}},
  };
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async mutate(ops) {
      const value = structuredClone(snapshot.value);
      for (const op of ops) {
        let target = value;
        for (const key of op.path.slice(0, -1)) target = target[key] ??= {};
        target[op.path.at(-1)] = op.value;
      }
      snapshot = {...snapshot, value, revision: snapshot.revision + 1};
      for (const listener of listeners) listener();
      return true;
    },
  };
}

async function edit(panel, selector, value, event = 'input') {
  await panel.react.act(async () => {
    const element = panel.must(selector);
    const prototype = element.tagName === 'TEXTAREA' ? panel.window.HTMLTextAreaElement.prototype : panel.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new panel.window.Event(event, {bubbles: true}));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

test('custom preset editor adds, edits, saves, and deletes through the Host API', async () => {
  let presets = [{id: 'one', name: 'One', prompt: 'FIRST', mode: 'replace', order: 20}];
  const writes = [];
  const fetch = async (url, options = {}) => {
    if (url === '/dsh-better-gui/sidebar-targets') {
      return {ok: true, status: 200, async json() { return {targets: {agentsAnywhere: false, remote: false, guizangDesign: false, forgeReview: false, toolkitDock: false}}; }};
    }
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      writes.push(body);
      presets = body.presets;
    }
    return {ok: true, status: 200, async json() { return {presets, error: null}; }};
  };
  const host = createHost();
  host.configForms = {get: () => createForm()};
  const panel = await mountClient({file: 'dist/client.js', host, fetch, slot: 'settings.section'});
  try {
    await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    assert.equal(panel.queryAll('[data-dbg-preset-id]').length, 1, panel.text());
    assert.doesNotMatch(panel.text(), /Not migrated/);

    await panel.click('[data-dbg-preset-add]');
    await edit(panel, '[data-dbg-preset-name="1"]', 'Second');
    await edit(panel, '[data-dbg-preset-description="1"]', 'Second description');
    await edit(panel, '[data-dbg-preset-prompt="1"]', 'SECOND');
    await panel.react.act(async () => {
      const select = panel.must('[data-dbg-preset-mode="1"]');
      select.value = 'append';
      select.dispatchEvent(new panel.window.Event('change', {bubbles: true}));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    await panel.click('[data-dbg-preset-save]');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].presets[1].id, 'custom-2');
    assert.equal(writes[0].presets[1].name, 'Second');
    assert.equal(writes[0].presets[1].description, 'Second description');
    assert.equal(writes[0].presets[1].prompt, 'SECOND');
    assert.equal(writes[0].presets[1].mode, 'append');
    assert.match(panel.text(), /Presets saved and applied/);

    await panel.click('[data-dbg-preset-delete="0"]');
    await panel.click('[data-dbg-preset-save]');
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1].presets.map(preset => preset.id), ['custom-2']);
    assert.equal(panel.queryAll('[data-dbg-preset-id]').length, 1);
  } finally {
    await panel.unmount();
  }
});
