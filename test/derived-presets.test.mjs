import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {
  apply,
  buildCustomDefinition,
  DerivedPresetRegistry,
  mergeUnrestrictedExtraPresets,
  readPtcConfig,
  syncUnrestrictedExtraPresets,
} from '../dist/modules/derived-presets.js';
import {DerivedPresetStore, normalizeCustomPresets, PresetValidationError} from '../dist/modules/derived-presets-store.js';

function withoutPersona(rows) {
  return rows.filter(row => row.id !== 'persona');
}

function findRow(rows, id) {
  for (const row of rows) {
    if (row.id === id) return row;
    if (Array.isArray(row.config)) {
      const nested = findRow(row.config, id);
      if (nested) return nested;
    }
  }
  return undefined;
}

function createService() {
  const active = new Map();
  return {
    active,
    async register(definition) {
      if (active.has(definition.id)) throw new Error(`Duplicate agent preset: ${definition.id}`);
      active.set(definition.id, definition);
      return async () => { active.delete(definition.id); };
    },
  };
}

const one = {id: 'one', name: 'One', prompt: 'P1', mode: 'replace'};
const two = {id: 'two', name: 'Two', prompt: 'P2', mode: 'append'};

test('custom replace mode changes only the persona prefix of ptc', () => {
  const base = readPtcConfig();
  const derived = buildCustomDefinition({id: 'custom', name: 'Custom', prompt: 'CUSTOM_PREFIX', mode: 'replace'});
  assert.deepEqual(withoutPersona(derived.plugins), withoutPersona(base.plugins));
  const persona = derived.plugins.find(row => row.id === 'persona');
  assert.equal(persona.config.prefix, 'CUSTOM_PREFIX');
  assert.equal('suffix' in persona.config, false);
  assert.equal('availability' in derived, false);
  assert.equal(derived.id, 'custom');
});

test('custom append mode preserves the ptc prefix and writes only suffix', () => {
  const base = readPtcConfig();
  const derived = buildCustomDefinition({id: 'agent', name: 'Agent', prompt: 'CUSTOM_SUFFIX', mode: 'append'});
  const basePersona = base.plugins.find(row => row.id === 'persona');
  const persona = derived.plugins.find(row => row.id === 'persona');
  assert.equal(persona.config.prefix, basePersona.config.prefix);
  assert.equal(persona.config.suffix, 'CUSTOM_SUFFIX');
  assert.deepEqual(withoutPersona(derived.plugins), withoutPersona(base.plugins));
  assert.equal('availability' in derived, false);
});

test('custom presets inherit current ptc capabilities', () => {
  const derived = buildCustomDefinition({id: 'custom', name: 'Custom', prompt: 'P', mode: 'replace'});
  assert.ok(findRow(derived.plugins, 'tool-registry-ptc') !== undefined, 'inherits PTC tool registry');
  const subagent = findRow(derived.plugins, 'tool-subagent');
  assert.equal(subagent.config.modelSelection, true);
  assert.equal(subagent.config.modelDiscovery, true);
  assert.ok(derived.plugins.some(row => row.id === 'time-context'));
  assert.ok(derived.plugins.some(row => row.id === 'tool-schedule'));
});

test('mergeUnrestrictedExtraPresets preserves user entries and removes stale managed ones', () => {
  assert.deepEqual(
    mergeUnrestrictedExtraPresets(['manual', 'old-custom'], ['old-custom'], ['new-custom', 'manual']),
    ['manual', 'new-custom'],
  );
  assert.deepEqual(
    mergeUnrestrictedExtraPresets(['manual', 'old-custom'], ['old-custom'], []),
    ['manual'],
  );
});

test('syncUnrestrictedExtraPresets updates settings, retries conflict, and skips when absent', async () => {
  const absent = { get: () => undefined };
  assert.equal(await syncUnrestrictedExtraPresets(absent, [], ['neko']), false);

  let revision = 1;
  let extraPresets = ['manual', 'old'];
  let conflictOnce = true;
  const writes = [];
  const settings = {
    describe: () => [{ ns: 'unrestricted', revision, value: { extraPresets } }],
    async mutate(ns, ops, expectedRevision) {
      if (conflictOnce) {
        conflictOnce = false;
        revision += 1;
        const err = new Error('conflict');
        err.code = 'SETTINGS_CONFLICT';
        throw err;
      }
      assert.equal(ns, 'unrestricted');
      assert.equal(expectedRevision, revision);
      writes.push(ops);
      extraPresets = ops[0].value;
      revision += 1;
    },
  };
  const ctx = { get: key => key === 'settings' ? settings : undefined };
  assert.equal(await syncUnrestrictedExtraPresets(ctx, ['old'], ['neko']), true);
  assert.deepEqual(extraPresets, ['manual', 'neko']);
  assert.equal(writes.length, 1);
  // Second identical call is a no-op.
  assert.equal(await syncUnrestrictedExtraPresets(ctx, ['neko'], ['neko']), false);
  assert.equal(writes.length, 1);
});

