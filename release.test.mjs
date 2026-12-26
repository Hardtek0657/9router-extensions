#!/usr/bin/env node
// Run: node extensions/release.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RELEASE_CLI = fileURLToPath(new URL('./release.mjs', import.meta.url));
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), '9router-release-test-'));
let sequence = 0;

after(() => fs.rmSync(TEMP_ROOT, { recursive: true, force: true }));

const fresh = (label) => path.join(TEMP_ROOT, `${++sequence}-${label}`);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const selectionOf = (store) => {
  const file = path.join(store, 'selection.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};
const pointerOf = (store, name) => selectionOf(store)?.[name] ?? null;
const realPath = (value) => fs.realpathSync.native(value);
const failure = (result) => [
  `status: ${result.status}`,
  `stdout: ${JSON.stringify(result.stdout)}`,
  `stderr: ${JSON.stringify(result.stderr)}`,
].join('\n');

// A fake standalone: top-level require order is recorded, then the process exits.
// It never opens a socket or starts a server.
function makeArtifact(id, version, extraFiles = {}) {
  const dir = fresh(`artifact-${id}`);
  const marker = fresh(`boot-${id}.json`);
  const files = {
    'package.json': `${JSON.stringify({ name: 'fake-standalone', version, private: true }, null, 2)}\n`,
    'custom-server.js': "globalThis.__releaseTestBoot = ['custom-server'];\n",
    'server.js': [
      "const fs = require('node:fs');",
      "globalThis.__releaseTestBoot.push('server');",
      `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ cwd: process.cwd(), boot: globalThis.__releaseTestBoot, env: process.env }));`,
      'process.exit(0);',
      '',
    ].join('\n'),
    ...extraFiles,
  };
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return { id, version, dir, marker };
}

function walkFiles(root, dir = root, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(root, absolute, found);
    else if (entry.isFile()) found.push(path.relative(root, absolute).split(path.sep).join('/'));
  }
  return found.sort();
}

function stampManifest(artifact, edit) {
  const manifest = {
    schemaVersion: 1,
    id: artifact.id,
    version: artifact.version,
    files: walkFiles(artifact.dir)
      .filter((relative) => relative !== 'release-manifest.json')
      .map((relative) => ({
        path: relative,
        sha256: sha256(fs.readFileSync(path.join(artifact.dir, relative))),
      })),
  };
  edit?.(manifest);
  fs.writeFileSync(path.join(artifact.dir, 'release-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function run(args, { cwd = TEMP_ROOT, env = {} } = {}) {
  const result = spawnSync(process.execPath, [RELEASE_CLI, ...args], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return result;
}

function expectOk(result, expectedLines = []) {
  assert.equal(result.status, 0, failure(result));
  assert.equal(result.stderr, '', failure(result));
  assert.deepEqual(result.stdout.split(/\r?\n/).filter(Boolean), expectedLines, failure(result));
}

function expectRefused(result, pattern) {
  assert.equal(result.status, 1, failure(result));
  assert.equal(result.stdout, '', failure(result));
  assert.match(result.stderr, /^release: /, failure(result));
  assert.match(result.stderr, pattern, failure(result));
  assert.doesNotMatch(result.stderr, /^\s+at\s/m, `unexpected stack trace:\n${result.stderr}`);
}

function expectStatus(store, current, previous) {
  expectOk(run(['status', '--store', store]), [
    `current: ${current ?? 'none'}`,
    `previous: ${previous ?? 'none'}`,
  ]);
}

function deployValid(artifact, store) {
  expectOk(run(['deploy', artifact.dir, '--store', store]), [
    `deployed: ${artifact.id}`,
    `stored: ${path.join(store, 'releases', artifact.id)}`,
  ]);
}

test('deploy stores a complete fake standalone without activating it or overwriting releases', () => {
  const store = fresh('store-deploy');
  const artifact = makeArtifact('alpha-1.0.0', '1.0.0', {
    '.next/BUILD_ID': 'fake-build\n',
    'node_modules/fake-standalone/index.js': "module.exports = 'fake';\n",
  });
  stampManifest(artifact);

  expectStatus(store, null, null);
  assert.equal(fs.existsSync(store), false, 'status must be read-only');

  deployValid(artifact, store);
  const stored = path.join(store, 'releases', artifact.id);
  for (const relative of walkFiles(artifact.dir)) {
    assert.deepEqual(
      fs.readFileSync(path.join(stored, relative)),
      fs.readFileSync(path.join(artifact.dir, relative)),
      `stored bytes differ: ${relative}`,
    );
  }
  assert.equal(selectionOf(store), null, 'deploy must not write a selection');
  expectStatus(store, null, null);

  expectRefused(run(['launch', '--store', store]), /no active release/);
  assert.equal(fs.existsSync(artifact.marker), false, 'an inactive release must not launch');

  expectRefused(run(['deploy', artifact.dir, '--store', store]), /release already exists: alpha-1\.0\.0/);
  assert.deepEqual(fs.readdirSync(path.join(store, 'releases')), [artifact.id]);
  assert.equal(fs.existsSync(path.join(store, '.lock')), false);
  assert.deepEqual(fs.readdirSync(store).filter((name) => name.startsWith('.staging-')), []);
  expectStatus(store, null, null);
});

test('activate is exclusive, launch follows the active pointer, and rollback swaps both directions', () => {
  const store = fresh('store-history');
  const beta = makeArtifact('beta-2.0.0', '2.0.0', { 'nested/data.txt': 'beta\n' });
  const gamma = makeArtifact('gamma-3.0.0', '3.0.0');
  stampManifest(beta);
  stampManifest(gamma);
  deployValid(beta, store);
  deployValid(gamma, store);
  expectStatus(store, null, null);

  expectOk(run(['activate', beta.id, '--store', store]), [
    `activated: ${beta.id}`,
    `current: ${beta.id}`,
    'previous: none',
  ]);
  assert.deepEqual(pointerOf(store, 'current'), { id: beta.id, version: beta.version });
  assert.equal(pointerOf(store, 'previous'), null);

  expectRefused(run(['activate', '../gamma-3.0.0', '--store', store]), /invalid release id/);
  assert.deepEqual(pointerOf(store, 'current'), { id: beta.id, version: beta.version });
  assert.equal(pointerOf(store, 'previous'), null);

  expectRefused(run(['rollback', '--store', store]), /no previous release to roll back to/);
  assert.deepEqual(pointerOf(store, 'current'), { id: beta.id, version: beta.version });
  assert.equal(pointerOf(store, 'previous'), null);

  expectOk(run(['activate', gamma.id, '--store', store]), [
    `activated: ${gamma.id}`,
    `current: ${gamma.id}`,
    `previous: ${beta.id}`,
  ]);
  assert.deepEqual(selectionOf(store), {
    current: { id: gamma.id, version: gamma.version },
    previous: { id: beta.id, version: beta.version },
  });
  for (const legacy of ['current.json', 'previous.json', '.switch.json']) {
    assert.equal(fs.existsSync(path.join(store, legacy)), false, `unexpected store entry: ${legacy}`);
  }
  assert.deepEqual(pointerOf(store, 'current'), { id: gamma.id, version: gamma.version });
  assert.deepEqual(pointerOf(store, 'previous'), { id: beta.id, version: beta.version });

  expectOk(run(['activate', gamma.id, '--store', store]), [
    `activated: ${gamma.id}`,
    `current: ${gamma.id}`,
    `previous: ${beta.id}`,
  ]);
  assert.deepEqual(pointerOf(store, 'previous'), { id: beta.id, version: beta.version });

  expectOk(run(['launch', '--store', store]));
  assert.equal(fs.existsSync(beta.marker), false, 'the superseded release must not launch');
  const gammaBoot = JSON.parse(fs.readFileSync(gamma.marker, 'utf8'));
  assert.deepEqual(gammaBoot.boot, ['custom-server', 'server']);
  assert.equal(realPath(gammaBoot.cwd), realPath(path.join(store, 'releases', gamma.id)));

  fs.rmSync(gamma.marker);
  expectOk(run(['rollback', '--store', store]), [
    `rolled back: ${gamma.id} -> ${beta.id}`,
    `current: ${beta.id}`,
    `previous: ${gamma.id}`,
  ]);
  assert.deepEqual(pointerOf(store, 'current'), { id: beta.id, version: beta.version });
  assert.deepEqual(pointerOf(store, 'previous'), { id: gamma.id, version: gamma.version });

  expectOk(run(['launch', '--store', store]));
  assert.equal(fs.existsSync(beta.marker), true, 'rollback must make the previous release active');
  assert.equal(fs.existsSync(gamma.marker), false, 'rolled-back release must not launch');
  const betaBoot = JSON.parse(fs.readFileSync(beta.marker, 'utf8'));
  assert.deepEqual(betaBoot.boot, ['custom-server', 'server']);
  assert.equal(realPath(betaBoot.cwd), realPath(path.join(store, 'releases', beta.id)));

  expectOk(run(['rollback', '--store', store]), [
    `rolled back: ${beta.id} -> ${gamma.id}`,
    `current: ${gamma.id}`,
    `previous: ${beta.id}`,
  ]);
  assert.deepEqual(selectionOf(store), {
    current: { id: gamma.id, version: gamma.version },
    previous: { id: beta.id, version: beta.version },
  });
  assert.deepEqual(fs.readdirSync(store).filter((name) => name.startsWith('.')), []);
  assert.deepEqual(pointerOf(store, 'current'), { id: gamma.id, version: gamma.version });
  assert.deepEqual(pointerOf(store, 'previous'), { id: beta.id, version: beta.version });
});

test('launch uses isolated directories and defaults and never inherits host configuration', () => {
  const store = fresh('store-env');
  const artifact = makeArtifact('env-1.0.0', '1.0.0');
  stampManifest(artifact);
  deployValid(artifact, store);
  expectOk(run(['activate', artifact.id, '--store', store]), [
    `activated: ${artifact.id}`,
    `current: ${artifact.id}`,
    'previous: none',
  ]);

  const caller = fresh('caller');
  fs.mkdirSync(caller);
  expectOk(run(['launch', '--store', store], {
    cwd: caller,
    env: {
      RELEASE_TEST_SECRET: 'must-not-leak',
      JWT_SECRET: 'must-not-leak',
      DATA_DIR: path.join(TEMP_ROOT, 'host-data'),
      HOSTNAME: '203.0.113.9',
      PORT: '9999',
      HOME: path.join(TEMP_ROOT, 'host-home'),
    },
  }));
  const { cwd, boot, env } = JSON.parse(fs.readFileSync(artifact.marker, 'utf8'));
  assert.equal(realPath(cwd), realPath(path.join(store, 'releases', artifact.id)));
  assert.deepEqual(boot, ['custom-server', 'server']);
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.NEXT_TELEMETRY_DISABLED, '1');
  assert.equal(env.HOSTNAME, '127.0.0.1');
  assert.equal(env.PORT, '20128');
  assert.equal(env.DATA_DIR, path.join(store, 'data'));

  const home = path.join(store, 'home');
  const temp = path.join(store, 'tmp');
  assert.equal(env.HOME, home);
  assert.equal(env.USERPROFILE, home);
  assert.equal(env.APPDATA, path.join(home, 'AppData', 'Roaming'));
  assert.equal(env.LOCALAPPDATA, path.join(home, 'AppData', 'Local'));
  assert.equal(env.TEMP, temp);
  assert.equal(env.TMP, temp);
  assert.equal(env.TMPDIR, temp);
  assert.equal(env.XDG_CONFIG_HOME, path.join(home, '.config'));
  assert.equal(env.XDG_DATA_HOME, path.join(home, '.local', 'share'));
  assert.equal(env.XDG_CACHE_HOME, path.join(home, '.cache'));
  assert.equal(env.XDG_STATE_HOME, path.join(home, '.local', 'state'));
  assert.equal(Object.hasOwn(env, 'RELEASE_TEST_SECRET'), false);
  assert.equal(Object.hasOwn(env, 'JWT_SECRET'), false);
  for (const dir of [path.join(store, 'data'), home, temp]) {
    assert.equal(fs.statSync(dir).isDirectory(), true, `missing isolated directory: ${dir}`);
  }
});

test('launch resolves env files and relative data against the caller, with CLI overrides winning', () => {
  const store = fresh('store-envfile');
  const artifact = makeArtifact('envfile-1.0.0', '1.0.0');
  stampManifest(artifact);
  deployValid(artifact, store);
  expectOk(run(['activate', artifact.id, '--store', store]), [
    `activated: ${artifact.id}`,
    `current: ${artifact.id}`,
    'previous: none',
  ]);

  const caller = fresh('caller');
  fs.mkdirSync(caller);
  fs.writeFileSync(path.join(caller, 'preview.env'), [
    'DATA_DIR=relative-data',
    'HOSTNAME=127.0.0.2',
    'PORT=20202',
    'RELEASE_TEST_SECRET=from-env-file',
    '',
  ].join('\n'));
  const readBoot = () => JSON.parse(fs.readFileSync(artifact.marker, 'utf8'));

  expectOk(run(['launch', '--store', store, '--env', 'preview.env'], { cwd: caller }));
  let env = readBoot().env;
  assert.equal(env.DATA_DIR, path.join(caller, 'relative-data'));
  assert.equal(fs.statSync(path.join(caller, 'relative-data')).isDirectory(), true);
  assert.equal(fs.existsSync(path.join(store, 'releases', artifact.id, 'relative-data')), false);
  assert.equal(env.HOSTNAME, '127.0.0.2');
  assert.equal(env.PORT, '20202');
  assert.equal(env.RELEASE_TEST_SECRET, 'from-env-file');
  assert.equal(env.HOME, path.join(store, 'home'));

  expectOk(run([
    'launch', '--store', store, '--env-file', 'preview.env',
    '--host', '0.0.0.0', '--port', '28123', '--data-dir', 'cli-data',
  ], { cwd: caller }));
  env = readBoot().env;
  assert.equal(env.DATA_DIR, path.join(caller, 'cli-data'));
  assert.equal(fs.statSync(path.join(caller, 'cli-data')).isDirectory(), true);
  assert.equal(env.HOSTNAME, '0.0.0.0');
  assert.equal(env.PORT, '28123');
  assert.equal(env.RELEASE_TEST_SECRET, 'from-env-file');

  fs.rmSync(artifact.marker);
  fs.writeFileSync(path.join(caller, 'bad.env'), 'HOME=outside\n');
  expectRefused(run(['launch', '--store', store, '--env', 'bad.env'], { cwd: caller }), /may not override isolated variable: HOME/);
  assert.equal(fs.existsSync(artifact.marker), false, 'refused launch must not start the child');
});

test('deploy refuses tampered, incomplete, extra, and malformed artifacts without touching the store', () => {
  const cases = [
    {
      id: 'tampered-1.0.0',
      damage: (artifact) => fs.appendFileSync(path.join(artifact.dir, 'custom-server.js'), '// tampered\n'),
      error: /integrity check failed: custom-server\.js/,
    },
    {
      id: 'missing-1.0.0',
      damage: (artifact) => fs.rmSync(path.join(artifact.dir, 'server.js')),
      error: /is missing file: server\.js/,
    },
    {
      id: 'unlisted-1.0.0',
      damage: (artifact) => fs.writeFileSync(path.join(artifact.dir, 'extra.txt'), 'not in manifest\n'),
      error: /contains unlisted file: extra\.txt/,
    },
    {
      id: 'bad-package-1.0.0',
      damage: (artifact) => fs.writeFileSync(path.join(artifact.dir, 'package.json'), '[]\n'),
      error: /invalid package\.json/,
    },
  ];
  for (const entry of cases) {
    const artifact = makeArtifact(entry.id, '1.0.0');
    if (entry.id.startsWith('bad-package-')) {
      entry.damage(artifact);
      stampManifest(artifact);
    } else {
      stampManifest(artifact);
      entry.damage(artifact);
    }
    const store = fresh(`store-refuse-${entry.id}`);
    expectRefused(run(['deploy', artifact.dir, '--store', store]), entry.error);
    assert.equal(fs.existsSync(store), false, `${entry.id}: refusal must not create the store`);
  }

  const valid = makeArtifact('nested-store-1.0.0', '1.0.0');
  stampManifest(valid);
  const nestedStore = path.join(valid.dir, 'store');
  expectRefused(run(['deploy', valid.dir, '--store', nestedStore]), /store must be outside the artifact directory/);
  assert.equal(fs.existsSync(nestedStore), false, 'refusal must not write a store inside the artifact');
});

test('deploy refuses traversal, absolute, and backslash manifest paths and unsafe ids', () => {
  const outside = path.join(TEMP_ROOT, 'outside-secret.txt');
  fs.writeFileSync(outside, 'do not copy or modify\n');
  const outsideHash = sha256(fs.readFileSync(outside));
  const invalidPaths = [
    '../outside-secret.txt',
    'nested/../../outside-secret.txt',
    '/outside-secret.txt',
    'C:/outside-secret.txt',
    'nested\\outside-secret.txt',
  ];

  for (const [index, evilPath] of invalidPaths.entries()) {
    const artifact = makeArtifact(`traversal-${index}`, '1.0.0');
    stampManifest(artifact, (manifest) => manifest.files.push({ path: evilPath, sha256: outsideHash }));
    const store = fresh(`store-traversal-${index}`);
    expectRefused(run(['deploy', artifact.dir, '--store', store]), /manifest has an invalid file path/);
    assert.equal(fs.existsSync(store), false, `${evilPath}: refusal must not create the store`);
  }
  assert.equal(fs.readFileSync(outside, 'utf8'), 'do not copy or modify\n');

  const escapedId = makeArtifact('placeholder', '1.0.0');
  escapedId.id = '../escaped';
  stampManifest(escapedId);
  const store = fresh('store-escaped-id');
  expectRefused(run(['deploy', escapedId.dir, '--store', store]), /manifest has an invalid id/);
  assert.equal(fs.existsSync(store), false);
  assert.equal(fs.existsSync(path.join(TEMP_ROOT, 'escaped')), false);
});

test('rollback and activation refuse a damaged stored release and leave pointers unchanged', () => {
  const store = fresh('store-rollback-guard');
  const stable = makeArtifact('stable-1.0.0', '1.0.0');
  const candidate = makeArtifact('candidate-1.1.0', '1.1.0');
  stampManifest(stable);
  stampManifest(candidate);
  deployValid(stable, store);
  deployValid(candidate, store);

  expectOk(run(['activate', stable.id, '--store', store]), [
    `activated: ${stable.id}`,
    `current: ${stable.id}`,
    'previous: none',
  ]);
  expectRefused(run(['rollback', '--store', store]), /no previous release to roll back to/);
  expectStatus(store, stable.id, null);
  assert.equal(pointerOf(store, 'previous'), null);

  expectOk(run(['activate', candidate.id, '--store', store]), [
    `activated: ${candidate.id}`,
    `current: ${candidate.id}`,
    `previous: ${stable.id}`,
  ]);
  fs.appendFileSync(path.join(store, 'releases', stable.id, 'custom-server.js'), '\n// damaged after deploy\n');

  expectRefused(run(['rollback', '--store', store]), /integrity check failed: custom-server\.js/);
  expectStatus(store, candidate.id, stable.id);
  assert.deepEqual(pointerOf(store, 'current'), { id: candidate.id, version: candidate.version });
  assert.deepEqual(pointerOf(store, 'previous'), { id: stable.id, version: stable.version });

  expectRefused(run(['activate', stable.id, '--store', store]), /integrity check failed: custom-server\.js/);
  expectStatus(store, candidate.id, stable.id);
  assert.equal(fs.existsSync(path.join(store, '.lock')), false);
});
