import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost, mountClient } from 'dsh-plugin-toolkit/testkit';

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

test('dbg mounts one unified settings section with seven modules', async () => {
  const form = createForm();
  const host = createHost();
  host.configForms = { get: () => form };
  const panel = await mountClient({
    file: 'dist/client.js',
    host,
    slot: 'settings.section',
  });

  assert.equal(host.slot('settings.section').definition.id, 'better-gui');
  assert.equal(panel.queryAll('[data-dbg-module]').length, 7);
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
