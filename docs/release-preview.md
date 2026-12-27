# Windows release preview

Run these PowerShell commands from the host checkout root. This is a local preview only: no live deployment, service install, auto-start, or host working-tree edit. Use fresh paths outside the checkout for the artifact and store, and stop any gateway using a build you are about to replace.

```powershell
# 1. Stage all plugins into a new detached worktree.
node extensions/stage.mjs e6214d74f5830fb8f2301cdf449d471031f0e154
# -> Staging: <staged-dir>

# 2. Install dependencies inside that kept stage only (registry access needed unless cached).
Push-Location '<staged-dir>'
try { if (Test-Path package-lock.json) { npm ci } else { npm install } } finally { Pop-Location }

# 3. Build in a disposable temp copy and emit an artifact + release manifest.
node extensions/package.mjs '<staged-dir>' '<artifact-dir>'
# -> Disposable stage: <temp-dir>
# -> Artifact: <artifact-dir> / Release id: <id>

# 4. Store the artifact, then activate it explicitly. Neither starts nor restarts a server.
node extensions/release.mjs deploy '<artifact-dir>' --store '<store-dir>'
node extensions/release.mjs activate '<id>' --store '<store-dir>'

# 5. Start the active release in the foreground; Ctrl+C stops it.
node extensions/release.mjs launch --store '<store-dir>' --port 20128
# -> dashboard at http://127.0.0.1:20128/dashboard
```

`package.mjs` takes exactly the staged and artifact paths. It installs nothing and starts no server. It requires a kept stage with dependencies already installed, and refuses the host checkout, a non-detached worktree, existing `.next*` output in the stage, or an existing artifact path. It builds in a fresh OS-temp copy with isolated user/data/temp paths and a clean production environment. It does not copy `.env*`, credential/secret files, or `.git`. The artifact contains standalone files and a `release-manifest.json` with per-file SHA-256 hashes; it is platform/architecture-specific and unsigned.

`launch` options include `--env <file>` (`--env-file` is an alias), `--host <addr>`, `--port <n>`, and `--data-dir <dir>`. Only an explicitly passed env file supplies application settings. Keep it private and untracked. The preview adds no TLS; keep it on loopback, not exposed to untrusted networks.

## Release management

```powershell
node extensions/release.mjs status --store '<store-dir>'
node extensions/release.mjs rollback --store '<store-dir>'
node extensions/release.mjs activate <id> --store '<store-dir>'
```

`deploy` validates paths and hashes, copies the artifact as `<id>`, and does not activate it. `activate` validates and switches current/previous; `rollback` swaps them when a previous release exists. Switching does not restart a running preview. Stop it with Ctrl+C and run `launch` again.

Next.js writes runtime caches inside the served release (`.next/server/route-cache` and possibly `.next/cache`). Stored-release validation ignores those cache directories; deploy remains strict. Other stored files remain hash-checked.

Rollback changes code, not preview state in `<store>/data`, `<store>/home`, or `<store>/tmp`. Schema changes can make old code incompatible with newer state. Treat the store as trusted local data. If a command is killed mid-write, remove a stale `<store>/.lock` only after confirming no release command is running.

There is no supervision, health check, tray, or auto-restart. On Windows, stop a gateway before replacing standalone files. Next standalone symlinks may require Developer Mode or elevation. Do not point `NEXT_DIST_DIR` at an existing or shared directory.

Cleanup: remove the kept worktree with `git worktree remove --force '<staged-dir>'`. After deploy, the artifact directory can be deleted. Stop the preview before deleting the store.
