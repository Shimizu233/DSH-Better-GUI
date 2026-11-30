import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const client = require('../client/modules/workspace-open-dir.cjs');
const host = await import('../src/modules/workspace-open-dir.js');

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
  const server = {
    register(route) {
      routes.push(route);
      return () => {};
    },
  };
  const ctx = {
    logger: { warn: message => warnings.push(message), info() {} },
    get(key) {
      return key === 'webServer' ? server : undefined;
    },
  };
  return { ctx, routes, warnings };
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
  const {ctx, routes} = createHostContext();
  host.apply(ctx);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/dsh-workspace-open-dir/open');

  assert.equal((await invoke(routes[0].handler, {remoteAddress: '192.0.2.1'})).status, 403);
  assert.equal((await invoke(routes[0].handler, {method: 'GET'})).status, 405);
  assert.equal((await invoke(routes[0].handler, {body: '{}'})).status, 400);
  assert.equal((await invoke(routes[0].handler, {body: '{broken'})).status, 400);
});

test('workspace Host is inert without webServer', () => {
  const ctx = {
    logger: {warn() {}},
    get: () => undefined,
  };
  assert.doesNotThrow(() => host.apply(ctx));
});
