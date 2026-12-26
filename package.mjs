#!/usr/bin/env node
// Build a kept stage into a new standalone artifact without touching the host or a live install.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: node extensions/package.mjs <kept staged dir> <new artifact path>';
const MANIFEST = 'release-manifest.json';
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const HOST = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SENSITIVE = new Set([
  '.git', '.envrc', '.npmrc', '.yarnrc', '.yarnrc.yml', '.netrc', '_netrc', '.git-credentials',
  'credentials.json', 'auth.json', 'secrets.json',
]);
const SENSITIVE_EXT = /\.(?:pem|key|p12|pfx|jks|keystore|secret|secrets)$/i;

class UsageError extends Error {}
class PackageError extends Error {}

const fail = (message) => { throw new PackageError(message); };
const check = (condition, message) => { if (!condition) fail(message); };
const lstat = (file) => {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
};
const canonical = (file) => {
  try {
    return fs.realpathSync.native(file);
  } catch {
    return path.resolve(file);
  }
};
const pathKey = (file) => (process.platform === 'win32' ? file.toLowerCase() : file);
const within = (parent, child) => {
  const rel = path.relative(pathKey(parent), pathKey(child));
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
};
const requireDir = (dir, label) => {
  const stat = lstat(dir);
  check(stat && !stat.isSymbolicLink() && stat.isDirectory(), `${label} is not a directory: ${dir}`);
};
const requireFile = (file, label) => {
  const stat = lstat(file);
  check(stat && !stat.isSymbolicLink() && stat.isFile(), `${label} is missing or not a regular file: ${file}`);
};
const text = (root, relative) => {
  const file = path.join(root, ...relative.split('/'));
  requireFile(file, relative);
  return fs.readFileSync(file, 'utf8');
};
const json = (root, relative) => {
  let value;
  try {
    value = JSON.parse(text(root, relative));
  } catch (error) {
    if (error instanceof PackageError) throw error;
    fail(`invalid JSON in ${relative}: ${error.message}`);
  }
  check(value && typeof value === 'object' && !Array.isArray(value), `invalid JSON object in ${relative}`);
  return value;
};
const includes = (content, marker, label) => check(content.includes(marker), `${label} is missing: ${marker}`);
const excludes = (content, marker, label) => check(!content.includes(marker), `${label} must not contain: ${marker}`);
const isPrivateDir = (name) => {
  const lower = name.toLowerCase();
  return lower === '.git' || lower === '.env' || lower.startsWith('.env.');
};
const isSensitiveFile = (name) => {
  const lower = name.toLowerCase();
  return SENSITIVE.has(lower)
    || lower === '.env'
    || lower.startsWith('.env.')
    || lower.endsWith('.env')
    || lower === 'secrets'
    || lower.startsWith('secrets.')
    || SENSITIVE_EXT.test(lower);
};
const isDist = (name) => {
  const lower = name.toLowerCase();
  return lower === '.next' || lower.startsWith('.next-');
};
const git = (cwd, args) => spawnSync('git', ['-C', cwd, ...args], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
const sha256File = (file) => {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const count = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
};
const assertNoLinksOrSpecials = (root, label) => {
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir)) {
      const absolute = path.join(dir, entry);
      const stat = fs.lstatSync(absolute);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      check(!stat.isSymbolicLink(), `${label} contains a symlink: ${relative}`);
      if (stat.isDirectory()) visit(absolute);
      else check(stat.isFile(), `${label} contains an unsupported entry: ${relative}`);
    }
  };
  visit(root);
};
const assertFreshNext = (root, label) => {
  for (const entry of fs.readdirSync(root)) {
    check(!isDist(entry), `${label} already contains a Next output entry: ${entry}`);
  }
};

