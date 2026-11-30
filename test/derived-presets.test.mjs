import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, buildCustomDefinition, readStandardConfig } from '../src/modules/derived-presets.ts';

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

test('custom replace mode changes only the persona prefix', () => {
  const base = readStandardConfig();
  const derived = buildCustomDefinition({
    id: 'custom', name: 'Custom', prompt: 'CUSTOM_PREFIX', mode: 'replace',
  });
  assert.deepEqual(withoutPersona(derived.plugins), withoutPersona(base.plugins));
  const persona = derived.plugins.find(row => row.id === 'persona');
  assert.equal(persona.config.prefix, 'CUSTOM_PREFIX');
  assert.equal('suffix' in persona.config, false);
  assert.equal(derived.id, 'custom');
});

test('custom append mode preserves the standard prefix and writes only suffix', () => {
  const base = readStandardConfig();
  const derived = buildCustomDefinition({
    id: 'agent', name: 'Agent', prompt: 'CUSTOM_SUFFIX', mode: 'append',
  });
  const basePersona = base.plugins.find(row => row.id === 'persona');
  const persona = derived.plugins.find(row => row.id === 'persona');
  assert.equal(persona.config.prefix, basePersona.config.prefix);
  assert.equal(persona.config.suffix, 'CUSTOM_SUFFIX');
  assert.deepEqual(withoutPersona(derived.plugins), withoutPersona(base.plugins));
});

test('custom presets inherit current standard capabilities', () => {
  const derived = buildCustomDefinition({id: 'custom', name: 'Custom', prompt: 'P', mode: 'replace'});
  const subagent = findRow(derived.plugins, 'tool-subagent');
  assert.equal(subagent.config.modelSelection, true);
  assert.equal(subagent.config.modelDiscovery, true);
  assert.ok(derived.plugins.some(row => row.id === 'time-context'));
  assert.ok(derived.plugins.some(row => row.id === 'tool-schedule'));
});

test('apply owns registration cleanup for every custom preset', async () => {
  const registered = [];
  const unregistered = [];
  let cleanup;
  const ctx = {
    inject(_list, callback) { return callback(ctx); },
    agentPresets: {
      async register(definition) {
        registered.push(definition.id);
        return async () => { unregistered.push(definition.id); };
      },
    },
    effect(factory) { cleanup = factory(); },
    logger: {info() {}},
  };
  await apply(ctx, [
    {id: 'one', name: 'One', prompt: 'P1', mode: 'replace'},
    {id: 'two', name: 'Two', prompt: 'P2', mode: 'append'},
  ]);
  assert.deepEqual(registered, ['one', 'two']);
  await cleanup();
  assert.deepEqual(unregistered.sort(), ['one', 'two']);
});
