import assert from 'node:assert/strict';
import test from 'node:test';

const {patchAgentPresets, restoreAgentPresets} = await import('../dist/modules/mode-switch.js');

test('mode-switch disables and restores both Host wrappers', async () => {
  let enabled = true;
  let originalCalls = 0;
  const service = {
    async select(_agent, id) { originalCalls += 1; return id; },
    async remoteExportList() {
      return {presets: [{id: 'standard'}, {id: 'ptc'}, {id: 'minimal'}, {id: 'cordis'}]};
    },
  };
  assert.equal(patchAgentPresets(service, null, () => enabled), true);
  assert.equal((await service.remoteExportList()).presets.length, 2);

  enabled = false;
  assert.equal((await service.remoteExportList()).presets.length, 4);
  assert.equal(await service.select({}, 'standard'), 'standard');
  assert.equal(originalCalls, 1);

  restoreAgentPresets(service);
  assert.equal(service.__dshModeSwitchPatched, undefined);
  assert.equal(service.__dshModeSwitchRestore, undefined);
});
