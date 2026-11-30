import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const sidebar = require('../client/modules/sidebar-row-hider.cjs');

function mountContext() {
  const effects = [];
  const registrations = [];
  const slots = {
    inject(_name, callback) {
      return callback();
    },
    register(options, component) {
      const registration = { options, component, active: true };
      registrations.push(registration);
      return () => { registration.active = false; };
    },
  };
  const ctx = {
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') effects.push(dispose);
    },
    get(key) {
      return key === 'slots' ? slots : undefined;
    },
  };
  return { ctx, effects, registrations };
}

test('sidebar JavaScript builds all current hiding rules and disposes them', () => {
  const dom = new JSDOM('<button aria-label="远程控制"></button><section class="tk-dock"></section>');
  globalThis.document = dom.window.document;
  const { ctx, effects, registrations } = mountContext();

  sidebar.apply(ctx);
  const style = document.getElementById('dsh-sidebar-row-hider');
  assert.ok(style);
  assert.match(style.textContent, /button\[aria-label="远程控制"\]/);
  assert.match(style.textContent, /div:has\(> button\[aria-label="歸藏设计"\]\)/);
  assert.match(style.textContent, /section\.tk-dock/);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].options.id, 'sidebar-row-hider');
  assert.equal(registrations[0].active, true);

  for (const dispose of effects.reverse()) dispose();
  assert.equal(document.getElementById('dsh-sidebar-row-hider'), null);
  assert.equal(registrations[0].active, false);
  dom.window.close();
  delete globalThis.document;
});

test('sidebar JavaScript is inert without a DOM', () => {
  assert.doesNotThrow(() => sidebar.apply(mountContext().ctx));
});
