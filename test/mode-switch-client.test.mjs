import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit';

const copy = {
  standardName: '标准模式测试名',
  cordisName: '创造模式测试名',
  chatName: '聊天模式',
  chatDescription: '接近 DeepSeek 网页版的聊天体验。',
  switchHint: '切换本会话的模式',
  menuLabel: '本会话模式',
  listUnavailable: '模式列表不可用',
  serviceUnavailable: '当前宿主没有模式切换接口',
  switchFailed: '切换失败',
  noSession: '没有活动会话',
  loading: '正在加载模式…',
};
const t = key => copy[key] ?? key;
const presetCopy = {
  presetStandardName: '传统模式',
  presetCordisName: '创造模式',
  presetChatName: '聊天模式',
  presetAgentName: '智能体模式',
  presetMinimalName: '极简模式',
};
const presetT = key => presetCopy[key] ?? key;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function enabledForm() {
  return {
    getSnapshot: () => ({
      status: 'ready',
      writable: true,
      value: {modules: {modeSwitch: {enabled: true}}},
    }),
    subscribe: () => () => {},
    mutate: async () => true,
  };
}

test('official label shadowing supports keyboard selection, visible failures and disposal', async () => {
  const host = createHost();
  const presentation = {
    standard: {name: '标准模式测试名'},
    chat: {hidden: true},
    'anonymous-custom': {hidden: true, name: '不应覆盖自定义'},
  };
  host.configForms = {get: () => ({
    ...enabledForm(),
    value: {modules: {modeSwitch: {enabled: true, presentation}}},
  })};
  host.remote = {agentPresets: {list: async () => ({}), select: async () => ({})}};

  // Simulate the official AgentPresetLabel occupying its normal list cell.
  // SlotCore's contract is that the lowest-priority live occupant renders.
  const originalRegister = host.slots.register;
  host.slots.register = (definition, component) => {
    const unregister = originalRegister(definition, component);
    const registration = host.registrations.slots.find(entry =>
      entry.definition === definition && entry.component === component);
    return () => {
      const index = host.registrations.slots.indexOf(registration);
      if (index !== -1) host.registrations.slots.splice(index, 1);
      unregister();
    };
  };
  host.slots.register({
    name: 'conversation.session.header.actions',
    id: 'agent-preset',
    order: -10,
    priority: 0,
  }, () => null);
  const activeLabel = () => host.registrations.slots
    .filter(entry => entry.definition.name === 'conversation.session.header.actions'
      && entry.definition.id === 'agent-preset')
    .sort((a, b) => (a.definition.priority ?? 0) - (b.definition.priority ?? 0))[0];
  const originalSlot = host.slot;
  host.slot = name => name === 'conversation.session.header.actions' ? activeLabel() : originalSlot(name);

  const disposers = [];
  const originalEffect = host.effect;
  host.effect = run => {
    const dispose = originalEffect(run);
    disposers.push(dispose);
    return dispose;
  };

  const attempts = [];
  const selected = [];
  let refused = false;
  const useSessions = selector => selector({
    byId: {s1: {projectionValues: {agentPreset: 'standard'}}},
  });
  const listPresets = async () => ({
    ok: true,
    value: {presets: [
      {id: 'standard'},
      {id: 'cordis'},
      {id: 'chat'},
      {id: 'minimal'},
      {id: 'ptc'},
      {id: 'anonymous-custom'},
      {id: 'broken', name: 'Broken mode', broken: 'Preset failed to load'},
    ]},
  });
  const selectPreset = async (sessionId, preset) => {
    attempts.push([sessionId, preset]);
    if (refused) return {ok: false, error: {message: 'agent-preset/locked'}};
    selected.push([sessionId, preset]);
    return {ok: true};
  };

  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {useSessions, listPresets, selectPreset, sessionId: 's1', t, presetT, presentation},
  });
  assert.match(panel.text(), /标准模式测试名/);
  assert.equal(activeLabel().definition.priority, -1);
  assert.equal(activeLabel().definition.order, -10);
  assert.equal(activeLabel().definition.locale, 'mode-switch');
  assert.equal(host.registrations.slots.some(entry => entry.definition.id === 'mode-switch'), false);
  assert.equal(panel.queryAll('.dms-chip').length, 1);
  assert.equal(panel.attributes('.dms-chip')['aria-haspopup'], 'menu');
  assert.equal(panel.attributes('.dms-chip')['aria-expanded'], 'false');

  const key = async (element, key) => {
    await panel.react.act(async () => {
      element.dispatchEvent(new panel.window.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
      }));
      await tick();
    });
  };
  const currentRow = () => panel.window.document.querySelector('.dms-row[data-current="true"]');
  const nextRow = () => panel.window.document.querySelector('.dms-row[data-current="false"]:not([title])');

  await panel.click('.dms-chip');
  assert.equal(panel.attributes('.dms-chip')['aria-expanded'], 'true');
  assert.equal(panel.window.document.querySelector('[role="menu"]').getAttribute('aria-label'), '本会话模式');
  assert.doesNotMatch(panel.window.document.body.textContent, /聊天模式/);
  assert.match(panel.window.document.body.textContent, /智能体模式/);
  assert.match(panel.window.document.body.textContent, /极简模式/);
  assert.match(panel.window.document.body.textContent, /anonymous-custom/);
  assert.doesNotMatch(panel.window.document.body.textContent, /不应覆盖自定义/);
  assert.equal(panel.window.document.activeElement, currentRow());
  const brokenRow = panel.window.document.querySelector('.dms-row[title="Preset failed to load"]');
  assert.equal(brokenRow.getAttribute('aria-disabled'), 'true');
  assert.equal(brokenRow.getAttribute('tabindex'), '-1');
  await key(currentRow(), 'ArrowDown');
  assert.equal(panel.window.document.activeElement, nextRow());
  await key(nextRow(), 'Enter');
  assert.deepEqual(selected, [['s1', 'cordis']]);
  assert.equal(panel.window.document.querySelector('[role="menu"]'), null, 'success closes the menu');

  refused = true;
  await panel.click('.dms-chip');
  await key(currentRow(), 'ArrowDown');
  await key(nextRow(), 'Enter');
  assert.deepEqual(attempts, [['s1', 'cordis'], ['s1', 'cordis']]);
  assert.equal(panel.window.document.querySelector('[role="menu"]') !== null, true, 'failure keeps the menu open');
  assert.match(panel.window.document.querySelector('[role="alert"]').textContent, /agent-preset\/locked/);
  await key(panel.window.document.querySelector('[role="menu"]'), 'Escape');
  assert.equal(panel.window.document.querySelector('[role="menu"]'), null);
  assert.equal(panel.window.document.activeElement, panel.query('.dms-chip'));

  const documentRef = panel.document;
  await panel.unmount();
  for (const dispose of disposers.reverse()) dispose();
  assert.equal(documentRef.querySelector('[data-plugin-css="dsh-better-gui/mode-switch.css"]'), null);
  assert.equal(activeLabel().definition.priority, 0, 'official label becomes active again');
});

