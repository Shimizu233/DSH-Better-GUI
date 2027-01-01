import assert from 'node:assert/strict';
import test from 'node:test';

const {apply, patchAgentPresets, restoreAgentPresets} = await import('../dist/modules/mode-switch.js');

function harness({withOffered = false, legacyEnabled = false, withChatSetting = false} = {}) {
  const routes = [];
  const effects = [];
  const definitions = new Map([
    ['ptc', {config: {id: 'ptc', order: 1}}],
    ['chat', {config: {id: 'chat', order: 2}}],
    ['standard', {config: {id: 'standard', order: 3, availability: 'legacy'}}],
    ['minimal', {config: {id: 'minimal', order: 4, availability: 'hidden'}}],
    ['neko', {config: {id: 'neko', name: '猫娘模式喵', order: 20}}],
  ]);
  const service = {
    definitions,
    config: {legacyEnabled: {get: () => legacyEnabled}},
    async select(_agent, id) { return id; },
    async list() {
      return [...definitions.values()].map(({config}) => ({
        id: config.id,
        ...(config.name === undefined ? {} : {name: config.name}),
        ...(config.order === undefined ? {} : {order: config.order}),
      }));
    },
    ...(withOffered ? {
      offered(id) {
        const availability = definitions.get(id)?.config.availability;
        return availability === undefined || (availability === 'legacy' && legacyEnabled);
      },
    } : {}),
    async remoteExportList() {
      if (withOffered) {
        const presets = [];
        const legacyIds = [];
        const unavailable = {};
        for (const row of await this.list()) {
          if (definitions.get(row.id)?.config.availability === 'legacy') legacyIds.push(row.id);
          if (this.offered(row.id)) presets.push({...row, isDefault: row.id === 'ptc'});
          else unavailable[row.id] = row;
        }
        unavailable.cordis = {id: 'standard'};
        return {presets, legacyIds, legacyEnabled, unavailable};
      }
      return {presets: [
        {id: 'standard'},
        {id: 'chat'},
        {id: 'minimal'},
        {id: 'ptc'},
        {id: 'neko', name: '猫娘模式喵'},
        {id: 'anonymous-custom'},
      ]};
    },
  };
  const server = {
    register(route) {
      routes.push(route);
      return () => { route.active = false; };
    },
  };
  const settings = {
    describe() {
      return withChatSetting
        ? [{ns: 'ui-agent-preset', value: {chatEnabled: true}}]
        : [];
    },
  };
  const ctx = {
    logger: {info() {}, warn() {}},
    get(key) {
      if (key === 'webServer') return server;
      if (key === 'agentPresets') return service;
      if (key === 'tools') return {register: () => () => {}};
      if (key === 'settings') return settings;
      return undefined;
    },
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') effects.push(dispose);
    },
    inject(_names, callback) {
      return callback({
        agentPresets: service,
        get: key => ctx.get(key),
        effect: ctx.effect,
        logger: ctx.logger,
      });
    },
  };
  return {ctx, routes, effects, service, setLegacy: value => { legacyEnabled = value; }};
}

async function invoke(route, {method = 'GET', remoteAddress = '127.0.0.1'} = {}) {
  const req = {method, socket: {remoteAddress}};
  const res = {
    status: 0,
    body: '',
    writeHead(code) { this.status = code; },
    end(body) { this.body = body; },
  };
  await route.handler(req, res);
  return {...res, json: res.body === '' ? undefined : JSON.parse(res.body)};
}

test('official roster route includes hidden official rows but no custom definitions (legacy host)', async () => {
  const {ctx, routes, effects, service} = harness();
  let enabled = true;
  apply(ctx, () => enabled, () => ({chat: {hidden: true}, 'anonymous-custom': {hidden: true}}));
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/dsh-better-gui/mode-roster');
  assert.deepEqual((await service.remoteExportList()).presets.map(row => row.id), ['standard', 'minimal', 'ptc', 'neko', 'anonymous-custom']);

  const roster = await invoke(routes[0]);
  assert.equal(roster.status, 200);
  assert.deepEqual(roster.json.presets.map(row => row.id), ['ptc', 'chat', 'standard', 'minimal']);
  assert.equal(roster.json.presets.some(row => row.name === '猫娘模式喵'), false);
  assert.equal(roster.json.presets.some(row => row.id === 'anonymous-custom'), false);
  assert.equal((await invoke(routes[0], {remoteAddress: '192.0.2.1'})).status, 403);
  assert.equal((await invoke(routes[0], {method: 'POST'})).status, 405);

  enabled = false;
  assert.equal((await invoke(routes[0])).status, 404);
  for (const dispose of effects.reverse()) dispose();
  assert.equal(routes[0].active, false);
});

test('DSH 0.4.1 offered sync honors legacyEnabled, chat toggle, minimal tri-state hidden, and restores cleanly', async () => {
  const {ctx, routes, service, setLegacy} = harness({
    withOffered: true,
    legacyEnabled: false,
    withChatSetting: true,
  });
  let presentation = {
    chat: {hidden: true},
    standard: {hidden: true},
    ptc: {hidden: true},
  };
  apply(ctx, () => true, () => presentation);

  // Stale chat.hidden and standard.hidden are ignored when Host owns those toggles;
  // minimal stays hidden when unset; ptc honors hidden: true.
  assert.equal(service.offered('chat'), true);
  assert.equal(service.offered('standard'), false);
  assert.equal(service.offered('minimal'), false);
  assert.equal(service.offered('ptc'), false);
  assert.deepEqual((await service.remoteExportList()).presets.map(row => row.id), ['chat', 'neko']);

  // Enabling legacyEnabled and setting minimal.hidden = false and ptc.hidden = false exposes all five.
  setLegacy(true);
  presentation = {minimal: {hidden: false}, ptc: {hidden: false}};
  assert.equal(service.offered('standard'), true);
  assert.equal(service.offered('minimal'), true);
  assert.equal(service.offered('ptc'), true);
  assert.deepEqual((await service.remoteExportList()).presets.map(row => row.id), ['ptc', 'chat', 'standard', 'minimal', 'neko']);

  // /dsh-better-gui/mode-roster always returns all four real official presets (no cordis alias, no custom).
  setLegacy(false);
  presentation = {};
  const roster = await invoke(routes[0]);
  assert.equal(roster.status, 200);
  assert.deepEqual(roster.json.presets.map(row => row.id), ['ptc', 'chat', 'standard', 'minimal']);
  assert.equal(roster.json.presets.find(row => row.id === 'standard').availability, 'legacy');
  assert.equal(roster.json.presets.find(row => row.id === 'minimal').availability, 'hidden');
  assert.equal(roster.json.legacyEnabled, false);
  assert.deepEqual(roster.json.legacyIds, ['standard']);
  assert.equal(roster.json.chatManagedByHost, true);

  // Restoring removes all wrappers cleanly.
  const originalOffered = service.offered;
  restoreAgentPresets(service);
  assert.notEqual(service.offered, originalOffered);
  assert.equal(service.offered('minimal'), false);
  assert.equal(patchAgentPresets(service, null, () => true, () => ({minimal: {hidden: false}}), ctx), true);
  assert.equal(service.offered('minimal'), true);
  restoreAgentPresets(service);
});
