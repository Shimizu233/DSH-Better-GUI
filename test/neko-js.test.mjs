import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
  },
  matchMedia: () => ({matches: false}),
};
globalThis.fetch = async () => ({ok: false});
const client = await import('../client/modules/neko-hero.ts');
const host = await import('../src/modules/neko-hero.ts');

test('neko Client preserves CSS, presets, graphemes and migration behavior', () => {
  const api = client.__test;
  assert.match(api.buildSkin(api.sanitize({})), /font-size:12px;line-height:18px/);
  const custom = api.buildSkin(api.sanitize({headlineText: '第一句|第二句'}));
  assert.match(custom, /::before/);
  const titleCss = custom.split('\n').filter(line => line.includes('titleGroup')).join('\n');
  assert.doesNotMatch(titleCss, /::after/);
  assert.deepEqual(api.splitHeadline(' 甲 | 乙 || '), ['甲', '乙']);
  assert.deepEqual(api.splitGraphemes('a👩‍💻b'), ['a', '👩‍💻', 'b']);
  assert.equal(api.sanitize({badgeSize: 999}).badgeSize, 72);
  assert.equal(api.sanitize({headlineSize: -5}).headlineSize, 12);

  api.savePreset('  示例标题  ');
  api.savePreset('示例标题');
  api.savePreset('甲|乙');
  api.savePreset('   ');
  assert.deepEqual(api.listPresets(), ['示例标题', '甲|乙']);
  api.setRotatePresets(true);
  assert.deepEqual(api.headlinePhrases(), ['示例标题', '甲', '乙']);
  api.setHoldSeconds(3.4);
  assert.equal(api.getHoldSeconds(), 3.4);
  api.setHoldSeconds(999);
  assert.equal(api.getHoldSeconds(), 10);

  store.delete('neko-hero:presets-migrated');
  api.setRotatePresets(true);
  api.adoptServerExtras({headlinePresets: [], rotatePresets: false, holdSeconds: 5}, {pushBack: false});
  assert.equal(api.listPresets().length, 2);
  assert.equal(api.isRotatePresets(), true);
  api.adoptServerExtras({headlinePresets: ['服务端示例'], rotatePresets: false, holdSeconds: 2}, {pushBack: false});
  assert.deepEqual(api.listPresets(), ['服务端示例']);
  assert.equal(api.getHoldSeconds(), 2);
  api.deletePreset('服务端示例');
  assert.deepEqual(api.listPresets(), []);
  api.clearTypewriter();
});

test('neko Client uses O(1) random indices and keeps 300 presets in the pool', () => {
  const api = client.__test;
  assert.equal(api.randomPhraseIndex(1, 0), 0);
  assert.equal(api.randomPhraseIndex(4, -1, () => 0.5), 2);
  assert.equal(api.randomPhraseIndex(3, 1, () => 0), 0);
  assert.equal(api.randomPhraseIndex(3, 1, () => 0.5), 2);
  assert.equal(api.randomPhraseIndex(3, 1, () => 0.999999), 2);
  assert.equal(api.randomPhraseIndex(2, 8, () => 0.5), 1, 'a shrunken pool uses the uniform fallback');
  for (let previous = 0; previous < 8; previous += 1) {
    for (let roll = 0; roll < 20; roll += 1) {
      const next = api.randomPhraseIndex(8, previous, () => roll / 20);
      assert.equal(Number.isInteger(next), true);
      assert.equal(next >= 0 && next < 8, true);
      assert.notEqual(next, previous, 'the same item never repeats immediately');
    }
  }

  assert.equal(api.splitHeadline(Array.from({length: 12}, (_, i) => `句${i}`).join('|')).length, 12);
  assert.deepEqual(api.splitHeadline('喵|喵|甲'), ['喵', '甲']);
  const many = Array.from({length: 330}, (_, i) => `标题${i}`);
  api.adoptServerExtras({headlinePresets: many, rotatePresets: true, holdSeconds: 5}, {pushBack: false});
  assert.equal(api.listPresets().length, 300);
  assert.equal(api.listPresets()[299], '标题299');
  assert.equal(api.headlinePhrases().length, 300, 'the old 24-phrase rotation cap is gone');
  const multi = Array.from({length: 300}, (_, i) =>
    Array.from({length: 12}, (_, j) => `预设${i}-句${j}`).join('|'));
  api.adoptServerExtras({headlinePresets: multi, rotatePresets: true, holdSeconds: 5}, {pushBack: false});
  assert.equal(api.headlinePhrases().length, 3600, 'all phrases from all 300 presets enter the pool');
  api.adoptServerExtras({headlinePresets: ['甲|乙', '乙', '喵|喵'], rotatePresets: true}, {pushBack: false});
  assert.deepEqual(api.headlinePhrases(), ['甲', '乙', '喵'], 'duplicate text is unique across the whole pool');
  api.adoptServerExtras({headlinePresets: [], rotatePresets: false, holdSeconds: 5}, {pushBack: false});
  api.clearTypewriter();
});

