import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit';

const ALL_TARGETS = {
  agentsAnywhere: true,
  remote: true,
  guizangDesign: true,
  forgeReview: true,
  toolkitDock: true,
};
const PARTIAL_TARGETS = {
  agentsAnywhere: false,
  remote: true,
  guizangDesign: false,
  forgeReview: true,
  toolkitDock: true,
};
const NO_TARGETS = {
  agentsAnywhere: false,
  remote: false,
  guizangDesign: false,
  forgeReview: false,
  toolkitDock: false,
};

function createForm() {
  const listeners = new Set();
  const writes = [];
  let snapshot = {
    status: 'ready',
    writable: true,
    revision: 1,
    value: {
      modules: {
        sidebarRowHider: {
          enabled: true,
          agentsAnywhere: true,
          remote: true,
          guizangDesign: true,
          forgeReview: true,
          toolkitDock: true,
        },
        nekoHero: {enabled: true},
      },
    },
  };
  const form = {
    writes,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async mutate(ops) {
      writes.push(structuredClone(ops));
      const value = structuredClone(snapshot.value);
      for (const op of ops) {
        let target = value;
        for (const key of op.path.slice(0, -1)) target = target[key] ??= {};
        target[op.path.at(-1)] = op.value;
      }
      snapshot = {...snapshot, value, revision: snapshot.revision + 1};
      for (const listener of listeners) listener();
      return true;
    },
  };
  return form;
}

function hostWithTargets(targets, form) {
  const host = createHost({
    fetch: async url => {
      if (url === '/dsh-better-gui/sidebar-targets') {
        return { ok: true, status: 200, async json() { return { targets }; } };
      }
      return { ok: true, status: 200, async json() { return { presets: [], error: null }; } };
    },
  });
  host.configForms = { get: () => form };
  return host;
}

test('dbg mounts six modules when all sidebar targets are installed', async () => {
  const form = createForm();
  const host = hostWithTargets(ALL_TARGETS, form);
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'settings.section',
  });
  await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

  assert.equal(host.slot('settings.section').definition.id, 'better-gui');
  assert.equal(panel.queryAll('[data-dbg-module]').length, 6);
  assert.equal(panel.queryAll('[data-dbg-sidebar-row]').length, 5);
  assert.match(panel.text(), /Sidebar row visibility/);
  assert.doesNotMatch(panel.text(), /Not migrated/);
  assert.match(panel.text(), /角标文案/);
  assert.ok(document.getElementById('dsh-better-gui-sidebar'));

  await panel.click('[data-dbg-sidebar-row="remote"]');
  assert.deepEqual(form.writes[0][0], {
    op: 'set',
    path: ['modules', 'sidebarRowHider', 'remote'],
    value: false,
  });
  assert.doesNotMatch(document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '', /dshRemoteSidebarEntry/);

  await panel.click('[data-dbg-switch="sidebarRowHider"]');
  assert.deepEqual(form.writes[1][0], {
    op: 'set',
    path: ['modules', 'sidebarRowHider', 'enabled'],
    value: false,
  });
  assert.equal(document.getElementById('dsh-better-gui-sidebar'), null);

  await panel.click('[data-dbg-switch="nekoHero"]');
  assert.deepEqual(form.writes[2][0], {
    op: 'set',
    path: ['modules', 'nekoHero', 'enabled'],
    value: false,
  });
  assert.equal(document.querySelector('[data-plugin-skin="hero"]'), null);

  await panel.click('[data-dbg-switch="noAuth-allowRemote"]');
  assert.deepEqual(form.writes[3][0], {
    op: 'set',
    path: ['modules', 'noAuth', 'allowRemote'],
    value: true,
  });

  await panel.unmount();
});

test('sidebar module shows only installed plugin checkboxes and rules', async () => {
  const form = createForm();
  const host = hostWithTargets(PARTIAL_TARGETS, form);
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'settings.section',
  });
  await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

  assert.equal(panel.queryAll('[data-dbg-module]').length, 6);
  assert.equal(panel.queryAll('[data-dbg-sidebar-row]').length, 3);
  assert.equal(panel.query('[data-dbg-sidebar-row="agentsAnywhere"]'), null);
  assert.equal(panel.query('[data-dbg-sidebar-row="guizangDesign"]'), null);
  assert.ok(panel.query('[data-dbg-sidebar-row="remote"]'));
  assert.ok(panel.query('[data-dbg-sidebar-row="forgeReview"]'));
  assert.ok(panel.query('[data-dbg-sidebar-row="toolkitDock"]'));
  const css = document.getElementById('dsh-better-gui-sidebar')?.textContent ?? '';
  assert.doesNotMatch(css, /远程控制/);
  assert.doesNotMatch(css, /歸藏设计/);
  assert.match(css, /dshRemoteSidebarEntry/);
  assert.match(css, /tk-dock/);
  await panel.unmount();
});

test('sidebar module hides entirely when no target plugins are installed', async () => {
  const form = createForm();
  const host = hostWithTargets(NO_TARGETS, form);
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'settings.section',
  });
  await panel.react.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

  assert.equal(panel.queryAll('[data-dbg-module]').length, 5);
  assert.equal(panel.query('[data-dbg-module="sidebarRowHider"]'), null);
  assert.equal(document.getElementById('dsh-better-gui-sidebar'), null);
  await panel.unmount();
});
