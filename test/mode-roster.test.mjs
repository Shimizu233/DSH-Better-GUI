import assert from 'node:assert/strict';
import test from 'node:test';

const {apply} = await import('../dist/modules/mode-switch.js');

function harness() {
  const routes = [];
  const effects = [];
  const service = {
    async select(_agent, id) { return id; },
    async remoteExportList() {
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
  const ctx = {
    logger: {info() {}, warn() {}},
    get(key) {
      if (key === 'webServer') return server;
      if (key === 'agentPresets') return service;
      if (key === 'tools') return {register: () => () => {}};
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
  return {ctx, routes, effects, service};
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

test('official roster route includes hidden official rows but no custom definitions', async () => {
  const {ctx, routes, effects, service} = harness();
  let enabled = true;
  apply(ctx, () => enabled, () => ({chat: {hidden: true}, 'anonymous-custom': {hidden: true}}));
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/dsh-better-gui/mode-roster');
  assert.deepEqual((await service.remoteExportList()).presets.map(row => row.id), ['standard', 'minimal', 'ptc', 'neko', 'anonymous-custom']);

  const roster = await invoke(routes[0]);
  assert.equal(roster.status, 200);
  assert.deepEqual(roster.json.presets.map(row => row.id), ['standard', 'chat', 'minimal', 'ptc']);
  assert.equal(roster.json.presets.some(row => row.name === '猫娘模式喵'), false);
  assert.equal(roster.json.presets.some(row => row.id === 'anonymous-custom'), false);
  assert.equal((await invoke(routes[0], {remoteAddress: '192.0.2.1'})).status, 403);
  assert.equal((await invoke(routes[0], {method: 'POST'})).status, 405);

  enabled = false;
  assert.equal((await invoke(routes[0])).status, 404);
  for (const dispose of effects.reverse()) dispose();
  assert.equal(routes[0].active, false);
});
