import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

test('host exports a loadable plugin', async () => {
  const host = await import(pathToFileURL(`${process.cwd()}/dist/index.js`).href);
  assert.equal(host.name, 'dsh-better-gui');
  assert.equal(typeof host.apply, 'function');
  assert.deepEqual(host.inject, ['connection', 'connection.authentication', 'webServer', 'tools']);
});

test('client preserves the loader id and factory wrapper', async () => {
  const source = await readFile('dist/client.js', 'utf8');
  assert.match(source, /window\.__ModuleLoader__\.load\(/);
  assert.match(source, /id: "dsh-better-gui"/);
  assert.match(source, /return module\.exports/);
});

test('client exports the sidebar extension API', async () => {
  const source = await readFile('dist/client.js', 'utf8');
  let definition;
  const window = {
    __ModuleLoader__: {
      load(value) {
        definition = value;
      },
    },
  };
  vm.runInNewContext(source, {window});
  assert.equal(definition.id, 'dsh-better-gui');
  const exported = definition.factory(createRequire(import.meta.url));
  assert.equal(typeof exported.apply, 'function');
  assert.equal(typeof exported.registerSidebarRule, 'function');
});
