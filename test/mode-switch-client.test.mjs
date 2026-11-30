import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit';

test('mode chip lists presets, switches the session and disposes its UI', async () => {
  const host = createHost();
  const form = {
    getSnapshot: () => ({
      status: 'ready',
      writable: true,
      value: {modules: {modeSwitch: {enabled: true}}},
    }),
    subscribe: () => () => {},
    mutate: async () => true,
  };
  host.configForms = {get: () => form};
  host.remote = {agentPresets: {list: async () => ({}), select: async () => ({})}};

  const disposers = [];
  const originalEffect = host.effect;
  host.effect = run => {
    const dispose = originalEffect(run);
    disposers.push(dispose);
    return dispose;
  };

  const selected = [];
  const sessionSnapshot = {
    current: 's1',
    byId: {s1: {projectionValues: {agentPreset: 'standard'}}},
  };
  const sessionsStore = {
    getSnapshot: () => sessionSnapshot,
    subscribe: () => () => {},
  };
  const listPresets = async () => ({
    ok: true,
    value: {presets: [{id: 'standard'}, {id: 'cordis'}]},
  });
  const selectPreset = async (sessionId, preset) => {
    selected.push([sessionId, preset]);
    return {ok: true};
  };

  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {sessionsStore, listPresets, selectPreset, sessionId: 's1'},
  });
  assert.match(panel.text(), /标准模式喵/);

  await panel.click('.dms-chip');
  await panel.react.act(async () => {
    const row = panel.window.document.querySelector('.dms-row[data-current="false"]');
    assert.ok(row);
    row.dispatchEvent(new panel.window.MouseEvent('click', {bubbles: true}));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  assert.deepEqual(selected, [['s1', 'cordis']]);

  const documentRef = panel.document;
  await panel.unmount();
  for (const dispose of disposers.reverse()) dispose();
  assert.equal(documentRef.querySelector('[data-plugin-css="dsh-better-gui/mode-switch.css"]'), null);
});
