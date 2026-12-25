import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const [commit, ...flags] = process.argv.slice(2);
assert.match(commit ?? '', /^[a-f0-9]{40}$/);
assert.ok(flags.every(flag => flag === '--test' || flag === '--theme') && new Set(flags).size === flags.length, 'Usage: stage.mjs <commit> [--test] [--theme]');
const test = flags.includes('--test');
const theme = flags.includes('--theme');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', '--verify', `${commit}^{commit}`), commit);
const dir = mkdtempSync(join(tmpdir(), '9router-stage-'));
const patch = fileURLToPath(new URL('./update-guard.patch', import.meta.url));
const themePatch = fileURLToPath(new URL('./slate-console.patch', import.meta.url));
const themeCss = fileURLToPath(new URL('./slate-console.css', import.meta.url));
const cssPath = 'src/app/slate-console.css';
console.log('Staging:', dir);
git('worktree', 'add', '--detach', '--quiet', dir, commit);
try {
  const apply = (...flags) => git('-C', dir, 'apply', '--index', ...flags, patch);
  const applyTheme = (...flags) => git('-C', dir, 'apply', '--index', ...flags, themePatch);
  const read = path => readFileSync(join(dir, path), 'utf8');
  for (const path of ['package.json', 'cli/package.json']) {
    assert.ok(!Object.hasOwn(JSON.parse(read(path)), 'customBuild'), 'Already customized');
  }
  apply('--check');
  apply();
  for (const path of ['package.json', 'cli/package.json']) assert.equal(JSON.parse(read(path)).customBuild, true);
  assert.match(read('src/shared/components/Sidebar.js'), /if \(!UPDATER_CONFIG\.updatesEnabled\) return;/);
  assert.match(read('src/app/api/version/update/route.js'), /status: 409/);
  assert.match(read('src/app/api/version/route.js'), /hasUpdate: false, customBuild: true/);
  if (theme) {
    copyFileSync(themeCss, join(dir, cssPath), constants.COPYFILE_EXCL);
    git('-C', dir, 'add', '--', cssPath);
    applyTheme('--check');
    applyTheme();
    assert.ok(readFileSync(join(dir, cssPath)).equals(readFileSync(themeCss)));
    assert.equal(git('-C', dir, 'diff', '--cached', '--name-only', '--', cssPath), cssPath);
    assert.match(read('src/app/layout.js'), /import "material-symbols\/outlined\.css";\r?\nimport "\.\/slate-console\.css";\r?\n/);
    assert.doesNotMatch(read('src/app/layout.js'), /import "\.\/globals\.css";/);
    assert.match(read(cssPath), /^(?:\uFEFF|\s|\/\*[\s\S]*?\*\/)*@import\s+(['"])\.\/globals\.css\1;/);
  }
  if (test) {
    apply('--reverse', '--check');
    if (theme) applyTheme('--reverse', '--check');
    const before = git('-C', dir, 'write-tree');
    assert.throws(() => execFileSync('git', ['-C', dir, 'apply', '--index', '--check', patch], { stdio: 'ignore' }), { status: 1 });
    if (theme) assert.throws(() => execFileSync('git', ['-C', dir, 'apply', '--index', '--check', themePatch], { stdio: 'ignore' }), { status: 1 });
    assert.equal(git('-C', dir, 'write-tree'), before);
  }
  console.log('Update guard verified');
  if (theme) console.log('Slate-console theme verified');
} finally {
  if (test) git('worktree', 'remove', '--force', dir);
}
