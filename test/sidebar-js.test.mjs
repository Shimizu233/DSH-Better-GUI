import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const sidebar = await import('../client/modules/sidebar-row-hider.ts');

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

test('sidebar TypeScript builds all current hiding rules and disposes them', () => {
  const dom = new JSDOM('<button aria-label="远程控制"></button><section class="tk-dock"></section>');
  globalThis.document = dom.window.document;
  const { ctx, effects, registrations } = mountContext();

  sidebar.apply(ctx);
  const style = document.getElementById('dsh-better-gui-sidebar');
  assert.ok(style);
  assert.match(style.textContent, /button\[aria-label="远程控制"\]/);
  assert.match(style.textContent, /div:has\(> button\[aria-label="歸藏设计"\]\)/);
  assert.match(style.textContent, /section\.tk-dock/);
  assert.equal(registrations.length, 0);

  for (const dispose of effects.reverse()) dispose();
  assert.equal(document.getElementById('dsh-better-gui-sidebar'), null);
  dom.window.close();
  delete globalThis.document;
});

test('sidebar TypeScript is inert without a DOM', () => {
  assert.doesNotThrow(() => sidebar.apply(mountContext().ctx));
});

test('sidebar only hides checked built-in rows', () => {
  const dom = new JSDOM('');
  globalThis.document = dom.window.document;
  const { ctx, effects } = mountContext();
  sidebar.apply(ctx, {
    ...sidebar.DEFAULT_SIDEBAR_VISIBILITY,
    remote: false,
    toolkitDock: false,
  });
  const css = document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '';
  assert.doesNotMatch(css, /dshRemoteSidebarEntry/);
  assert.doesNotMatch(css, /tk-dock/);
  assert.match(css, /aria-label="远程控制"/);
  for (const dispose of effects) dispose();
  dom.window.close();
  delete globalThis.document;
});

test('external sidebar rules are dynamic and disposable', () => {
  const dom = new JSDOM('');
  globalThis.document = dom.window.document;
  const { ctx, effects } = mountContext();
  const unregister = sidebar.registerSidebarRule({ key: 'custom', selector: '.custom-sidebar-row' });
  sidebar.apply(ctx);
  assert.match(document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '', /\.custom-sidebar-row/);
  assert.throws(() => sidebar.registerSidebarRule({ key: 'custom', selector: '.duplicate' }), /Duplicate/);
  assert.throws(() => sidebar.registerSidebarRule({ key: 'bad-css', selector: '.row{display:none}' }), /block delimiters/);
  unregister();
  assert.doesNotMatch(document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '', /\.custom-sidebar-row/);
  unregister();
  for (const dispose of effects) dispose();
  dom.window.close();
  delete globalThis.document;
});
