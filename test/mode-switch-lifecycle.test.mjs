import assert from 'node:assert/strict';
import test from 'node:test';

const {patchAgentPresets, restoreAgentPresets} = await import('../dist/modules/mode-switch.js');

test('mode-switch disables and restores both Host wrappers', async () => {
  let enabled = true;
  let originalCalls = 0;
  const service = {
    async select(_agent, id) { originalCalls += 1; return id; },
    async remoteExportList() {
      return {presets: [{id: 'standard'}, {id: 'chat'}, {id: 'ptc'}, {id: 'minimal'}, {id: 'cordis'}]};
    },
  };
  assert.equal(patchAgentPresets(service, null, () => enabled), true);
  assert.equal((await service.remoteExportList()).presets.length, 5, 'empty presentation hides nothing');

  restoreAgentPresets(service);
  assert.equal(patchAgentPresets(service, null, () => enabled, () => ({
    chat: {hidden: true},
  })), true);
  assert.equal((await service.remoteExportList()).presets.length, 4);

  enabled = false;
  assert.equal((await service.remoteExportList()).presets.length, 5);
  assert.equal(await service.select({}, 'standard'), 'standard');
  assert.equal(originalCalls, 1);

  restoreAgentPresets(service);
  assert.equal(service.__dshModeSwitchPatched, undefined);
  assert.equal(service.__dshModeSwitchRestore, undefined);
  assert.equal(service.__dshModeSwitchOriginalRemoteList, undefined);
});
