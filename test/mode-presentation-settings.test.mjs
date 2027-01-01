import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit';

function createForm() {
  const listeners = new Set();
  const writes = [];
  let snapshot = {
    status: 'ready', writable: true, revision: 1,
    value: {modules: {modeSwitch: {
      enabled: true,
      presentation: {standard: {name: '标准模式测试名'}, chat: {hidden: true}},
    }}},
  };
  const form = {
    writes,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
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
  const form = createForm();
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
