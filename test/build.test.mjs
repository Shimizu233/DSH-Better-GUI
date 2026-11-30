import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

test('host exports a loadable plugin', async () => {
  const host = await import(pathToFileURL(`${process.cwd()}/dist/index.js`).href);
  assert.equal(host.name, 'dsh-better-gui');
  assert.equal(typeof host.apply, 'function');
});

test('client preserves the loader id and factory wrapper', async () => {
  const source = await readFile('dist/client.js', 'utf8');
  assert.match(source, /window\.__ModuleLoader__\.load\(/);
  assert.match(source, /id: "dsh-better-gui"/);
  assert.match(source, /return module\.exports/);
});