function validateStage(stage) {
  const hostCanonical = canonical(HOST);
  check(!within(hostCanonical, stage), 'refusing the host checkout as the stage; pass a kept detached stage');
  const top = git(stage, ['rev-parse', '--show-toplevel']);
  check(top.status === 0, `not a Git worktree: ${stage}`);
  check(pathKey(canonical(top.stdout.trim())) === pathKey(stage), 'stage must be the worktree root');
  check(git(stage, ['rev-parse', '--verify', 'HEAD^{commit}']).status === 0, 'stage has no committed HEAD');
  const branch = git(stage, ['symbolic-ref', '-q', 'HEAD']);
  check(branch.status !== 0, 'stage HEAD must be detached');
  assertFreshNext(stage, 'stage');

  const pkg = json(stage, 'package.json');
  check(pkg.customBuild === true, 'stage is missing the update guard: package.json customBuild');
  const cliPkg = json(stage, 'cli/package.json');
  check(cliPkg.customBuild === true, 'stage is missing the update guard: cli/package.json customBuild');
  includes(text(stage, 'cli/cli.js'), 'skipUpdate || pkg.customBuild === true', 'cli/cli.js update guard');
  includes(text(stage, 'src/shared/constants/config.js'), 'updatesEnabled: pkg.customBuild !== true', 'src/shared/constants/config.js update guard');
  includes(text(stage, 'src/shared/components/Sidebar.js'), 'if (!UPDATER_CONFIG.updatesEnabled) return;', 'src/shared/components/Sidebar.js update guard');
  includes(text(stage, 'src/app/api/version/update/route.js'), 'status: 409', 'src/app/api/version/update/route.js update guard');
  includes(text(stage, 'src/app/api/version/route.js'), 'hasUpdate: false, customBuild: true', 'src/app/api/version/route.js update guard');

  // --production: Next dev output isolation, system font fallback, and scheduler-free wrapper.
  const nextConfig = text(stage, 'next.config.mjs');
  includes(nextConfig, 'process.env.NEXT_DIST_DIR || (process.env.NODE_ENV === "development" ? ".next-dev" : ".next")', 'next.config.mjs production marker');
  includes(nextConfig, 'output: "standalone"', 'next.config.mjs standalone marker');
  const layout = text(stage, 'src/app/layout.js');
  excludes(layout, 'next/font/google', 'src/app/layout.js production marker');
  excludes(layout, 'Inter(', 'src/app/layout.js production marker');
  includes(layout, '"--font-inter"', 'src/app/layout.js production marker');
  includes(layout, 'system-ui', 'src/app/layout.js production marker');
  includes(layout, 'import DeferredGoogleAnalytics from "@/shared/components/DeferredGoogleAnalytics";', 'src/app/layout.js production marker');
  includes(layout, 'export const metadata', 'src/app/layout.js production marker');
  includes(layout, 'export const viewport', 'src/app/layout.js production marker');
  const wrapper = text(stage, 'custom-server.js');
  excludes(wrapper, 'startBackgroundTokenRefreshFromCustomServer', 'custom-server.js production marker');
  excludes(wrapper, 'backgroundRefreshStarted', 'custom-server.js production marker');
  excludes(wrapper, 'server.once("listening"', 'custom-server.js production marker');
  for (const marker of [
    'PEER_TOKEN',
    'x-9r-peer-token',
    'isLoopbackProxy',
    'req.headers["x-9r-real-ip"] = ip',
    'delete req.headers["x-forwarded-for"]',
    'if (require.main === module)',
  ]) {
    includes(wrapper, marker, 'custom-server.js IP guard');
  }
  check(typeof pkg.version === 'string' && pkg.version.length > 0 && pkg.version.length <= 256,
    'stage package.json has no valid version');
  requireFile(path.join(stage, 'node_modules', 'next', 'dist', 'bin', 'next'),
    'stage-installed Next CLI (install dependencies inside the kept stage)');
  return { version: pkg.version };
}

function buildEnv(work) {
  const inherited = new Map(Object.entries(process.env).map(([key, value]) => [key.toLowerCase(), value]));
  const env = {};
  for (const name of [
    'SystemRoot', 'windir', 'ComSpec', 'PATHEXT', 'OS', 'PROCESSOR_ARCHITECTURE',
    'NUMBER_OF_PROCESSORS', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432',
    'CommonProgramFiles', 'CommonProgramFiles(x86)', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
  ]) {
    const value = inherited.get(name.toLowerCase());
    if (value !== undefined) env[name] = value;
  }
  const inheritedPath = inherited.get('path');
  if (inheritedPath !== undefined) env.PATH = inheritedPath;
  const dirs = {
    HOME: path.join(work, 'home'),
    USERPROFILE: path.join(work, 'home'),
    APPDATA: path.join(work, 'appdata'),
    LOCALAPPDATA: path.join(work, 'localappdata'),
    DATA_DIR: path.join(work, 'data'),
    TEMP: path.join(work, 'tmp'),
    TMP: path.join(work, 'tmp'),
    TMPDIR: path.join(work, 'tmp'),
    XDG_CONFIG_HOME: path.join(work, 'home', '.config'),
    XDG_DATA_HOME: path.join(work, 'home', '.local', 'share'),
    XDG_CACHE_HOME: path.join(work, 'home', '.cache'),
    XDG_STATE_HOME: path.join(work, 'home', '.local', 'state'),
  };
  for (const dir of new Set(Object.values(dirs))) fs.mkdirSync(dir, { recursive: true });
  Object.assign(env, dirs, {
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    MODEL_CATALOG_SYNC: 'off',
    NEXT_DIST_DIR: '.next',
  });
  if (/^[A-Za-z]:\\/.test(dirs.HOME)) {
    env.HOMEDRIVE = dirs.HOME.slice(0, 2);
    env.HOMEPATH = dirs.HOME.slice(2);
  }
  return env;
}

