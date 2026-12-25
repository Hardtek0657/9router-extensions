import { execFileSync } from 'node:child_process';

const [base, reviewed] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
for (const id of [base, reviewed]) {
  if (!/^[a-f0-9]{40}$/.test(id)) throw Error('Expected two full commit IDs');
}
if (git('rev-parse', '--show-prefix')) throw Error('Run from the host repository root');
git('merge-base', '--is-ancestor', base, reviewed);
const paths = ['--', '.', ':(exclude)extensions'];
console.log('Reviewed:', git('diff', '--shortstat', base, reviewed, ...paths));
const changes = [
  git('diff', '--name-status', reviewed, ...paths),
  git('ls-files', '--others', '--exclude-standard', ...paths),
].filter(Boolean);
if (changes.length) {
  console.error('Review required:', ...changes);
  process.exitCode = 1;
}
