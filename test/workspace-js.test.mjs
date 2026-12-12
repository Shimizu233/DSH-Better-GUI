import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const client = await import('../client/modules/workspace-open-dir.ts');
const host = await import('../src/modules/workspace-open-dir.ts');

function installDom() {
  const dom = new JSDOM('');
  globalThis.document = dom.window.document;
  globalThis.MouseEvent = dom.window.MouseEvent;
  return dom;
}

function removeDom(dom) {
  dom.window.close();
  delete globalThis.document;
  delete globalThis.MouseEvent;
}

test('workspace parser accepts only copy labels carrying absolute paths', () => {
  const cases = [
    ['复制: C:\\Users\\alice\\project', 'C:\\Users\\alice\\project'],
    ['Copy: C:\\Users\\alice\\project', 'C:\\Users\\alice\\project'],
    ['复制: /home/alice/project', '/home/alice/project'],
    ['Copy: ~/projects/alpha', '~/projects/alpha'],
    ['复制: \\\\server\\share\\dir', '\\\\server\\share\\dir'],
    ['复制: 我的会话标题', null],
    ['Copy: untitled session', null],
    ['新建会话: workmenu', null],
    ['Copy: notes: something', null],
    ['', null],
  ];
  for (const [input, expected] of cases) assert.equal(client.pathFromAriaLabel(input), expected);
});

function createHostContext() {
  const routes = [];
  const warnings = [];
  const effects = [];
  const server = {
    register(route) {
      route.active = true;
      routes.push(route);
      return () => { route.active = false; };
    },
  };
  const ctx = {
    logger: { warn: message => warnings.push(message), info() {} },
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') effects.push(dispose);
    },
    get(key) {
      return key === 'webServer' ? server : undefined;
    },
  };
  return { ctx, routes, warnings, effects };
}

function response() {
  return {
    status: 0,
    body: '',
    writeHead(code) { this.status = code; },
    end(body) { this.body = body; },
  };
}

async function invoke(handler, {remoteAddress = '127.0.0.1', method = 'POST', body = ''} = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.socket = {remoteAddress};
  const res = response();
  const pending = handler(req, res);
  req.emit('data', body);
  req.emit('end');
  await pending;
  return res;
}

test('workspace Host registers the route and preserves request guards', async () => {
  const {ctx, routes, effects} = createHostContext();
  host.apply(ctx);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/dsh-better-gui/workspace-open');

  assert.equal((await invoke(routes[0].handler, {remoteAddress: '192.0.2.1'})).status, 403);
  assert.equal((await invoke(routes[0].handler, {method: 'GET'})).status, 405);
  assert.equal((await invoke(routes[0].handler, {body: '{}'})).status, 400);
  assert.equal((await invoke(routes[0].handler, {body: '{broken'})).status, 400);
  for (const dispose of effects) dispose();
  assert.equal(routes[0].active, false);
});

test('workspace Host is inert without webServer', () => {
  const ctx = {
    logger: {warn() {}},
    get: () => undefined,
  };
  assert.doesNotThrow(() => host.apply(ctx));
});

test('workspace Host returns 404 while the module is disabled', async () => {
  const {ctx, routes, effects} = createHostContext();
  let enabled = false;
  host.apply(ctx, () => enabled);
  const body = JSON.stringify({dir: 'C:\\Users\\alice\\project'});
  assert.equal((await invoke(routes[0].handler, {body})).status, 404);
  enabled = true;
  assert.equal((await invoke(routes[0].handler, {method: 'GET'})).status, 405);
  for (const dispose of effects) dispose();
});

test('workspace Host prefers the current desktopFiles service', async () => {
  const {ctx, routes, effects} = createHostContext();
  const get = ctx.get;
  const calls = [];
  ctx.get = key => key === 'desktopFiles'
    ? {open: async input => {
      calls.push(input);
      throw new Error('stop before launching the raise helper');
    }}
    : get(key);
  host.apply(ctx);
  const body = JSON.stringify({dir: 'C:\\Users\\alice\\project'});
  assert.equal((await invoke(routes[0].handler, {body})).status, 500);
  assert.deepEqual(calls, [{path: 'C:\\Users\\alice\\project'}]);
  for (const dispose of effects) dispose();
});

test('workspace Client opens a valid card and stops after disposal', async () => {
  const dom = installDom();
  const requests = [];
  const remoteCalls = [];
  globalThis.fetch = async (url, options) => {
    requests.push({url, options});
    return {ok: true, status: 200};
  };
  const ctx = {
    remote: {desktopFiles: {open: input => { remoteCalls.push(input); return Promise.resolve({ok: true}); }}},
    effect() {},
  };
  const dispose = client.mountWorkspace(ctx);
  document.body.innerHTML = '<div role="button" aria-label="Copy: C:\\Users\\alice\\project"><span>project</span></div>';
  const card = document.querySelector('[role="button"]');
  card.querySelector('span').dispatchEvent(new MouseEvent('click', {button: 0, bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/dsh-better-gui/workspace-open');
  assert.equal(JSON.parse(requests[0].options.body).dir, 'C:\\Users\\alice\\project');
  assert.equal(remoteCalls.length, 0);
  dispose();
  card.dispatchEvent(new MouseEvent('click', {button: 0, bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(requests.length, 1);
  delete globalThis.fetch;
  removeDom(dom);
});

test('workspace Client falls back to desktopFiles/open when the route is unreachable', async () => {
  const dom = installDom();
  const remoteCalls = [];
  globalThis.fetch = async () => { throw new Error('offline'); };
  const ctx = {
    remote: {desktopFiles: {open: input => { remoteCalls.push(input); return Promise.resolve({ok: true}); }}},
    effect() {},
  };
  const dispose = client.mountWorkspace(ctx);
  document.body.innerHTML = '<div role="button" aria-label="Copy: /home/alice/project"></div>';
  document.querySelector('[role="button"]').dispatchEvent(new MouseEvent('click', {button: 0, bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(remoteCalls, [{path: '/home/alice/project'}]);
  dispose();
  delete globalThis.fetch;
  removeDom(dom);
});

test('workspace Client resolves desktopFiles through its optional injected scope', async () => {
  const dom = installDom();
  const remoteCalls = [];
  globalThis.fetch = async () => { throw new Error('offline'); };
  const ctx = {
    remote: {},
    effect() {},
    inject(names, callback) {
      assert.deepEqual(names, ['remote.desktopFiles']);
      callback({
        remote: {desktopFiles: {open: input => { remoteCalls.push(input); return Promise.resolve({ok: true}); }}},
        effect(callback) { callback(); },
      });
    },
  };
  const dispose = client.mountWorkspace(ctx);
  document.body.innerHTML = '<div role="button" aria-label="Copy: /home/alice/project"></div>';
  document.querySelector('[role="button"]').dispatchEvent(new MouseEvent('click', {button: 0, bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(remoteCalls, [{path: '/home/alice/project'}]);
  dispose();
  delete globalThis.fetch;
  removeDom(dom);
});
