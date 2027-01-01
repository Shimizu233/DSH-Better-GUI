import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit';

function createForm(initialValue) {
  const listeners = new Set();
  const writes = [];
  let snapshot = {
    status: 'ready', writable: true, revision: 1,
    value: structuredClone(initialValue),
  };
  const form = {
    writes,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setExternal(nextValue) {
      snapshot = {...snapshot, value: structuredClone(nextValue), revision: snapshot.revision + 1};
      for (const listener of listeners) listener();
    },
    async mutate(ops) {
      writes.push(structuredClone(ops));
      const value = structuredClone(snapshot.value);
      for (const op of ops) {
        let target = value;
        for (const key of op.path.slice(0, -1)) target = target[key] ??= {};
        if (op.op === 'unset') delete target[op.path.at(-1)];
        else target[op.path.at(-1)] = op.value;
      }
      snapshot = {...snapshot, value, revision: snapshot.revision + 1};
      for (const listener of listeners) listener();
      return true;
    },
  };
  return form;
}

test('settings edit only local official presentation, including hidden rows', async () => {
  const form = createForm({modules: {modeSwitch: {
    enabled: true,
    presentation: {standard: {name: '标准模式测试名'}, chat: {hidden: true}},
  }}});
  const host = createHost({
    fetch: async url => {
      if (url === '/dsh-better-gui/sidebar-targets') {
        return {ok: true, json: async () => ({targets: {agentsAnywhere: false, remote: false, guizangDesign: false, forgeReview: false, toolkitDock: false}})};
      }
      assert.equal(url, '/dsh-better-gui/mode-roster');
      return {
        ok: true,
        json: async () => ({presets: [{id: 'standard'}, {id: 'cordis'}, {id: 'chat'}, {id: 'minimal'}, {id: 'ptc'}]}),
      };
    },
  });
  host.configForms = {get: () => form};
  const presetNames = {
    presetStandardName: '传统模式',
    presetCordisName: '创造模式',
    presetChatName: '聊天模式',
    presetMinimalName: '极简模式',
    presetAgentName: '智能体模式',
  };
  host.locale.register('settings.agentPreset', {en: presetNames, zh: presetNames});
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'settings.section',
    props: {
      form,
      t: host.locale.bind('better-gui', 'zh'),
      autoT: host.locale.bind('auto-default', 'zh'),
      presetT: key => presetNames[key] ?? key,
      loadCatalog: async () => ({}),
    },
  });

  const hiddenRow = panel.query('[data-dbg-mode-row="chat"]');
  assert.ok(hiddenRow, 'hidden official presets remain editable in Settings');
  assert.match(panel.query('[data-dbg-mode-row="ptc"]').textContent, /智能体模式/);
  assert.equal(panel.attributes('[data-dbg-mode-visible="chat"]').checked, undefined);
  assert.equal(panel.query('[data-dbg-mode-name="standard"]').value, '标准模式测试名');

  await panel.type('[data-dbg-mode-name="standard"]', '标准模式自定义');
  await panel.react.act(async () => {
    panel.query('[data-dbg-mode-name="standard"]').dispatchEvent(new panel.window.FocusEvent('focusout', {bubbles: true}));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  assert.deepEqual(form.writes.at(-1), [{
    op: 'set',
    path: ['modules', 'modeSwitch', 'presentation', 'standard', 'name'],
    value: '标准模式自定义',
  }]);

  await panel.click('[data-dbg-mode-visible="chat"]');
  assert.deepEqual(form.writes.at(-1), [{
    op: 'unset', path: ['modules', 'modeSwitch', 'presentation', 'chat', 'hidden'],
  }]);
  await panel.click('[data-dbg-mode-visible="ptc"]');
  assert.deepEqual(form.writes.at(-1), [{
    op: 'set', path: ['modules', 'modeSwitch', 'presentation', 'ptc', 'hidden'], value: true,
  }]);

  await panel.click('[data-dbg-mode-reset="standard"]');
  assert.deepEqual(form.writes.at(-1), [
    {op: 'unset', path: ['modules', 'modeSwitch', 'presentation', 'standard', 'name']},
    {op: 'unset', path: ['modules', 'modeSwitch', 'presentation', 'standard', 'hidden']},
  ]);
  assert.equal(form.writes.flat().every(op => op.path[1] === 'modeSwitch' && op.path[2] === 'presentation'), true);
  await panel.unmount();
});