test('registry reconciles replacements and owns every disposer', async () => {
  const service = createService();
  const registry = new DerivedPresetRegistry(service);
  await registry.sync([one, two]);
  assert.deepEqual([...service.active.keys()], ['one', 'two']);
  await registry.sync([{...one, prompt: 'UPDATED'}]);
  assert.deepEqual([...service.active.keys()], ['one']);
  assert.equal(service.active.get('one').plugins.find(row => row.id === 'persona').config.prefix, 'UPDATED');
  await registry.dispose();
  assert.equal(service.active.size, 0);
  await registry.sync([two]);
  assert.equal(service.active.size, 0);
});

test('registry restores the previous working roster after a failed replacement', async () => {
  const service = createService();
  service.active.set('taken', {id: 'taken'});
  const registry = new DerivedPresetRegistry(service);
  await registry.sync([one]);
  await assert.rejects(registry.sync([one, {...two, id: 'taken'}]), /Duplicate agent preset/);
  assert.deepEqual(registry.activeIds, ['one']);
  assert.equal(service.active.get('one').plugins.find(row => row.id === 'persona').config.prefix, 'P1');
  await registry.dispose();
  assert.equal(service.active.has('one'), false);
  assert.equal(service.active.has('taken'), true);
});

test('registry does not drop a queued revert to the currently mounted definition', async () => {
  const service = createService();
  const originalRegister = service.register;
  let release;
  let entered;
  const gate = new Promise(resolve => { release = resolve; });
  const registrationStarted = new Promise(resolve => { entered = resolve; });
  service.register = async definition => {
    if (definition.id === 'one' && definition.plugins.find(row => row.id === 'persona').config.prefix === 'P2') {
      entered();
      await gate;
    }
    return originalRegister(definition);
  };
  const registry = new DerivedPresetRegistry(service);
  await registry.sync([one]);
  const updating = registry.sync([{...one, prompt: 'P2'}]);
  await registrationStarted;
  const reverting = registry.sync([one]);
  release();
  await Promise.all([updating, reverting]);
  assert.equal(service.active.get('one').plugins.find(row => row.id === 'persona').config.prefix, 'P1');
  await registry.dispose();
});

test('registry retries the same document after a duplicate owner is removed', async () => {
  const service = createService();
  service.active.set('taken', {id: 'taken'});
  const registry = new DerivedPresetRegistry(service);
  await assert.rejects(registry.sync([{...one, id: 'taken'}]), /Duplicate agent preset/);
  service.active.delete('taken');
  await registry.sync([{...one, id: 'taken'}]);
  assert.deepEqual(registry.activeIds, ['taken']);
  await registry.dispose();
});

test('validation rejects collisions, malformed ids, and empty prompts', () => {
  assert.throws(() => normalizeCustomPresets([{...one, id: 'standard'}]), PresetValidationError);
  assert.throws(() => normalizeCustomPresets([{...one, id: 'chat'}]), /reserved: chat/);
  assert.throws(() => normalizeCustomPresets([one, one]), /duplicate preset id/);
  assert.throws(() => normalizeCustomPresets([{...one, id: 'Not Valid'}]), /invalid preset id/);
  assert.throws(() => normalizeCustomPresets([{...one, prompt: '  '}]), /prompt must not be empty/);
  assert.equal(normalizeCustomPresets([{...one, prompt: '  exact whitespace  '}])[0].prompt, '  exact whitespace  ');
  assert.equal(normalizeCustomPresets([{...one, description: '  自定义简介  '}])[0].description, '自定义简介');
  assert.equal('description' in normalizeCustomPresets([{...one, description: '   '}])[0], false);
  assert.equal(buildCustomDefinition({...one, description: '自定义简介'}).description, '自定义简介');
  assert.equal(buildCustomDefinition({...one, description: '   '}).description, '自定义 Prompt 预设；工具与配置跟随上游 ptc（智能体模式）。');
});

