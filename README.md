# 9Router Extensions

Independent integration tools for [9Router](https://github.com/decolua/9router). Clone into `extensions/` under a trusted 9Router checkout. Requires Git and Node 22+.

## Windows preview: build a standalone artifact, select it, roll back

Run these PowerShell commands from the host checkout root. This is a local preview only: no live deployment, service install, auto-start, or host working-tree edit. Use fresh paths outside the checkout for the artifact and store, and stop any gateway using a build you are about to replace.

```powershell
# 1. Stage the production glue into a new detached worktree (kept: no --test).
#    Add any flags from the staging section below before --production to preview them too.
node extensions/stage.mjs 5ae63d22847e07042e235b40e1d926b65e509013 --production
# -> Staging: <staged-dir>

# 2. Install dependencies inside that kept stage only (registry access needed unless cached).
Push-Location '<staged-dir>'
try { if (Test-Path package-lock.json) { npm ci } else { npm install } } finally { Pop-Location }

# 3. Build in a disposable temp copy and emit a new artifact + release manifest.
node extensions/package.mjs '<staged-dir>' '<artifact-dir>'
# -> Disposable stage: <temp-dir>
# -> Artifact: <artifact-dir> / Release id: <id>

# 4. Store the artifact, then activate it explicitly. Neither starts or restarts a server.
node extensions/release.mjs deploy '<artifact-dir>' --store '<store-dir>'
node extensions/release.mjs activate '<id>' --store '<store-dir>'

# 5. Start the active release in the foreground; Ctrl+C stops it.
node extensions/release.mjs launch --store '<store-dir>' --port 20128
# -> dashboard at http://127.0.0.1:20128/dashboard
```

`--production` is staging-only and applied last to the kept worktree. It removes the Google Fonts Inter download in favor of a `system-ui` stack (builds need no font fetch; Inter is not bundled or served), keeps dev output in `.next-dev` instead of `.next`, and removes the wrapper's duplicate background token-refresh start. It has no prerequisites and combines with any other staging flags. With `--test`, it also checks markers and logs `Production build glue verified` last, then deletes the worktree, so omit `--test` to package. It never installs, builds, starts, deploys, or publishes by itself.

`package.mjs` takes exactly those two paths, installs nothing, and starts no server. It requires a kept `--production` stage with dependencies already installed, and refuses the host checkout, a non-detached worktree, existing `.next*` output in the stage, or an existing artifact path. It runs the staged Next webpack build in a fresh OS-temp copy with an isolated `HOME`/`APPDATA`/`DATA_DIR`/`TEMP` and a clean production environment (telemetry and model-catalog sync off). It never copies `.env*`, credential/secret files, or `.git`. The artifact holds the standalone files plus root `release-manifest.json` with per-file SHA-256; it is platform/arch-specific and unsigned.

`launch` options: `--env <file>` (alias `--env-file`), `--host <addr>`, `--port <n>`, and `--data-dir <dir>`. Add `--env '<private-env-file>'` to the launch command above to load your own settings. Defaults are `127.0.0.1:20128` and `<store>/data`; relative paths resolve from the invocation directory, and CLI options override env-file values. Only the explicitly passed env file supplies application settings (including API keys and `PORT`/`HOSTNAME`/`DATA_DIR`): ambient app variables and the repo `.env` are not loaded. `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `TEMP`, and `TMP` are redirected under `<store>/home` and `<store>/tmp` and may not be overridden by the env file (attempting to is refused). Keep that file private and untracked with your own secrets; the preview adds no TLS and should stay on loopback rather than be exposed to untrusted networks.

```powershell
node extensions/release.mjs status --store '<store-dir>'     # read-only: current / previous
node extensions/release.mjs rollback --store '<store-dir>'   # atomically swap current <-> previous
node extensions/release.mjs activate <id> --store '<store-dir>'  # switch to any stored id
```

- `deploy` validates manifest paths and hashes, copies the artifact into the store as `<id>`, never overwrites an existing id, and does not activate. `activate` re-validates the stored release and moves the prior current to previous (one level of history); activating the current id is a no-op. `rollback` swaps current and previous only when a previous release exists and validates; otherwise it exits 1 with `release: no previous release to roll back to`. Repeating rollback toggles back.
- Release exit codes: `0` success, `1` refusal/validation failure, `2` usage; errors go to stderr prefixed `release:`. A switch does not restart a running preview: it keeps serving the release it started with until you stop it with Ctrl+C and run `launch` again.
- Rollback restores only the selected code. Preview state in `<store>/data` (or a custom `--data-dir`), `<store>/home`, and `<store>/tmp` is not reverted or migrated, so a schema-changing release can leave data incompatible with an older release. Treat the store as trusted local state: do not hand-edit stored releases or selection metadata, or deploy untrusted artifacts. If a release command is killed mid-write, a later run may report the store is locked; remove a stale `<store>/.lock` only after confirming no release command is still running.
- No supervision, health checks, tray, or auto-restart: `launch` is a foreground Node process. On Windows, stop a gateway before rebuilding or replacing its standalone files (open files cause EBUSY). Next standalone symlinks may require Developer Mode or elevation (junction fallback is absolute and not relocatable). Never point `NEXT_DIST_DIR` at an existing or shared directory; Next owns and replaces its dist output.
- Cleanup: the printed `Disposable stage: <temp-dir>` is intentionally not deleted; remove it after success or failure. After `deploy`, `<artifact-dir>` can be deleted (the store has its own copy). Remove the kept stage from the host root with `git worktree remove --force '<staged-dir>'`, which also removes dependencies installed inside it. Stop any preview, then delete `<store-dir>` to discard stored releases and preview state.

## Review fork drift

From the host root, run `node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>` with full commit IDs. The command counts reviewed changes and exits nonzero for edits since review, including untracked non-ignored files. It excludes this nested checkout. Review the reported paths against your feature checklist before advancing either pin. A clean diff does not test behaviour. Nothing is uploaded or written.

## Stage the updater guard, theme, components, usage analytics, quotas, slots, shell, pages, routing, OAuth callbacks, embeddings, and production glue

From the host root, pass a full 40-character upstream commit hash. `--test`, `--theme`, `--components`, `--usage`, `--quotas`, `--slots`, `--shell`, `--pages`, `--routing`, `--oauth`, `--embeddings`, and `--production` may appear in any order after it, each at most once; unknown or duplicate flags fail. `--components` requires `--theme`, `--usage` requires both `--theme` and `--components`, `--quotas` requires both `--theme` and `--components` but not `--usage`, `--shell` requires both `--components` and `--slots` (and therefore `--theme`), and `--pages` requires `--shell`, `--usage`, and `--quotas` (and therefore `--theme`, `--components`, and `--slots`); missing requirements are rejected before any worktree is created. `--routing`, `--oauth`, and `--embeddings` have no requirements and are independent of every UI flag and of each other. `--production` has no requirements and is independent of every other flag. No flag implies another. The updater guard is applied first; requested patches and copies are then applied to the index of a detached temporary worktree in the order documented below, with the `--pages` patches after the existing UI patches and before any `--routing` patches, and `production.patch` last of all.

```sh
# Guard only (the default), then verify and remove the worktree
node extensions/stage.mjs <upstream-commit> --test

# Guard plus the optional theme, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --test

# Guard, theme, and component primitives, kept for inspection
node extensions/stage.mjs <upstream-commit> --theme --components

# Guard, theme, components, and usage analytics, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --test

# Guard, theme, components, and pooled quota/reset preview, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --quotas --test

# Guard, theme, components, and default-empty slot mounts, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --slots --test

# Slots alone, independent of the theme, kept for inspection
node extensions/stage.mjs <upstream-commit> --slots

# Guard, theme, components, usage analytics, slots, and dashboard shell plus endpoint surfaces, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --slots --shell --test

# The same full stack, kept for inspection
node extensions/stage.mjs <upstream-commit> --theme --components --usage --slots --shell

# Guard, theme, components, usage analytics, quotas, slots, shell, and the remaining provider, page, shared, and brand styling, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --quotas --slots --shell --pages --test

# The same pages stack with routing, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --quotas --slots --shell --pages --routing --test

# Routing patches alone, verified, then removed
node extensions/stage.mjs <upstream-commit> --routing --test

# Routing alongside the full dashboard stack, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --quotas --slots --shell --routing --test

# OAuth callback fixes alone, verified, then removed
node extensions/stage.mjs <upstream-commit> --oauth --test

# Experimental LLM embeddings alone, verified, then removed
node extensions/stage.mjs <upstream-commit> --embeddings --test

# Full stack including pages, OAuth callbacks, and LLM embeddings, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --quotas --slots --shell --pages --routing --oauth --embeddings --test
```

- `--theme` copies `extensions/slate-console.css` unchanged to `src/app/slate-console.css`, stages it, and applies `extensions/slate-console.patch` to replace `import "./globals.css";` with `import "./slate-console.css";` in `src/app/layout.js`. Upstream `src/app/globals.css` stays untouched. `extensions/slate-console.css` must exist and its first at-rule must be `@import './globals.css';` (single or double quotes), followed by the overlay rules.
- `--components` requires `--theme` and applies `extensions/slate-components.patch` to restyle 12 existing shared UI primitives (Avatar, Badge, Button, Card, Drawer, Input, Loading, Modal, SegmentedControl, Select, Toggle, Tooltip) using the theme's tokens and global focus styling. It copies no files, adds no CSS entry or import, and leaves other components unchanged. Without `--components`, shared components stay upstream.
- `--usage` requires `--theme` and `--components` and copies no files. After the components patch, it applies, in order, `extensions/usage-data.patch`, `extensions/usage-details.patch`, and `extensions/usage-ui.patch`:
  - `usage-data.patch` adds `open-sse/utils/usageTps.mjs` (measured output TPS after first token) and `tests/usage-tps.check.mjs`, plumbs generation duration through `open-sse/handlers/chatCore/streamingHandler.js` and `requestDetail.js` into saved usage metadata (the non-streaming handler shares one latency reading between its done log and saved detail), forwards `recentRequestVersion` on both SSE paths in `src/app/api/usage/stream/route.js`, and updates `src/lib/db/repos/usageRepo.js` to aggregate `outputTps` and attach an opaque `apiKeyKey` to API-key buckets so keys with the same masked prefix or suffix stay separate.
  - `usage-details.patch` enriches `RequestDetailsTab.js` with latency/throughput, token/cache breakdowns, and payload summaries; updates `/api/usage/request-details` to return stored payloads only for a logged-in dashboard (`requireLogin !== false`) or a local request and to keep redacting otherwise, failing closed; and makes the Profile observability toggle the single capture setting with `OBSERVABILITY_ENABLED` only as fallback, dropping the deprecated `ENABLE_REQUEST_LOGS` override (also updated in `.env.example`).
  - `usage-ui.patch` updates `UsageStats.js`, `UsageTable.js`, `UsageChart.js`, `OverviewCards.js`, and the usage `page.js` to show output TPS and cache hit rate, group API keys by the opaque `apiKeyKey`, refresh the chart and breakdowns when `recentRequestVersion` advances, and default the period to 7 days with an all-time option.
- `--quotas` requires `--theme` and `--components`, is independent of `--usage` (may be combined with it, `--slots`, and `--shell`), and copies no files. After the usage patches, it applies, in order:
  - `extensions/quota-utils.patch` updates the quota helpers in `ProviderLimits/utils.js`: explicit remaining percentages take priority and clamp to 0–100, remaining share falls back to used/total, and accounts pool by weighted remaining capacity (or an approximate average for percentage-only providers). It also adds `buildResetSchedule(accounts, now)` to group normalized, visibility-filtered accounts by exact elapsed days to their earliest future recurring reset, with separate full and no-upcoming-reset buckets.
  - `extensions/quota-pool.patch` updates `ProviderLimits/index.js` to add the pooled "Overall quota available" summary and reset schedule (grouped by each account's next reset) to the usage ProviderLimits view, respecting hidden quota rows and waiting for visibility settings.
  - `extensions/quota-table.patch` is a class-only restyle of `ProviderLimits/QuotaTable.js`, `ProviderLimits/ProviderLimitCard.js`, and `ProviderLimits/QuotaProgressBar.js` to use Slate semantic tokens (`text-success`, `text-text-main`, etc.). It changes no markup, logic, or accessibility, and adds no files.
- `--slots` is independent of `--theme` and `--components`. It copies `extensions/DashboardSlot.js` unchanged and exclusively to `src/shared/components/DashboardSlot.js`, stages it, and applies `extensions/dashboard-slots.patch` to add `<DashboardSlot name="header.actions" />` in `src/shared/components/Header.js` and `<DashboardSlot name="sidebar.navigation" onClose={onClose} />` at the end of the sidebar navigation in `src/shared/components/Sidebar.js`. The shipped `DashboardSlot.js` has a static, empty registry for `sidebar.navigation`, `header.actions`, and `endpoint.tools`, so staging it unmodified adds no DOM. `--slots` itself mounts only the sidebar and header slots; the `endpoint.tools` mount is added by `--shell`. Register your own client components by editing the staged `src/shared/components/DashboardSlot.js` (or `extensions/DashboardSlot.js` before staging); static imports and registry entries are user customization, not supplied by this extension. The host working tree is not modified.
- `--shell` requires `--components` and `--slots` and copies no files. After the slot mounts, it applies `extensions/slate-shell.patch` to restyle the dashboard shell (`Sidebar.js`, `Header.js`, `HeaderMenu.js`, `LanguageSwitcher.js`, and `layouts/DashboardLayout.js`) with theme tokens while preserving the updater guard, the 9Remote link, and both existing slot mounts. It then applies `extensions/slate-endpoint.patch` to restyle `EndpointPageClient.js` and its `EndpointRow`, `SecurityWarning`, `StatusAlert`, and `Tooltip` components with theme tokens, and to mount `<DashboardSlot name="endpoint.tools" />` with no props after the tunnel/dashboard-access card and before the API Keys card. That slot is empty unless you register your own static components as described above; no tool components are supplied. The endpoint keeps its upstream `machineId` prop.
- `--pages` requires `--shell`, `--usage`, and `--quotas` and copies no files. After all existing UI patches (including the shell and endpoint patches) and before any `--routing` patches, it applies, in order, `extensions/slate-providers.patch`, `extensions/slate-pages.patch`, `extensions/slate-shared.patch`, and `extensions/slate-brand.patch`:
  - `slate-providers.patch` restyles 16 existing provider and combo files with Slate tokens: the providers list, new-provider page, provider detail page and its credential/model/compatible/passthrough components, shared provider cards, modals, and availability badges, and the combos page. It changes no routing logic and leaves the per-model OpenRouter picker additions to `routing-picker.patch`, which applies cleanly after it when `--routing` is also selected.
  - `slate-pages.patch` restyles 20 existing dashboard files with Slate tokens: basic chat, console log, MITM, profile, proxy pools, pxpipe, skills, token saver, translator, the media-provider list/detail/combo/web screens and their example cards, and the usage `ProviderTopology`, `UsageChart`, and `UsageTable` components. Its usage hunks build on `usage-ui.patch`; the existing profile commented block is preserved.
  - `slate-shared.patch` restyles shared surfaces with Slate tokens: the footer, `AuthLayout`, modal wrappers, changelog/embedding/pricing/OAuth/credential/promo modals, request logger, usage stats, and the dashboard CLI-tool cards. It replaces the remaining raw palette classes in `src/shared/constants/models.js` with theme tokens, deletes `src/shared/constants/colors.js`, and drops its re-export from `src/shared/constants/index.js`. The updater guard, shell, and slot mounts stay intact.
  - `slate-brand.patch` restyles the public landing page and its components with theme tokens (no legacy palette classes or raw hex/blob classes), the login and `/callback` screens, the favicon and 192/512 app icons, and the PWA manifest and layout theme colors. Login handlers and callback relay/allowlist logic are unchanged; the theme import replacement from `slate-console.patch` is preserved.
- `--routing` is independent of `--theme`, `--components`, `--usage`, `--quotas`, `--slots`, `--shell`, and `--pages` and copies no files. After any selected UI or `--pages` patches, it applies in order `extensions/routing-alias.patch`, `extensions/routing-openrouter.patch`, `extensions/routing-picker.patch`, and `extensions/routing-translation.patch`:
  - `routing-alias.patch` resolves provider aliases to canonical ids before capability lookups in `open-sse/services/capacityAdapter.js` and `open-sse/services/combo.js`, and reports model capabilities under the canonical provider id in `src/app/api/v1/models/route.js`. It adds `tests/unit/capacity-adapter-alias.test.js`.
  - `routing-openrouter.patch` adds per-model OpenRouter upstream pinning: settings plumbing and validation for `openrouterModelProviders` (trimmed, empty by default), forwarding the selected provider into `handleChatCore`, and `applyOpenRouterProviderSelection` in `open-sse/services/provider.js` to restrict the request with `provider.only` while preserving other provider options. It adds `tests/unit/openrouter-provider-routing.test.js`.
  - `routing-picker.patch` adds a per-model "OpenRouter provider" control on the OpenRouter provider detail page (`src/app/(dashboard)/dashboard/providers/[id]/page.js`), saving through `/api/settings`. It uses existing upstream theme tokens and needs no UI flag.
  - `routing-translation.patch` puts injected system prompts for Responses requests into `instructions` (including `input[]`-only bodies), repairs a trailing assistant tool call that lacks a following tool result before translation, and runs that repair from `open-sse/translator/index.js`. It adds `tests/unit/ponytail-responses-format.test.js` and `tests/unit/tool-call-repair.test.js`.
- `--oauth` is independent of `--theme`, `--components`, `--usage`, `--quotas`, `--slots`, `--shell`, `--pages`, `--routing`, and `--embeddings` and copies no files. After any selected routing patches, it applies `extensions/oauth.patch` to restore OAuth callback robustness: the generic `OAuthService` redirect uses IPv4 loopback `http://127.0.0.1:<port>/callback`, and its wait loop clears the interval and timeout, stops the spinner, and closes the callback server in `finally` on success, error, or timeout. The local OAuth success page and shared Codex result page in `src/lib/oauth/utils/server.js` use light and dark palettes. State validation, the loopback-origin guard, and HTML escaping are preserved. Provider-specific OAuth services and the Xiaomi page are untouched.
- `--embeddings` is independent of `--theme`, `--components`, `--usage`, `--quotas`, `--slots`, `--shell`, `--pages`, `--routing`, and `--oauth` and copies no files. It applies `extensions/embeddings.patch` for experimental, opt-in LLM-backed pseudo-embeddings, default off: `open-sse/config/llmEmbeddings.js` defines the virtual `9router/embedding` model and its env-driven settings, `open-sse/handlers/llmEmbeddings.js` implements the handler, and `src/sse/handlers/embeddings.js` intercepts only explicit `9router/embedding` model ids after the existing API-key auth gate, checks restricted-key access against the resolved backing chat model, and leaves native `/v1/embeddings` providers untouched. `/v1/models` and `/v1/models/info` list the virtual model only when `NINEROUTER_LLM_EMBEDDING_MODEL` is set; explicit `9router/embedding/<backing-model>` requests are also accepted without that variable. Optional `NINEROUTER_LLM_EMBEDDING_DIMENSION` defaults to 256 (8–2048), `NINEROUTER_LLM_EMBEDDING_MAX_INPUTS` to 16 (1–64), and `NINEROUTER_LLM_EMBEDDING_MAX_INPUT_CHARS` to 12000 (256–100000); `.env.example` documents them commented out. Client-facing backing-model failures are generic, and logs omit exception and provider details. The patch also adds `tests/unit/llmEmbeddings.test.js` and an upstream `README.md` section documenting the opt-in.
- `--test` performs structural patch/staging checks only: unchanged guard markers, identical CSS bytes, staged CSS, the layout import replacement, the wrapper's first at-rule importing globals, component token/behavior markers, usage markers (measured-TPS helper and duration plumbing, opaque API-key identity and aggregation, route redaction and observability settings, usage UI TPS/refresh markers), quota markers (reset-schedule and per-provider aggregation helpers, pooled quota summary, quota table token classes), identical staged slot copy and all slot mount markers, shell/endpoint token and mount markers, pages semantic markers (provider detail/list/combos token classes and availability badge token; usage topology/chart/table and console-log token classes; shared footer, modal, and auth-layout token classes plus removed legacy colors export/constants and tokenized model badges; brand manifest/layout theme colors, landing component import and endpoint copy, and login/callback labels and token classes), routing semantic markers (alias-aware capability lookups and canonical model capability id, OpenRouter selection helper and settings/request plumbing, picker save handler and gated control in both model rows, Responses instruction injection and tool-call repair), OAuth callback markers (IPv4 loopback redirect, `finally` timer/interval/spinner/server cleanup, preserved state validation, loopback-origin guard and escaping, light/dark result pages), embedding markers (virtual model id and handler export, auth-gated dispatch, virtual model listing/info routes, commented-off env settings), production markers (no `next/font/google` Inter, system-ui `--font-inter`, preserved layout imports; `.next-dev` development distDir and standalone output; wrapper free of the duplicate background refresh with the IP guard intact; no added build/start scripts or package.json changes), reverse applicability of every applied patch, and rejection of duplicate applies with the index unchanged. It then force-removes the temporary worktree, even on failure. It makes no live OAuth or embedding requests, does not run the added unit tests, and does not run `next build`.
- Without `--test`, the worktree is kept at the printed `Staging: <dir>` path, including on failure, for diagnosis. Review staged changes with `git diff --cached` there. It has no installed dependencies; install upstream dependencies in it before building or rendering. Remove it from the host root with `git worktree remove --force <dir>` when done.
- A successful run logs `Update guard verified`, plus `Slate-console theme verified`, `Slate components verified`, `Usage data verified`, `Usage details verified`, `Usage UI verified`, `Quota utilities verified`, `Quota pool verified`, `Quota table verified`, `Dashboard slots verified`, `Slate shell verified`, `Slate endpoint verified`, `Slate providers verified`, `Slate pages verified`, `Slate shared verified`, `Slate brand verified`, `Routing alias verified`, `OpenRouter provider pinning verified`, `OpenRouter model picker verified`, `Routing translation verified`, `OAuth callback verified`, and/or `LLM embeddings verified` for the enabled options (in that order; `--shell` logs both shell/endpoint lines, `--pages` logs all four providers/pages/shared/brand lines, `--routing` logs all four routing lines, and `--oauth`/`--embeddings` each log one line). `--production` additionally logs `Production build glue verified` as the final line.

`--theme` alone is a token/style overlay, not a full component restyle; `--components` adds restyling for the shared primitives listed above and requires it; `--usage` adds analytics timing, details, and usage UI patches on top of both; `--quotas` adds the pooled quota/reset preview and quota table restyle on top of theme and components, independently of `--usage`; `--shell` adds restyling for the shell and endpoint surfaces listed above and requires components and slots; `--pages` adds Slate restyling for the provider/combo, remaining dashboard, shared, and public brand surfaces listed above, requires shell, usage, and quotas, and is applied before routing; `--routing` adds alias-aware capability routing, per-model OpenRouter provider pinning with its picker, and Responses/tool-call translation repairs, independently of all UI flags including pages; `--oauth` adds the IPv4 loopback callback redirect, timer/spinner/server cleanup, and light/dark local result pages independently of every other flag; `--embeddings` adds the default-off experimental LLM pseudo-embedding model independently of every other flag; `--production` applies `extensions/production.patch` last (system-ui font stack instead of the Inter download, `.next-dev` dev output isolation, no duplicate wrapper background token refresh) independently of every other flag. Staging does not install, build, deploy, restart a server, commit, or verify runtime visuals; `--test` does not validate styling, live OAuth, embedding behavior, or run `next build`. Use only trusted vanilla revisions. This is not yet a replacement for a customized installation.

Patch context from 9Router is covered by UPSTREAM-LICENSE.
