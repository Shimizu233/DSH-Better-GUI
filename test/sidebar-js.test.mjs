import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const sidebar = await import('../client/modules/sidebar-row-hider.ts');
const { apply: applyTargets, detectSidebarTargets, SIDEBAR_TARGETS_ROUTE } = await import('../dist/modules/sidebar-targets.js');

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

test('sidebar only hides checked and available built-in rows', () => {
  const dom = new JSDOM('');
  globalThis.document = dom.window.document;
  const { ctx, effects } = mountContext();
  sidebar.apply(
    ctx,
    {
      ...sidebar.DEFAULT_SIDEBAR_VISIBILITY,
      remote: false,
      toolkitDock: false,
    },
    {
      agentsAnywhere: false,
      remote: true,
      guizangDesign: false,
      forgeReview: true,
      toolkitDock: true,
    },
  );
  const css = document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '';
  assert.doesNotMatch(css, /dshRemoteSidebarEntry/);
  assert.doesNotMatch(css, /tk-dock/);
  assert.doesNotMatch(css, /aria-label="远程控制"/);
  assert.match(css, /aria-label="代码评审"/);
  for (const dispose of effects) dispose();
  dom.window.close();
  delete globalThis.document;
});

test('external sidebar rules are dynamic and disposable', () => {
  const dom = new JSDOM('');
  globalThis.document = dom.window.document;
  const { ctx, effects } = mountContext();
  const unregister = sidebar.registerSidebarRule({ key: 'custom', selector: '.custom-sidebar-row' });
  assert.equal(sidebar.getExternalSidebarRuleCount(), 1);
  sidebar.apply(ctx, sidebar.DEFAULT_SIDEBAR_VISIBILITY, sidebar.NO_SIDEBAR_TARGETS_AVAILABLE);
  assert.match(document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '', /\.custom-sidebar-row/);
  assert.throws(() => sidebar.registerSidebarRule({ key: 'custom', selector: '.duplicate' }), /Duplicate/);
  assert.throws(() => sidebar.registerSidebarRule({ key: 'bad-css', selector: '.row{display:none}' }), /block delimiters/);
  unregister();
  assert.equal(sidebar.getExternalSidebarRuleCount(), 0);
  assert.equal(document.getElementById('dsh-better-gui-sidebar'), null);
  unregister();
  for (const dispose of effects) dispose();
  dom.window.close();
  delete globalThis.document;
});

test('detectSidebarTargets reads profile bundles and lets disabled Loader entries override', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dbg-sidebar-targets-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      dsh: {
        profile: {
          bundles: [
            'ds-harness-remote',
            'dsh-guizang-design',
            '@deepseek-ai/dsh-experimental-forge-bundle',
            'dsh-plugin-toolkit',
          ],
        },
      },
    }), 'utf8');
    const loader = {
      *entries() {
        yield { options: { name: 'ds-harness-remote' }, disabled: false };
        yield { options: { name: '@deepseek-ai/dsh-experimental-client-ui-forge' }, disabled: true };
        yield { options: { name: 'dsh-plugin-toolkit' }, disabled: false };
      },
    };
    const ctx = {
      get(key) {
        if (key === 'profileContext') return { dir };
        if (key === 'loader') return loader;
        return undefined;
      },
    };
    assert.deepEqual(detectSidebarTargets(ctx), {
      agentsAnywhere: false,
      remote: true,
      guizangDesign: true,
      forgeReview: false,
      toolkitDock: true,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sidebar-targets route enforces loopback and GET/HEAD', async () => {
  const routes = [];
  const server = { register: route => { routes.push(route); return () => { route.disposed = true; }; } };
  let dispose;
  const ctx = {
    get(key) {
      if (key === 'webServer') return server;
      if (key === 'profileContext') return { startedBundles: ['ds-harness-remote'] };
      return undefined;
    },
    inject(_names, cb) { cb({ webServer: server, get: key => ctx.get(key), effect(fn) { dispose = fn(); } }); },
  };
  applyTargets(ctx);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, SIDEBAR_TARGETS_ROUTE);
  const call = async (method, remoteAddress) => {
    const res = { status: 0, body: '', writeHead(code) { this.status = code; }, end(body) { this.body = body; } };
    await routes[0].handler({ method, socket: { remoteAddress } }, res);
    return { status: res.status, json: JSON.parse(res.body) };
  };
  assert.equal((await call('GET', '192.0.2.1')).status, 403);
  assert.equal((await call('POST', '127.0.0.1')).status, 405);
  const ok = await call('GET', '127.0.0.1');
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.targets, {
    agentsAnywhere: false,
    remote: true,
    guizangDesign: false,
    forgeReview: false,
    toolkitDock: false,
  });
  dispose();
  assert.equal(routes[0].disposed, true);
});
