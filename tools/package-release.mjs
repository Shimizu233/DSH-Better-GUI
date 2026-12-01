import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const outputDir = path.join(root, 'release');
const platform = process.platform;
const arch = process.arch;
const assetBase = `${pkg.name}-${pkg.version}-${platform}-${arch}`;
const assetName = `${assetBase}.zip`;
const assetPath = path.join(outputDir, assetName);
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'better-gui-release-'));
const stageDir = path.join(tempDir, 'package');
const verifyDir = path.join(tempDir, 'verify');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
}

function quotePs(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function compress(source, destination) {
  if (platform === 'win32') {
    run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `Compress-Archive -Path ${quotePs(path.join(source, '*'))} -DestinationPath ${quotePs(destination)} -Force`,
    ]);
    return;
  }
  run('zip', ['-qr', path.relative(source, destination), '.'], { cwd: source });
}

function extract(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  if (platform === 'win32') {
    run('tar.exe', ['-xf', source, '-C', destination]);
    return;
  }
  run('unzip', ['-q', source, '-d', destination]);
}

function verifyPackage(directory) {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  if (manifest.name !== pkg.name || manifest.version !== pkg.version) {
    throw new Error('Release manifest mismatch');
  }
  for (const relative of [
    'dist/index.js', 'dist/index.d.ts', 'dist/client.js', 'cordis.patch.yml',
    'locale/zh.json', 'locale/en.json', 'icon.svg', 'LICENSE', 'README.md',
  ]) {
    if (!fs.existsSync(path.join(directory, relative))) {
      throw new Error(`Release is missing ${relative}`);
    }
  }
  const client = fs.readFileSync(path.join(directory, 'dist/client.js'), 'utf8');
  if (!client.includes('window.__ModuleLoader__.load') || !client.includes(`id: "${pkg.name}"`)) {
    throw new Error('Client loader contract does not match package name');
  }
  if (/require\(\s*['"]\.{1,2}\//.test(client)) {
    throw new Error('Client contains a relative require() call');
  }
  // DSH 提供宿主依赖，重复打包会造成实例分裂与 ESM 竞争。
  for (const hostPackage of ['cordis', 'schemastery', 'dsh-app-boot', 'dsh-web-app']) {
    if (fs.existsSync(path.join(directory, 'node_modules/@deepseek-ai', hostPackage))) {
      throw new Error(`${hostPackage} must be provided by DSH, not bundled`);
    }
  }
  for (const relative of ['src', 'test', 'tools', 'node_modules/typescript']) {
    if (fs.existsSync(path.join(directory, relative))) {
      throw new Error(`Unexpected source or development path in release: ${relative}`);
    }
  }
}

function verifyExtractedHost() {
  const scopedDir = path.join(verifyDir, 'node_modules', '@deepseek-ai');
  fs.mkdirSync(path.dirname(scopedDir), { recursive: true });
  fs.symlinkSync(
    path.join(root, 'node_modules', '@deepseek-ai'),
    scopedDir,
    platform === 'win32' ? 'junction' : 'dir',
  );
  const probe = [
    `const exported = await import(${JSON.stringify(pathToFileURL(path.join(verifyDir, 'dist/index.js')).href)});`,
    `if (exported.name !== ${JSON.stringify(pkg.name)} || typeof exported.apply !== 'function' || exported.Config === undefined) throw new Error('Host entry failed to load');`,
  ].join('');
  run(process.execPath, ['--input-type=module', '-e', probe], {
    env: { ...process.env, NODE_PATH: path.join(root, 'node_modules') },
  });
}

try {
  if (!fs.existsSync(path.join(root, 'dist/index.js')) || !fs.existsSync(path.join(root, 'dist/client.js'))) {
    throw new Error('dist is missing; run npm run build first');
  }
  fs.mkdirSync(stageDir, { recursive: true });
  for (const relative of [
    'dist', 'locale', 'cordis.patch.yml', 'icon.svg', 'LICENSE',
    'README.md', 'package.json', 'package-lock.json',
  ]) {
    fs.cpSync(path.join(root, relative), path.join(stageDir, relative), { recursive: true });
  }

  const hasProductionDependencies = Object.keys({
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
  }).length > 0;
  if (hasProductionDependencies) {
    const npmArgs = ['ci', '--omit=dev', '--omit=peer', '--ignore-scripts', '--no-audit', '--no-fund'];
    const npmCli = [
      process.env.npm_execpath,
      path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ].find(candidate => candidate && fs.existsSync(candidate));
    if (npmCli) {
      run(process.execPath, [npmCli, ...npmArgs], { cwd: stageDir });
    } else if (platform !== 'win32') {
      run('npm', npmArgs, { cwd: stageDir });
    } else {
      throw new Error('npm CLI was not found beside the current Node.js executable');
    }
  }
  if (fs.existsSync(path.join(stageDir, 'node_modules/typescript'))) {
    throw new Error('Development dependencies leaked into the release');
  }
  verifyPackage(stageDir);

  fs.mkdirSync(outputDir, { recursive: true });
  fs.rmSync(assetPath, { force: true });
  compress(stageDir, assetPath);
  extract(assetPath, verifyDir);
  verifyPackage(verifyDir);
  verifyExtractedHost();

  const sha256 = createHash('sha256').update(fs.readFileSync(assetPath)).digest('hex');
  const checksumPath = `${assetPath}.sha256`;
  fs.writeFileSync(checksumPath, `${sha256}  ${assetName}\n`, 'utf8');
  const metadata = {
    name: pkg.name,
    version: pkg.version,
    platform,
    arch,
    asset: assetName,
    bytes: fs.statSync(assetPath).size,
    sha256,
    includesProductionDependencies: true,
    verifiedAfterExtraction: true,
  };
  fs.writeFileSync(path.join(outputDir, `${assetBase}.json`), `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ asset: assetPath, checksum: checksumPath, ...metadata }, null, 2)}\n`);
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
