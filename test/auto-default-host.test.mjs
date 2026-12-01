import assert from 'node:assert/strict';
import test from 'node:test';

const autoDefault = await import('../dist/modules/auto-default/index.js');

function createHarness(autoPresent) {
  const calls = [];
  const disposers = [];
  const pp = {
    autoAdmit: autoPresent ? () => {} : undefined,
    presets: {'danger-full-access': {}},
    defaultSettings: () => ({defaultPreset: 'workspace-write'}),
    catalog: () => ({defaultOptions: [], defaultPreset: 'workspace-write'}),
    current: () => 'workspace-write',
    set() {},
  };
  const settings = {
    configure: () => () => {},
    describe: () => [{ns: 'permission', value: {defaultPreset: 'workspace-write'}, revision: 1}],
    mutate: async (ns, ops) => ({ns, ops}),
  };
  const llm = {stream: options => options};
  const services = {permissionPresets: pp, settings, llm};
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
    };
  }

  const ctx = contextFor('root');
  return {ctx, pp, settings, llm, calls, disposers};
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
  const {ctx, pp, llm, calls, disposers} = createHarness(true);
  let enabled = true;
  autoDefault.apply(ctx, {}, () => enabled);
  assert.ok(calls.includes('llm'));
  assert.ok(calls.includes('settings'));
  assert.equal(pp.defaultSettings().defaultPreset, 'auto');
  assert.equal(pp.catalog().defaultPreset, 'auto');

  const main = {purpose: 'main'};
  assert.strictEqual(llm.stream(main), main);
  enabled = false;
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
  assert.equal(pp.catalog().defaultPreset, 'workspace-write');

  for (const dispose of disposers.reverse()) dispose();
  assert.equal(pp.defaultSettings().defaultPreset, 'workspace-write');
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
