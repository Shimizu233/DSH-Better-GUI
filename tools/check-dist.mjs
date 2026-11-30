import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

for (const path of ['dist/index.js', 'dist/index.d.ts', 'dist/client.js']) {
  if (!existsSync(path)) throw new Error(`Missing build artifact: ${path}`);
}

const host = await import(pathToFileURL(`${process.cwd()}/dist/index.js`).href);
if (host.name !== 'dsh-better-gui' || typeof host.apply !== 'function') {
  throw new Error('Host entry does not satisfy the DSH plugin contract');
}

const client = await readFile('dist/client.js', 'utf8');
if (!client.includes('window.__ModuleLoader__.load') || !client.includes('id: "dsh-better-gui"')) {
  throw new Error('Client entry does not preserve the DSH ModuleLoader contract');
}
if (/require\(\s*['"]\.{1,2}\//.test(client)) {
  throw new Error('Client contains a relative require() call');
}

process.stdout.write('dist contract checks passed\n');