test('DSH 0.4.1 settings bidirectionally sync chatEnabled, legacyEnabled, and minimal hidden state', async () => {
  const betterGuiForm = createForm({modules: {modeSwitch: {
    enabled: true,
    presentation: {
      chat: {hidden: true},
      standard: {hidden: true},
    },
  }}});
  const chatForm = createForm({chatEnabled: false});
  const registryForm = createForm({legacyEnabled: false});

  const host = createHost({
    fetch: async url => {
      if (url === '/dsh-better-gui/sidebar-targets') {
        return {ok: true, json: async () => ({targets: {agentsAnywhere: false, remote: false, guizangDesign: false, forgeReview: false, toolkitDock: false}})};
      }
      assert.equal(url, '/dsh-better-gui/mode-roster');
      return {
        ok: true,
        json: async () => ({
          presets: [
            {id: 'ptc', isDefault: true},
            {id: 'chat'},
            {id: 'standard', availability: 'legacy'},
            {id: 'minimal', availability: 'hidden'},
          ],
          legacyIds: ['standard'],
          legacyEnabled: registryForm.getSnapshot().value.legacyEnabled,
          chatManagedByHost: true,
        }),
      };
    },
  });
  const forms = {
    'better-gui': betterGuiForm,
    'ui-agent-preset': chatForm,
    'agent-preset-registry': registryForm,
  };
  host.configForms = {get: ns => forms[ns]};

  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'settings.section',
  });
  await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });

  // Initial states match DSH native flags (standard unchecked, chat unchecked, minimal unchecked, ptc checked).
  assert.equal(panel.query('[data-dbg-mode-visible="ptc"]').checked, true);
  assert.equal(panel.query('[data-dbg-mode-visible="chat"]').checked, false);
  assert.equal(panel.query('[data-dbg-mode-visible="standard"]').checked, false);
  assert.equal(panel.query('[data-dbg-mode-visible="minimal"]').checked, false);

  // Toggling standard writes agent-preset-registry.legacyEnabled and clears stale presentation.standard.hidden.
  await panel.click('[data-dbg-mode-visible="standard"]');
  await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  assert.deepEqual(registryForm.writes.at(-1), [{op: 'set', path: ['legacyEnabled'], value: true}]);
  assert.deepEqual(betterGuiForm.writes.at(-1), [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', 'standard', 'hidden']}]);
  assert.equal(panel.query('[data-dbg-mode-visible="standard"]').checked, true);

  // Toggling chat writes ui-agent-preset.chatEnabled and clears stale presentation.chat.hidden.
  await panel.click('[data-dbg-mode-visible="chat"]');
  await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  assert.deepEqual(chatForm.writes.at(-1), [{op: 'set', path: ['chatEnabled'], value: true}]);
  assert.deepEqual(betterGuiForm.writes.at(-1), [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', 'chat', 'hidden']}]);
  assert.equal(panel.query('[data-dbg-mode-visible="chat"]').checked, true);

  // External change in official DSH settings updates Better GUI checkbox immediately.
  await panel.react.act(async () => {
    chatForm.setExternal({chatEnabled: false});
    registryForm.setExternal({legacyEnabled: false});
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  assert.equal(panel.query('[data-dbg-mode-visible="chat"]').checked, false);
  assert.equal(panel.query('[data-dbg-mode-visible="standard"]').checked, false);

  // Toggling minimal writes explicit hidden: false when shown and unsets when hidden again.
  await panel.click('[data-dbg-mode-visible="minimal"]');
  assert.deepEqual(betterGuiForm.writes.at(-1), [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', 'minimal', 'hidden'], value: false}]);
  assert.equal(panel.query('[data-dbg-mode-visible="minimal"]').checked, true);

  await panel.click('[data-dbg-mode-visible="minimal"]');
  assert.deepEqual(betterGuiForm.writes.at(-1), [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', 'minimal', 'hidden']}]);
  assert.equal(panel.query('[data-dbg-mode-visible="minimal"]').checked, false);

  // Toggling ptc continues using Better GUI presentation.ptc.hidden.
  await panel.click('[data-dbg-mode-visible="ptc"]');
  assert.deepEqual(betterGuiForm.writes.at(-1), [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', 'ptc', 'hidden'], value: true}]);

  await panel.unmount();
});
