import assert from 'node:assert/strict';
import test from 'node:test';

const { MODULE_IDS, readModuleEnabled } = await import('../dist/config.js');

test('all modules are disabled by default', () => {
  for (const id of MODULE_IDS) assert.equal(readModuleEnabled({}, id), false);
});

test('module switches are independent', () => {
  const config = { modules: { nekoHero: { enabled: true } } };
  assert.equal(readModuleEnabled(config, 'nekoHero'), true);
  assert.equal(readModuleEnabled(config, 'noAuth'), false);
});

test('volatile module containers are readable', () => {
  const config = {
    modules: {
      get: () => ({
        sidebarRowHider: { get: () => ({ enabled: true }) },
      }),
    },
  };
  assert.equal(readModuleEnabled(config, 'sidebarRowHider'), true);
  assert.equal(readModuleEnabled(config, 'workspaceOpenDir'), false);
});
