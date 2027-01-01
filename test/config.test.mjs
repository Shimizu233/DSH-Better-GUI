import assert from 'node:assert/strict';
import test from 'node:test';

const { Config, MODULE_IDS, readModuleEnabled, readSidebarVisibility, readNoAuthConfig, readModePresentation } = await import('../dist/config.js');

test('six modules are registered and disabled by default', () => {
  assert.equal(MODULE_IDS.length, 6);
  assert.equal(MODULE_IDS.includes('workspaceOpenDir'), false);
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
  assert.equal(readModuleEnabled(config, 'derivedPresets'), false);
});

test('legacy auto-review fields do not fail Config validation', () => {
  const result = Config['~standard'].validate({
    review: {
      modelEnabled: true,
      provider: 'deepseek',
      model: 'deepseek-chat',
      effortEnabled: true,
      reasoningEffort: 'high',
      promptEnabled: false,
    },
  });
  assert.equal(result.issues, undefined);
});

test('sidebar rows retain their legacy visibility defaults', () => {
  assert.deepEqual(readSidebarVisibility({}), {
    agentsAnywhere: true,
    remote: true,
    guizangDesign: true,
    forgeReview: true,
    toolkitDock: true,
  });
});

test('sidebar row switches are independently readable', () => {
  const config = { modules: { sidebarRowHider: { remote: false, toolkitDock: false } } };
  const visibility = readSidebarVisibility(config);
  assert.equal(visibility.remote, false);
  assert.equal(visibility.toolkitDock, false);
  assert.equal(visibility.agentsAnywhere, true);
});

test('no-auth keeps safe defaults and validates scope reads', () => {
  assert.deepEqual(readNoAuthConfig({}), {
    allowRemote: false,
    relaxSourceFence: true,
    relaxSourceFenceScope: 'navigation',
  });
  assert.equal(readNoAuthConfig({modules: {noAuth: {relaxSourceFenceScope: 'all'}}}).relaxSourceFenceScope, 'all');
});

test('mode presentation is empty by default and keeps tri-state hidden overrides', () => {
  assert.deepEqual(readModePresentation({}), {});
  assert.deepEqual(readModePresentation({modules: {modeSwitch: {
    presentation: {
      standard: {name: '  标准模式测试名  '},
      chat: {hidden: true},
      minimal: {hidden: false},
      ptc: {name: '   ', hidden: false},
      invalid$id: {name: 'ignored', hidden: true},
    },
  }}}), {
    standard: {name: '标准模式测试名'},
    chat: {hidden: true},
    minimal: {hidden: false},
    ptc: {hidden: false},
  });
});