function findStandalone(stageDir) {
  const nextDir = path.join(stageDir, '.next');
  requireDir(nextDir, 'fresh .next build output');
  requireDir(path.join(nextDir, 'static'), '.next/static build output');
  const root = path.join(nextDir, 'standalone');
  requireDir(root, '.next/standalone build output');
  if (lstat(path.join(root, 'server.js'))) {
    requireFile(path.join(root, 'server.js'), 'standalone server.js');
    return root;
  }
  const preferred = path.join(root, path.basename(stageDir));
  if (lstat(path.join(preferred, 'server.js'))) {
    requireDir(preferred, 'nested standalone directory');
    requireFile(path.join(preferred, 'server.js'), 'nested standalone server.js');
    return preferred;
  }
  const nested = fs.readdirSync(root).map((name) => path.join(root, name))
    .filter((dir) => lstat(dir)?.isDirectory() && lstat(path.join(dir, 'server.js'))?.isFile());
  check(nested.length === 1, 'cannot find a unique flat or nested .next/standalone/server.js');
  return nested[0];
}

function prepareStandalone(stageDir, standaloneDir) {
  assertNoLinksOrSpecials(standaloneDir, 'standalone');
  const staticSource = path.join(stageDir, '.next', 'static');
  const staticDest = path.join(standaloneDir, '.next', 'static');
  assertNoLinksOrSpecials(staticSource, '.next/static');
  check(!lstat(staticDest), 'standalone already contains .next/static');
  fs.mkdirSync(path.dirname(staticDest), { recursive: true });
  fs.cpSync(staticSource, staticDest, { recursive: true, force: false, errorOnExist: true, dereference: false });

  const publicSource = path.join(stageDir, 'public');
  const publicStat = lstat(publicSource);
  if (publicStat) {
    check(!publicStat.isSymbolicLink() && publicStat.isDirectory(), 'stage public is not a directory');
    const publicDest = path.join(standaloneDir, 'public');
    check(!lstat(publicDest), 'standalone already contains public');
    assertNoLinksOrSpecials(publicSource, 'public');
    fs.cpSync(publicSource, publicDest, { recursive: true, force: false, errorOnExist: true, dereference: false });
  }

  const customSource = path.join(stageDir, 'custom-server.js');
  requireFile(customSource, 'stage custom-server.js');
  const customDest = path.join(standaloneDir, 'custom-server.js');
  const customStat = lstat(customDest);
  check(!customStat || customStat.isFile(), 'standalone custom-server.js destination is not a regular file');
  fs.copyFileSync(customSource, customDest);

  // Keep relative DATA_DIR resolved against the caller's cwd before Next chdirs.
  const serverFile = path.join(standaloneDir, 'server.js');
  const serverSource = fs.readFileSync(serverFile, 'utf8');
  const bootstrap = [
    '// Resolve relative DATA_DIR before Next changes cwd to the standalone directory.',
    'if (process.env.DATA_DIR && !path.isAbsolute(process.env.DATA_DIR)) {',
    '  process.env.DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR)',
    '}',
    '',
  ].join('\n');
  const anchor = 'process.chdir(__dirname)';
  if (!serverSource.includes('process.env.DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR)')
    && serverSource.includes(anchor)) {
    fs.writeFileSync(serverFile, serverSource.replace(anchor, `${bootstrap}${anchor}`), 'utf8');
  }
  const standalonePkg = json(standaloneDir, 'package.json');
  check(standalonePkg && typeof standalonePkg === 'object', 'standalone package.json is invalid');
  return standaloneDir;
}

