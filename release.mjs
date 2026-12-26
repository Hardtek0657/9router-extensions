#!/usr/bin/env node
// Isolated release store: validate packages, switch selection atomically, launch the active release.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, parseEnv } from 'node:util';

const CWD = process.cwd();
const MANIFEST = 'release-manifest.json';
const SELECTION = 'selection.json';
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const REQUIRED = ['custom-server.js', 'server.js', 'package.json'];
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = '20128';
const BOOTSTRAP =
  "const p=require('node:path');" +
  "require(p.join(process.cwd(),'custom-server.js'));" +
  "require(p.join(process.cwd(),'server.js'));";
const USAGE = [
  'Usage:',
  '  node extensions/release.mjs deploy <artifactDir> --store <dir>',
  '  node extensions/release.mjs activate <id> --store <dir>',
  '  node extensions/release.mjs rollback --store <dir>',
  '  node extensions/release.mjs status --store <dir>',
  '  node extensions/release.mjs launch --store <dir> [--env <file>] [--host <addr>] [--port <n>] [--data-dir <dir>]',
].join('\n');

// Only OS runtime variables cross into the preview; application secrets/configuration come from --env.
const RUNTIME_ENV = [
  'PATH', 'SystemRoot', 'windir', 'ComSpec', 'PATHEXT', 'OS', 'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432',
  'CommonProgramFiles', 'CommonProgramFiles(x86)', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
];
const ISOLATED_ENV = new Set([
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'TEMP', 'TMP', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME',
]);

class ReleaseError extends Error {}
class UsageError extends Error {}
const fail = (message) => { throw new ReleaseError(message); };

const lstatOrNull = (file) => {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
};

function ensureDir(dir, label) {
  let stat = lstatOrNull(dir);
  if (!stat) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (error) {
      fail(`cannot create ${label}: ${dir}: ${error.message}`);
    }
    stat = lstatOrNull(dir);
  }
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) fail(`${label} is not a directory: ${dir}`);
}

function requireExistingStore(store) {
  const stat = lstatOrNull(store);
  if (!stat) fail(`store not found: ${store}`);
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail(`store is not a directory: ${store}`);
}

function parseOptions(args, options) {
  let parsed;
  try {
    parsed = parseArgs({ args, options, strict: true, allowPositionals: true, tokens: true });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const seen = new Set();
  for (const token of parsed.tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new UsageError(`duplicate option: --${token.name}`);
    seen.add(token.name);
  }
  return parsed;
}

function storeFrom(values) {
  if (!Object.hasOwn(values, 'store') || !values.store || !values.store.trim()) {
    throw new UsageError('--store <dir> is required');
  }
  return path.resolve(CWD, values.store);
}

function writeAtomic(file, text) {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, file);
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
}

function lockStore(store) {
  try {
    fs.mkdirSync(path.join(store, '.lock'));
  } catch (error) {
    if (error.code === 'EEXIST') fail('store is locked by another release operation');
    fail(`cannot lock store: ${error.message}`);
  }
  return () => {
    try { fs.rmdirSync(path.join(store, '.lock')); } catch {}
  };
}

const serialize = (value) => `${JSON.stringify(value, null, 2)}\n`;

function normalizePointer(value, label) {
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) fail(`invalid ${label}`);
  if (typeof value.id !== 'string' || !ID_RE.test(value.id)) fail(`invalid release id in ${label}`);
  const version = value.version ?? null;
  if (version !== null && (typeof version !== 'string' || !version || version.length > 256)) {
    fail(`invalid version in ${label}`);
  }
  return { id: value.id, version };
}

function readSelection(store) {
  if (!lstatOrNull(store)) return { current: null, previous: null };
  requireExistingStore(store);
  const file = path.join(store, SELECTION);
  const stat = lstatOrNull(file);
  if (!stat) return { current: null, previous: null };
  if (stat.isSymbolicLink() || !stat.isFile()) fail(`invalid ${SELECTION}`);
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    fail(`invalid ${SELECTION}`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`invalid ${SELECTION}`);
  return {
    current: normalizePointer(value.current ?? null, SELECTION),
    previous: normalizePointer(value.previous ?? null, SELECTION),
  };
}

function writeSelection(store, state) {
  try {
    writeAtomic(path.join(store, SELECTION), serialize({ current: state.current, previous: state.previous }));
  } catch (error) {
    fail(`cannot update ${SELECTION}: ${error.message}`);
  }
}