test('private preset JSON persists atomically and keeps the previous document', () => {
  const temp = mkdtempSync(join(tmpdir(), 'dbg-derived-store-'));
  try {
    const file = join(temp, 'nested', 'presets.json');
    const store = new DerivedPresetStore(file);
    assert.deepEqual(store.read(), []);
    store.replace([one]);
    store.replace([two]);
    assert.deepEqual(store.read(), [{...two, order: 20}]);
    assert.deepEqual(JSON.parse(readFileSync(`${file}.bak`, 'utf8')).presets, [{...one, order: 20}]);
    assert.throws(() => store.replace([{...one, id: 'bad id'}]), /invalid preset id/);
    assert.deepEqual(store.read(), [{...two, order: 20}]);
    writeFileSync(file, '{broken', 'utf8');
    assert.throws(() => store.read(), /Invalid derived preset JSON/);
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
});

function response() {
  return {
    status: 0,
    body: '',
    writeHead(code) { this.status = code; },
    end(body) { this.body = body ?? ''; },
  };
}

async function invoke(handler, {method = 'GET', body = '', address = '127.0.0.1'} = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.socket = {remoteAddress: address};
  req.pause = () => {};
  const res = response();
  const pending = handler(req, res);
  if (body !== '') req.emit('data', Buffer.from(body));
  req.emit('end');
  await pending;
  return {...res, json: res.body === '' ? undefined : JSON.parse(res.body)};
}

async function settle() {
  for (let index = 0; index < 8; index += 1) await new Promise(resolve => setImmediate(resolve));
}

test('Host API persists, reconciles, guards requests, syncs unrestricted, and unregisters on disable', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'dbg-derived-host-'));
  const file = join(temp, 'presets.json');
  let enabled = false;
  let listener;
  let cleanup;
  const routes = [];
  const service = createService();
  let extraPresets = ['manual'];
  const settings = {
    describe: () => [{ ns: 'unrestricted', revision: 1, value: { extraPresets } }],
    async mutate(_ns, ops) { extraPresets = ops[0].value; },
  };
  const child = {
    agentPresets: service,
    webServer: {register(route) { routes.push(route); return () => { route.disposed = true; }; }},
    get(key) { return key === 'settings' ? settings : this[key]; },
    on(event, callback) { assert.equal(event, 'settings/document-updated'); listener = callback; return () => { listener = undefined; }; },
    effect(factory) { cleanup = factory(); },
    logger: {info() {}, warn() {}},
  };
  const ctx = {
    inject(_services, callback) { callback(child); },
    get(key) { return key === 'settings' ? settings : undefined; },
    logger: child.logger,
  };
  try {
    apply(ctx, {isEnabled: () => enabled, filePath: file});
    await settle();
    assert.equal(routes[0].path, '/dsh-better-gui/presets');
    assert.equal((await invoke(routes[0].handler)).status, 404);
    assert.equal(existsSync(file), false);

    enabled = true;
    listener('better-gui', 1);
    await settle();
    const saved = await invoke(routes[0].handler, {method: 'POST', body: JSON.stringify({presets: [one]})});
    assert.equal(saved.status, 200);
    assert.deepEqual([...service.active.keys()], ['one']);
    assert.deepEqual(new DerivedPresetStore(file).read(), [{...one, order: 20}]);
    await settle();
    assert.deepEqual(extraPresets, ['manual', 'one']);

    const updated = await invoke(routes[0].handler, {method: 'POST', body: JSON.stringify({presets: [{...one, mode: 'append'}]})});
    assert.equal(updated.status, 200);
    assert.equal(service.active.get('one').plugins.find(row => row.id === 'persona').config.suffix, 'P1');
    assert.equal((await invoke(routes[0].handler, {method: 'POST', body: JSON.stringify({presets: [{...one, id: 'bad id'}]})})).status, 400);
    assert.equal((await invoke(routes[0].handler, {address: '192.0.2.1'})).status, 403);

    enabled = false;
    listener('include:better-gui', 2);
    await settle();
    assert.equal(service.active.size, 0);
    assert.deepEqual(extraPresets, ['manual']);

    enabled = true;
    listener('better-gui', 3);
    await settle();
    assert.deepEqual([...service.active.keys()], ['one']);
    assert.deepEqual(extraPresets, ['manual', 'one']);
    await cleanup();
    assert.equal(service.active.size, 0);
    assert.deepEqual(extraPresets, ['manual', 'one'], 'process shutdown disposal keeps extraPresets intact');
    assert.equal(routes[0].disposed, true);
  } finally {
    if (cleanup && service.active.size > 0) await cleanup();
    rmSync(temp, {recursive: true, force: true});
  }
});
