import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const [commit, mode] = process.argv.slice(2);
assert.match(commit ?? '', /^[a-f0-9]{40}$/);
assert.ok(!mode || mode === '--test');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', '--verify', `${commit}^{commit}`), commit);
const dir = mkdtempSync(join(tmpdir(), '9router-stage-'));
const patch = fileURLToPath(new URL('./update-guard.patch', import.meta.url));
console.log('Staging:', dir);
git('worktree', 'add', '--detach', '--quiet', dir, commit);
try {
  const apply = (...flags) => git('-C', dir, 'apply', '--index', ...flags, patch);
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
  if (mode) {
    apply('--reverse', '--check');
    const before = git('-C', dir, 'write-tree');
    assert.throws(() => execFileSync('git', ['-C', dir, 'apply', '--index', '--check', patch], { stdio: 'ignore' }), { status: 1 });
    assert.equal(git('-C', dir, 'write-tree'), before);
  }
  console.log('Update guard verified');
} finally {
  if (mode) git('worktree', 'remove', '--force', dir);
}