test('mode switch matches the official empty-preset behavior', async () => {
  const host = createHost();
  host.configForms = {get: enabledForm};
  host.remote = {agentPresets: {list: async () => ({}), select: async () => ({})}};
  let listCalls = 0;
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {
      useSessions: selector => selector({byId: {s1: {projectionValues: {}}}}),
      listPresets: async () => { listCalls += 1; return {ok: true, value: {presets: []}}; },
      selectPreset: async () => ({ok: true}),
      sessionId: 's1',
      t,
      presetT,
      presentation: {},
    },
  });
  assert.equal(panel.query('.dms-chip'), null);
  assert.equal(panel.text(), '');
  assert.equal(listCalls, 0, 'an absent preset does not fetch a roster');
  await panel.unmount();
});

test('empty presentation keeps official names and the full roster', async () => {
  const host = createHost();
  host.configForms = {get: enabledForm};
  host.remote = {agentPresets: {list: async () => ({}), select: async () => ({})}};
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {
      useSessions: selector => selector({byId: {s1: {projectionValues: {agentPreset: 'standard'}}}}),
      listPresets: async () => ({ok: true, value: {presets: [{id: 'standard'}, {id: 'minimal'}]}}),
      selectPreset: async () => ({ok: true}),
      sessionId: 's1',
      t,
      presetT,
      presentation: {},
    },
  });
  assert.match(panel.text(), /传统模式/);
  assert.doesNotMatch(panel.text(), /标准模式测试名/);
  await panel.click('.dms-chip');
  assert.match(panel.window.document.body.textContent, /极简模式/);
  await panel.unmount();
});

test('mode switch falls back to legacy presetPtcName and yields when selectable on started session', async () => {
  const host = createHost();
  host.configForms = {get: enabledForm};
  host.remote = {agentPresets: {list: async () => ({}), select: async () => ({})}};
  const legacyPanel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {
      useSessions: selector => selector({byId: {s1: {projectionValues: {agentPreset: 'ptc'}}}}),
      listPresets: async () => ({ok: true, value: {presets: [{id: 'ptc'}]}}),
      selectPreset: async () => ({ok: true}),
      sessionId: 's1',
      t,
      presetT: key => ({presetPtcName: 'PTC 模式'}[key] ?? key),
      presentation: {},
    },
  });
  assert.match(legacyPanel.text(), /PTC 模式/);
  await legacyPanel.unmount();

  const yieldingPanel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {
      useSessions: selector => selector({byId: {s1: {projectionValues: {
        agentPreset: 'ptc',
        sessionListMetadata: {blank: false},
        agentPresetSelectable: true,
      }}}}),
      listPresets: async () => ({ok: true, value: {presets: [{id: 'ptc'}]}}),
      selectPreset: async () => ({ok: true}),
      sessionId: 's1',
      t,
      presetT,
      presentation: {},
    },
  });
  assert.equal(yieldingPanel.query('.dms-chip'), null);
  await yieldingPanel.unmount();
});

test('mode switch syncs chat with ui-agent-preset.chatEnabled and ignores stale host-managed hidden flags', async () => {
  const listeners = new Set();
  let chatEnabled = false;
  const chatForm = {
    getSnapshot: () => ({status: 'ready', writable: true, value: {chatEnabled}}),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    mutate: async () => true,
  };
  const host = createHost();
  host.configForms = {get: enabledForm};
  host.remote = {agentPresets: {list: async () => ({}), select: async () => ({})}};
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'conversation.session.header.actions',
    props: {
      useSessions: selector => selector({byId: {s1: {projectionValues: {agentPreset: 'ptc'}}}}),
      listPresets: async () => ({
        ok: true,
        value: {
          presets: [{id: 'ptc'}, {id: 'chat'}, {id: 'standard'}],
          legacyIds: ['standard'],
          legacyEnabled: true,
        },
      }),
      selectPreset: async () => ({ok: true}),
      sessionId: 's1',
      t,
      presetT,
      presentation: {chat: {hidden: true}, standard: {hidden: true}},
      chatForm,
    },
  });
  await panel.click('.dms-chip');
  assert.doesNotMatch(panel.window.document.body.textContent, /聊天模式/);
  assert.match(panel.window.document.body.textContent, /传统模式/);

  await panel.react.act(async () => {
    chatEnabled = true;
    for (const listener of listeners) listener();
    await tick();
  });
  assert.match(panel.window.document.body.textContent, /聊天模式/);
  await panel.unmount();
});