function createHostContext() {
  const routes = [];
  const effects = [];
  const server = {
    register(route) {
      routes.push(route);
      return () => { route.active = false; };
    },
  };
  const child = {
    get: key => key === 'webServer' ? server : undefined,
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') effects.push(dispose);
    },
  };
  const ctx = { inject: (_names, callback) => callback(child) };
  return {ctx, routes, effects};
}

function response() {
  return {
    status: 0,
    body: '',
    writeHead(code) { this.status = code; },
    end(body) { this.body = body; },
  };
}

async function invoke(handler, {method = 'GET', hostName = '127.0.0.1:3080', body = ''} = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {host: hostName};
  req.destroy = () => {};
  const res = response();
  const pending = handler(req, res);
  if (body !== '') req.emit('data', Buffer.from(body));
  req.emit('end');
  await pending;
  return {...res, json: res.body === '' ? undefined : JSON.parse(res.body)};
}

test('neko Host uses an isolated DSH_HOME and preserves JSON and backup semantics', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'dbg-neko-test-'));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = temp;
  try {
    const {ctx, routes, effects} = createHostContext();
    host.apply(ctx);
    assert.equal(routes[0].path, '/dsh-better-gui/neko-hero');

    const initial = await invoke(routes[0].handler);
    assert.equal(initial.status, 200);
    assert.equal(initial.json.badgeSize, 12);
    assert.deepEqual(initial.json.headlinePresets, []);

    const saved = await invoke(routes[0].handler, {
      method: 'POST',
      body: JSON.stringify({badgeText: '测试版', headlinePresets: ['第一句', '第二句']}),
    });
    assert.equal(saved.json.badgeText, '测试版');
    assert.deepEqual(saved.json.headlinePresets, ['第一句', '第二句']);

    await invoke(routes[0].handler, {
      method: 'POST',
      body: JSON.stringify({headlinePresets: ['新句子']}),
    });
    const presets = JSON.parse(readFileSync(join(temp, 'neko-hero', 'presets.json'), 'utf8'));
    assert.deepEqual(presets, ['新句子']);
    const settings = JSON.parse(readFileSync(join(temp, 'neko-hero', 'settings.json'), 'utf8'));
    assert.equal(settings.badgeText, '测试版');
    assert.equal('headlinePresets' in settings, false);

    // 330 deliberately long entries exceed the historical 64KB body limit.
    // The route must retain the first 300 rather than rejecting or truncating the pool early.
    const many = Array.from({length: 330}, (_, i) => `${i}:${'喵'.repeat(150)}`);
    const large = await invoke(routes[0].handler, {
      method: 'POST', body: JSON.stringify({headlinePresets: many}),
    });
    assert.equal(large.status, 200);
    assert.equal(large.json.headlinePresets.length, 300);
    assert.equal(large.json.headlinePresets[299], `299:${'喵'.repeat(150)}`);
    const largeOnDisk = JSON.parse(readFileSync(join(temp, 'neko-hero', 'presets.json'), 'utf8'));
    assert.equal(largeOnDisk.length, 300);

    assert.equal((await invoke(routes[0].handler, {hostName: 'example.com'})).status, 403);
    assert.equal((await invoke(routes[0].handler, {method: 'POST', body: '{bad'})).status, 400);
    for (const dispose of effects) dispose();
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(temp, {recursive: true, force: true});
  }
});

test('neko Host returns 404 without touching disk while disabled', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'dbg-neko-disabled-'));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = temp;
  try {
    const {ctx, routes, effects} = createHostContext();
    host.apply(ctx, () => false);
    const result = await invoke(routes[0].handler);
    assert.equal(result.status, 404);
    for (const dispose of effects) dispose();
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(temp, {recursive: true, force: true});
  }
});
