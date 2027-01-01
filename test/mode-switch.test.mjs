import assert from 'node:assert/strict';
import test from 'node:test';
import { patchAgentPresets } from '../dist/modules/mode-switch.js';

function makeLogger() {
  return { info() {}, warn() {} };
}

test('locked fallback uses recompose() on DSH <= 0.4.0', async () => {
  const appended = [];
  const recomposeCalls = [];
  const svc = {
    async select() {
      const err = new Error('This session has already started');
      err.code = 'agent-preset/locked';
      throw err;
    },
    async recompose(ctx, id) {
      recomposeCalls.push({ ctx, id });
      return { id };
    },
  };
  const agent = { id: 's1', ctx: { s: 1 }, session: { append: (type, data) => appended.push({ type, data }) } };
  patchAgentPresets(svc, makeLogger());
  const out = await svc.select(agent, 'neko');
  assert.equal(out, 'neko');
  assert.equal(recomposeCalls.length, 1);
  assert.deepEqual(appended, [{ type: 'agent-preset/selected', data: { agentPreset: 'neko' } }]);
});

test('locked fallback uses mount() + canonicalId() + tools/change on DSH 0.4.1+', async () => {
  const appended = [];
  const emitted = [];
  const mountCalls = [];
  const svc = {
    owner: { emit: event => emitted.push(event) },
    canonicalId: id => id === 'cordis' ? 'standard' : id,
    async select() {
      const err = new Error('This session has already started');
      err.code = 'agent-preset/locked';
      throw err;
    },
    async mount(ctx, id) {
      mountCalls.push({ ctx, id });
      return { id };
    },
  };
  const agent = { id: 's2', ctx: { s: 2 }, session: { append: (type, data) => appended.push({ type, data }) } };
  patchAgentPresets(svc, makeLogger());
  const out = await svc.select(agent, 'cordis');
  assert.equal(out, 'standard');
  assert.deepEqual(mountCalls, [{ ctx: agent.ctx, id: 'standard' }]);
  assert.deepEqual(emitted, ['tools/change']);
  assert.deepEqual(appended, [{ type: 'agent-preset/selected', data: { agentPreset: 'standard' } }]);
});

test('unguarded select passes straight through without fallback', async () => {
  const mountCalls = [];
  const svc = {
    async select(_agent, id) { return id; },
    async mount(ctx, id) { mountCalls.push({ ctx, id }); return { id }; },
  };
  patchAgentPresets(svc, makeLogger());
  assert.equal(await svc.select({ id: 's3' }, 'ptc'), 'ptc');
  assert.equal(mountCalls.length, 0);
});

test('roster filtering hides only marked official rows and patch is idempotent', async () => {
  const svc = {
    async select(_agent, id) { return id; },
    async remoteExportList() {
      return { presets: [{ id: 'standard' }, { id: 'chat' }, { id: 'ptc' }, { id: 'minimal' }] };
    },
  };
  assert.equal(patchAgentPresets(svc, makeLogger(), () => true, () => ({ chat: { hidden: true } })), true);
  assert.equal(patchAgentPresets(svc, makeLogger()), true);
  const roster = await svc.remoteExportList();
  assert.deepEqual(roster.presets.map(row => row.id), ['standard', 'ptc', 'minimal']);
});