function sha256File(file) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!read) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function validManifestPath(relative) {
  if (typeof relative !== 'string' || !relative || relative.length > 1024) return false;
  if (relative.includes('\\') || relative.includes('\0')) return false;
  if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) return false;
  return relative.split('/').every((part) => part && part !== '.' && part !== '..');
}

function validateRelease(root, { expectedId = null, label = 'release' } = {}) {
  const rootStat = lstatOrNull(root);
  if (!rootStat) fail(`${label} not found: ${root}`);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) fail(`${label} is not a directory: ${root}`);
  const manifestPath = path.join(root, MANIFEST);
  const manifestStat = lstatOrNull(manifestPath);
  if (!manifestStat || manifestStat.isSymbolicLink() || !manifestStat.isFile()) {
    fail(`${label} is missing ${MANIFEST}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    fail(`${label} has an invalid ${MANIFEST}`);
  }
  const check = (condition, message) => { if (condition) fail(`${label} ${message}`); };
  check(typeof manifest !== 'object' || manifest === null || Array.isArray(manifest), `has an invalid ${MANIFEST}`);
  check(manifest.schemaVersion !== 1, 'manifest schemaVersion must be 1');
  check(typeof manifest.id !== 'string' || !ID_RE.test(manifest.id), 'manifest has an invalid id');
  check(expectedId !== null && manifest.id !== expectedId, `manifest id does not match ${expectedId}`);
  if (manifest.version !== undefined && manifest.version !== null) {
    check(typeof manifest.version !== 'string' || !manifest.version || manifest.version.length > 256,
      'manifest has an invalid version');
  }
  check(!Array.isArray(manifest.files) || manifest.files.length === 0, 'manifest files must be a non-empty array');
  const listed = new Map();
  for (const entry of manifest.files) {
    check(typeof entry !== 'object' || entry === null || Array.isArray(entry), 'manifest has an invalid file entry');
    check(!validManifestPath(entry.path), 'manifest has an invalid file path');
    check(entry.path === MANIFEST, 'manifest must not list itself');
    check(typeof entry.sha256 !== 'string' || !SHA_RE.test(entry.sha256),
      `manifest has an invalid sha256 for ${entry.path}`);
    check(listed.has(entry.path), `manifest lists a duplicate path: ${entry.path}`);
    listed.set(entry.path, entry.sha256);
  }
  for (const required of REQUIRED) check(!listed.has(required), `manifest is missing required file: ${required}`);
  const actual = new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      fail(`cannot read ${label} directory: ${error.message}`);
    }
    for (const entry of entries) {
      const absolute = path.join(dir, entry.name);
      const stat = fs.lstatSync(absolute);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (stat.isSymbolicLink()) fail(`${label} contains symlink: ${relative}`);
      if (stat.isDirectory()) walk(absolute);
      else if (stat.isFile()) {
        if (relative !== MANIFEST) actual.set(relative, absolute);
      } else fail(`${label} contains unsupported entry: ${relative}`);
    }
  };
  walk(root);
  for (const relative of actual.keys()) check(!listed.has(relative), `contains unlisted file: ${relative}`);
  for (const relative of listed.keys()) check(!actual.has(relative), `is missing file: ${relative}`);
  for (const [relative, expected] of listed) {
    check(sha256File(actual.get(relative)) !== expected, `integrity check failed: ${relative}`);
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(actual.get('package.json'), 'utf8'));
  } catch {}
  check(typeof pkg !== 'object' || pkg === null || Array.isArray(pkg), 'has an invalid package.json');
  return { id: manifest.id, version: manifest.version ?? null };
}

function storedReleaseDir(store, id) {
  if (!ID_RE.test(id)) fail(`invalid release id: ${id}`);
  const releases = path.join(store, 'releases');
  const stat = lstatOrNull(releases);
  if (!stat) fail(`release not found: ${id}`);
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail(`invalid releases directory: ${releases}`);
  const dir = path.join(releases, id);
  if (!lstatOrNull(dir)) fail(`release not found: ${id}`);
  return dir;
}

function printState(state) {
  console.log(`current: ${state.current ? state.current.id : 'none'}`);
  console.log(`previous: ${state.previous ? state.previous.id : 'none'}`);
}

function cmdDeploy(positionals, values) {
  if (positionals.length !== 1) throw new UsageError('deploy requires exactly one artifact directory');
  const artifact = path.resolve(CWD, positionals[0]);
  const store = storeFrom(values);
  const info = validateRelease(artifact, { label: 'artifact' });
  const inside = path.relative(artifact, store);
  if (!inside || (!inside.startsWith('..') && !path.isAbsolute(inside))) {
    fail('store must be outside the artifact directory');
  }
  ensureDir(store, 'store');
  ensureDir(path.join(store, 'releases'), 'releases directory');
  const unlock = lockStore(store);
  let tempRoot;
  try {
    const target = path.join(store, 'releases', info.id);
    if (lstatOrNull(target)) fail(`release already exists: ${info.id}`);
    tempRoot = fs.mkdtempSync(path.join(store, '.staging-'));
    const staged = path.join(tempRoot, 'release');
    try {
      fs.cpSync(artifact, staged, { recursive: true, force: false, errorOnExist: true, dereference: false });
    } catch (error) {
      fail(`cannot copy artifact: ${error.message}`);
    }
    validateRelease(staged, { expectedId: info.id, label: 'staged release' });
    if (lstatOrNull(target)) fail(`release already exists: ${info.id}`);
    try {
      fs.renameSync(staged, target);
    } catch (error) {
      fail(`cannot store release ${info.id}: ${error.message}`);
    }
    console.log(`deployed: ${info.id}`);
    console.log(`stored: ${target}`);
  } finally {
    if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
    unlock();
  }
}

function cmdActivate(positionals, values) {
  if (positionals.length !== 1) throw new UsageError('activate requires exactly one release id');
  const id = positionals[0];
  if (!ID_RE.test(id)) fail(`invalid release id: ${id}`);
  const store = storeFrom(values);
  requireExistingStore(store);
  const unlock = lockStore(store);
  try {
    const state = readSelection(store);
    const info = validateRelease(storedReleaseDir(store, id), { expectedId: id });
    const desired = state.current && state.current.id === id
      ? state
      : { current: { id, version: info.version }, previous: state.current };
    if (desired !== state) writeSelection(store, desired);
    console.log(`activated: ${id}`);
    printState(desired);
  } finally {
    unlock();
  }
}

function cmdRollback(positionals, values) {
  if (positionals.length !== 0) throw new UsageError('rollback takes no positional arguments');
  const store = storeFrom(values);
  requireExistingStore(store);
  const unlock = lockStore(store);
  try {
    const state = readSelection(store);
    if (!state.previous) fail('no previous release to roll back to');
    validateRelease(storedReleaseDir(store, state.previous.id), { expectedId: state.previous.id });
    const desired = { current: state.previous, previous: state.current };
    writeSelection(store, desired);
    console.log(`rolled back: ${state.current ? state.current.id : 'none'} -> ${desired.current.id}`);
    printState(desired);
  } finally {
    unlock();
  }
}

function cmdStatus(positionals, values) {
  if (positionals.length !== 0) throw new UsageError('status takes no positional arguments');
  printState(readSelection(storeFrom(values)));
}

function validateHost(value, source, ErrorType) {
  if (typeof value !== 'string' || !value || /\s/.test(value) || value.includes('\0')) {
    throw new ErrorType(`${source} must be a non-empty host without whitespace`);
  }
  return value;
}

function parsePort(value, source, ErrorType) {
  const port = typeof value === 'string' && /^\d{1,5}$/.test(value) ? Number(value) : NaN;
  if (!(port >= 1 && port <= 65535)) throw new ErrorType(`${source} must be an integer from 1 to 65535`);
  return String(port);
}

function cmdLaunch(positionals, values) {
  if (positionals.length !== 0) throw new UsageError('launch takes no positional arguments');
  const store = storeFrom(values);
  if (values.env !== undefined && values['env-file'] !== undefined) {
    throw new UsageError('use only one of --env and --env-file');
  }
  const envFileArg = values.env ?? values['env-file'];
  if (envFileArg !== undefined && !envFileArg) throw new UsageError('--env requires a file');
  if (values['data-dir'] !== undefined && !values['data-dir']) throw new UsageError('--data-dir requires a directory');
  const hostOverride = values.host === undefined ? undefined : validateHost(values.host, '--host', UsageError);
  const portOverride = values.port === undefined ? undefined : parsePort(values.port, '--port', UsageError);

  const state = readSelection(store);
  if (!state.current) fail('no active release; run activate first');
  const releaseDir = storedReleaseDir(store, state.current.id);
  validateRelease(releaseDir, { expectedId: state.current.id });

  const env = Object.create(null);
  for (const key of RUNTIME_ENV) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.NODE_ENV = 'production';
  env.NEXT_TELEMETRY_DISABLED = '1';
  let fileVars = null;
  if (envFileArg !== undefined) {
    const envPath = path.resolve(CWD, envFileArg);
    let stat;
    try {
      stat = fs.statSync(envPath);
    } catch (error) {
      if (error.code === 'ENOENT') fail(`env file not found: ${envPath}`);
      fail(`cannot read env file: ${envPath}: ${error.message}`);
    }
    if (!stat.isFile()) fail(`env file is not a regular file: ${envPath}`);
    let parsed;
    try {
      parsed = parseEnv(fs.readFileSync(envPath, 'utf8'));
    } catch (error) {
      fail(`invalid env file: ${envPath}: ${error.message}`);
    }
    for (const [key, value] of Object.entries(parsed)) {
      if (ISOLATED_ENV.has(key.toUpperCase())) fail(`env file may not override isolated variable: ${key}`);
      env[key] = value;
    }
    fileVars = parsed;
  }

  const host = hostOverride
    ?? (fileVars?.HOSTNAME ? validateHost(fileVars.HOSTNAME, 'HOSTNAME in env file', ReleaseError) : DEFAULT_HOST);
  const port = portOverride
    ?? (fileVars?.PORT ? parsePort(fileVars.PORT, 'PORT in env file', ReleaseError) : DEFAULT_PORT);
  const rawDataDir = values['data-dir'] ?? (fileVars?.DATA_DIR ? fileVars.DATA_DIR : path.join(store, 'data'));
  if (typeof rawDataDir !== 'string' || rawDataDir.includes('\0')) fail('DATA_DIR must be a valid directory path');
  const dataDir = path.resolve(CWD, rawDataDir);
  const homeDir = path.join(store, 'home');
  const tempDir = path.join(store, 'tmp');
  const roamingDir = path.join(homeDir, 'AppData', 'Roaming');
  const localDir = path.join(homeDir, 'AppData', 'Local');
  ensureDir(homeDir, 'isolated home directory');
  ensureDir(tempDir, 'isolated temp directory');
  ensureDir(roamingDir, 'isolated APPDATA directory');
  ensureDir(localDir, 'isolated LOCALAPPDATA directory');
  ensureDir(dataDir, 'DATA_DIR');
  Object.assign(env, {
    HOME: homeDir,
    USERPROFILE: homeDir,
    APPDATA: roamingDir,
    LOCALAPPDATA: localDir,
    TEMP: tempDir,
    TMP: tempDir,
    TMPDIR: tempDir,
    XDG_CONFIG_HOME: path.join(homeDir, '.config'),
    XDG_DATA_HOME: path.join(homeDir, '.local', 'share'),
    XDG_CACHE_HOME: path.join(homeDir, '.cache'),
    XDG_STATE_HOME: path.join(homeDir, '.local', 'state'),
    HOSTNAME: host,
    PORT: port,
    DATA_DIR: dataDir,
  });
  if (/^[A-Za-z]:\\/.test(homeDir)) {
    env.HOMEDRIVE = homeDir.slice(0, 2);
    env.HOMEPATH = homeDir.slice(2);
  }

  const result = spawnSync(process.execPath, ['-e', BOOTSTRAP], { cwd: releaseDir, env, stdio: 'inherit' });
  if (result.error) fail(`cannot launch server: ${result.error.message}`);
  process.exitCode = result.signal ? 1 : (result.status ?? 1);
}

const STORE_OPTION = { store: { type: 'string' } };
const OPTIONS = {
  deploy: STORE_OPTION,
  activate: STORE_OPTION,
  rollback: STORE_OPTION,
  status: STORE_OPTION,
  launch: {
    ...STORE_OPTION,
    env: { type: 'string' },
    'env-file': { type: 'string' },
    host: { type: 'string' },
    port: { type: 'string' },
    'data-dir': { type: 'string' },
  },
};
const COMMANDS = { deploy: cmdDeploy, activate: cmdActivate, rollback: cmdRollback, status: cmdStatus, launch: cmdLaunch };

function main(argv) {
  const [command, ...rest] = argv;
  if (command === undefined) throw new UsageError('missing command');
  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(USAGE);
    return;
  }
  if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`unknown command: ${command}`);
  const { values, positionals } = parseOptions(rest, OPTIONS[command]);
  COMMANDS[command](positionals, values);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    console.error(`release: ${error.message}`);
    console.error(USAGE);
    process.exitCode = 2;
  } else if (error instanceof ReleaseError) {
    console.error(`release: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(`release: ${error && error.message ? error.message : error}`);
    process.exitCode = 1;
  }
}