function copyCompleteStandalone(standaloneDir, artifactRoot) {
  const destStat = lstat(artifactRoot);
  check(!destStat, `artifact path already exists: ${artifactRoot}`);
  const parent = path.dirname(artifactRoot);
  if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
  try {
    fs.mkdirSync(artifactRoot);
  } catch (error) {
    if (error.code === 'EEXIST') fail(`artifact path already exists: ${artifactRoot}`);
    throw error;
  }
  const skip = (src) => {
    const relative = path.relative(standaloneDir, src);
    if (!relative) return true;
    const parts = relative.split(path.sep);
    if (parts.some(isPrivateDir)) return false;
    return lstat(src)?.isDirectory() || !isSensitiveFile(path.basename(src));
  };
  for (const entry of fs.readdirSync(standaloneDir)) {
    if (entry === MANIFEST || isPrivateDir(entry)) continue;
    const source = path.join(standaloneDir, entry);
    const destination = path.join(artifactRoot, entry);
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) {
      fail(`standalone contains an unsupported entry: ${entry}`);
    }
    if (stat.isFile() && isSensitiveFile(entry)) continue;
    if (stat.isDirectory()) {
      fs.cpSync(source, destination, { recursive: true, force: false, errorOnExist: true, dereference: false, filter: skip });
    } else {
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    }
  }
  const files = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir)) {
      const absolute = path.join(dir, entry);
      const stat = fs.lstatSync(absolute);
      const relative = path.relative(artifactRoot, absolute).split(path.sep).join('/');
      check(!stat.isSymbolicLink(), `artifact contains a symlink: ${relative}`);
      if (stat.isDirectory()) visit(absolute);
      else if (stat.isFile()) {
        check(relative === MANIFEST || !isSensitiveFile(entry), `artifact contains a forbidden env/secret file: ${relative}`);
        if (relative !== MANIFEST) files.push({ path: relative, absolute });
      } else {
        fail(`artifact contains an unsupported entry: ${relative}`);
      }
    }
  };
  visit(artifactRoot);
  files.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const entries = files.map((file) => ({ path: file.path, sha256: sha256File(file.absolute) }));
  for (const required of ['custom-server.js', 'server.js', 'package.json']) {
    check(entries.some((entry) => entry.path === required), `artifact is missing required file: ${required}`);
  }
  return entries;
}

function main(argv) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    console.log(USAGE);
    return;
  }
  if (argv.length !== 2 || argv.some((arg) => !arg || arg.startsWith('-'))) {
    throw new UsageError(argv.length === 0 ? 'missing arguments' : 'expected exactly two paths');
  }
  const sourceArg = path.resolve(argv[0]);
  const artifactArg = path.resolve(argv[1]);
  const sourceStat = lstat(sourceArg);
  check(sourceStat && (sourceStat.isDirectory() || sourceStat.isSymbolicLink()), `stage directory not found: ${sourceArg}`);
  const source = canonical(sourceArg);
  requireDir(source, 'stage');
  check(!within(source, artifactArg), 'artifact path must be outside the kept stage');
  check(!lstat(artifactArg), `artifact path already exists: ${artifactArg}`);
  const { version } = validateStage(source);
  const packagePkg = json(source, 'package.json');
  const versionText = packagePkg.version;

  const work = fs.mkdtempSync(path.join(os.tmpdir(), '9router-package-'));
  console.log(`Disposable stage: ${work}`);
  const stageDir = path.join(work, 'stage');
  fs.cpSync(source, stageDir, {
    recursive: true,
    force: false,
    errorOnExist: true,
    dereference: false,
    filter: (src) => {
      const relative = path.relative(source, src);
      if (!relative) return true;
      const parts = relative.split(path.sep);
      if (parts.some(isPrivateDir)) return false;
      if (parts.length === 1 && isDist(parts[0])) return false;
      return lstat(src)?.isDirectory() || !isSensitiveFile(path.basename(src));
    },
  });
  const nextBin = path.join(stageDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  requireFile(nextBin, 'staged Next CLI');
  assertFreshNext(stageDir, 'disposable stage');
  const env = buildEnv(work);
  const build = spawnSync(process.execPath, [nextBin, 'build', '--webpack'], {
    cwd: stageDir,
    env,
    stdio: 'inherit',
    windowsHide: false,
  });
  if (build.error) fail(`cannot start staged Next CLI: ${build.error.message}`);
  check(build.status === 0, `Next webpack build failed (${build.status ?? build.signal ?? 'unknown'})`);
  assertFreshNext(source, 'source stage after build');

  const standaloneDir = findStandalone(stageDir);
  prepareStandalone(stageDir, standaloneDir);
  check(!lstat(artifactArg), `artifact path already exists: ${artifactArg}`);
  const files = copyCompleteStandalone(standaloneDir, artifactArg);
  const fingerprint = createHash('sha256').update(files.map((file) => `${file.path}\0${file.sha256}\n`).join('')).digest('hex').slice(0, 12);
  const id = `9router-${version}-${process.platform}-${process.arch}-${fingerprint}`.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 128);
  check(ID_RE.test(id), 'could not derive a safe release id');
  const manifest = { schemaVersion: 1, id, version: versionText, files };
  fs.writeFileSync(path.join(artifactArg, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  console.log(`Artifact: ${artifactArg}`);
  console.log(`Release id: ${id}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    console.error(`package: ${error.message}`);
    console.error(USAGE);
    process.exitCode = 2;
  } else if (error instanceof PackageError) {
    console.error(`package: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(`package: ${error && error.message ? error.message : error}`);
    process.exitCode = 1;
  }
}
