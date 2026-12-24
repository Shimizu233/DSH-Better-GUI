import assert from 'node:assert/strict';
import test from 'node:test';

const autoDefault = await import('../dist/modules/auto-default/index.js');
const {readAutoDefaultPreset} = await import('../dist/modules/auto-default/config.js');

test('auto-default reads a volatile default selection', () => {
  const config = {modules: {autoDefault: {defaultPreset: {get: () => 'workspace-write'}}}};
  assert.equal(readAutoDefaultPreset(config), 'workspace-write');
});

function createHarness(autoPresent, rootConfig = {}) {
  const calls = [];
  const disposers = [];
  const writes = [];
  const pp = {
    autoAdmit: autoPresent ? () => {} : undefined,
    get names() { return ['workspace-write', 'danger-full-access', ...(this.autoAdmit ? ['auto'] : [])]; },
    presets: {'danger-full-access': {}},
    defaultSettings: () => ({defaultPreset: 'workspace-write'}),
    catalog: () => ({defaultOptions: [{value: 'workspace-write'}, {value: 'danger-full-access'}], defaultPreset: 'workspace-write'}),
    current: () => 'workspace-write',
    set() {},
  };
  const settings = {
    configure: () => () => {},
    describe: () => [{ns: 'permission', value: {defaultPreset: 'workspace-write'}, revision: 1}],
    async mutate(ns, ops) {
      writes.push({ns, ops});
      if (ns === 'better-gui') {
        for (const op of ops) {
          if (op.op === 'set' && op.path.join('.') === 'modules.autoDefault.defaultPreset') {
            rootConfig.modules ??= {autoDefault: {}};
            rootConfig.modules.autoDefault ??= {};
            rootConfig.modules.autoDefault.defaultPreset = op.value;
          }
        }
      }
      return {ns, ops};
    },
  };
  const llm = {stream: options => options};
  const services = {permissionPresets: pp, settings, llm};
  const listeners = [];
  const logger = {info() {}, warn() {}};

  function contextFor(name) {
    return {
      ...services,
      logger,
      get: key => services[key],
      inject(names, callback) {
        calls.push(names[0]);
        return callback(contextFor(names[0]));
      },
      effect(callback) {
        const dispose = callback();
        if (typeof dispose === 'function') disposers.push(dispose);
      },
      on(event, listener) {
        listeners.push({event, listener});
        return () => {
          const index = listeners.findIndex(row => row.listener === listener);
          if (index !== -1) listeners.splice(index, 1);
        };
      },
    };
  }

  const ctx = contextFor('root');
  return {ctx, pp, settings, llm, calls, disposers, writes, rootConfig, listeners};
}

test('auto-default passes through while the official prerequisite is absent', () => {
  const {ctx, pp, calls} = createHarness(false);
  autoDefault.apply(ctx, {});
  assert.deepEqual(calls, ['permissionPresets', 'settings', 'llm']);
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
  assert.equal(pp.catalog().defaultPreset, 'workspace-write');
});

test('auto-default stays inert while its module switch is disabled', () => {
  const {ctx, calls} = createHarness(true);
  autoDefault.apply(ctx, {}, () => false);
  assert.deepEqual(calls, []);
});

test('auto-default wraps only with the prerequisite and immediately honors disable', () => {
  const {ctx, pp, llm, calls, disposers, listeners} = createHarness(true);
  let enabled = true;
  autoDefault.apply(ctx, {}, () => enabled);
  assert.ok(calls.includes('llm'));
  assert.ok(calls.includes('settings'));
  assert.equal(listeners.some(row => row.event === 'llm/stream'), true, 'review override installs on llm/stream');
  assert.equal(pp.defaultSettings().defaultPreset, 'auto');
  assert.equal(pp.catalog().defaultPreset, 'auto');

  const main = {purpose: 'main'};
  assert.strictEqual(llm.stream(main), main);
  enabled = false;
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
  assert.equal(pp.catalog().defaultPreset, 'workspace-write');

  for (const dispose of disposers.reverse()) dispose();
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
  assert.equal(listeners.some(row => row.event === 'llm/stream'), false, 'disposal removes the llm/stream listener');
});

test('auto-default honors an Auto integration that registers after permissionPresets', () => {
  const {ctx, pp} = createHarness(false);
  autoDefault.apply(ctx, {});
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
  assert.equal(pp.catalog().defaultOptions.some(option => option.value === 'auto'), false);

  pp.autoAdmit = () => {};
  assert.equal(pp.defaultSettings().defaultPreset, 'auto');
  assert.equal(pp.catalog().defaultPreset, 'auto');
  assert.equal(pp.catalog().defaultOptions.some(option => option.value === 'auto'), true);
});

test('auto-default registers a Chinese option and allows switching defaults in both directions', async () => {
  const initial = {modules: {autoDefault: {enabled: true, defaultPreset: 'auto'}}};
  const {ctx, pp, settings, writes, rootConfig} = createHarness(true, initial);
  autoDefault.apply(ctx, rootConfig);
  assert.equal(pp.catalog().defaultOptions.find(option => option.value === 'auto').name, '自动审查');
  assert.equal(pp.defaultSettings().defaultPreset, 'auto');

  await settings.mutate('permission', [{op: 'set', path: ['defaultPreset'], value: 'danger-full-access'}], 1);
  assert.equal(rootConfig.modules.autoDefault.defaultPreset, 'danger-full-access');
  assert.equal(pp.defaultSettings().defaultPreset, 'danger-full-access');
  assert.equal(pp.catalog().defaultPreset, 'danger-full-access');
  assert.equal(settings.describe().find(row => row.ns === 'permission').value.defaultPreset, 'danger-full-access');
  assert.equal(pp.catalog().defaultOptions.some(option => option.value === 'workspace-write'), true);

  await settings.mutate('permission', [{op: 'set', path: ['defaultPreset'], value: 'workspace-write'}], 1);
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
  assert.equal(pp.catalog().defaultPreset, 'workspace-write');

  await settings.mutate('permission', [{op: 'set', path: ['defaultPreset'], value: 'auto'}], 1);
  assert.equal(pp.defaultSettings().defaultPreset, 'auto');
  assert.equal(pp.catalog().defaultPreset, 'auto');
  assert.equal(settings.describe().find(row => row.ns === 'permission').value.defaultPreset, 'auto');
  assert.equal(writes.every(write => write.ns === 'better-gui'), true);
});
