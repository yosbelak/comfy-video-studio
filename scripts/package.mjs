// Assembles release/ComfyUI-VideoStudio (a ComfyUI custom node serving dist/ at /video/) and zips it.
// `npm run package` builds dist/ first. `--install <custom_nodes dir>` also copies it there.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const pyVersion = readFileSync(path.join(root, 'package', 'pyproject.toml'), 'utf8').match(/^version = "(.+)"/m)?.[1];
const initVersion = readFileSync(path.join(root, 'package', '__init__.py'), 'utf8').match(/^VERSION = "(.+)"/m)?.[1];
if (pyVersion !== version || initVersion !== version) throw new Error(`Version mismatch: package.json ${version}, pyproject ${pyVersion}, __init__ ${initVersion}.`);
if (!existsSync(path.join(root, 'dist', 'index.html'))) throw new Error('dist/ is missing: run `npm run build` first.');

const releaseDir = path.join(root, 'release');
const name = 'ComfyUI-VideoStudio';
const out = path.join(releaseDir, name);
const zip = path.join(releaseDir, `${name}-v${version}.zip`);
rmSync(out, { recursive: true, force: true });
rmSync(zip, { force: true });
const noCache = (src) => !src.includes('__pycache__');
cpSync(path.join(root, 'package'), out, { recursive: true, filter: noCache });
cpSync(path.join(root, 'dist'), path.join(out, 'dist'), { recursive: true });

const zipName = path.basename(zip);
if (process.platform === 'win32') {
  execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', zipName, name], { cwd: releaseDir, stdio: 'inherit' });
} else {
  execFileSync('zip', ['-qr', zipName, name], { cwd: releaseDir, stdio: 'inherit' });
}
console.log(`Packaged ${path.relative(root, zip)}`);

const i = process.argv.indexOf('--install');
if (i > 0) {
  const target = path.join(process.argv[i + 1], name);
  // web files only change without a restart; Python changes need ComfyUI restarted
  rmSync(path.join(target, 'dist'), { recursive: true, force: true });
  cpSync(out, target, { recursive: true });
  console.log(`Installed to ${target}`);
}
