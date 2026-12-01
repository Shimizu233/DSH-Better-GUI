import assert from 'node:assert/strict';
import test from 'node:test';
import {Context} from '@deepseek-ai/cordis';

const host = await import('../dist/index.js');
const modeSwitch = await import('../dist/modules/mode-switch.js');
const noAuth = await import('../dist/modules/no-auth.js');

test('unified Host waits for late services before registering tools and authentication', async () => {
  const ctx = new Context();
  const tools = [];
  const providers = [];
  const peer = {id: 'browser-peer'};
  const connection = {allowsRemoteAuthorities: false, browserPeer: peer};
  ctx.provide('connection', connection);
  ctx.provide('webServer', {});

  const fiber = ctx.plugin({
    name: 'dbg-readiness-test',
    inject: host.inject,
    apply(context) {
      modeSwitch.apply(context, () => true);
      noAuth.apply(context, {}, () => true);
    },
  });

  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(tools.length, 0, 'apply must wait instead of returning early');
  assert.equal(providers.length, 0, 'authentication must wait for its registry');

  ctx.provide('connection.authentication', {
    register(provider) {
      providers.push(provider);
      return () => {};
    },
  });
  ctx.provide('tools', {
    register(tool) {
      tools.push(tool);
      return () => {};
    },
  });
  await fiber;

  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, 'mode_switch');
  assert.equal(providers.length, 1);
  assert.strictEqual(providers[0].authenticate({headers: {}}), peer);
  fiber.dispose();
  ctx.fiber.dispose();
});
