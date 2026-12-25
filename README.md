# 9Router Extensions

Independent integration tools for [9Router](https://github.com/decolua/9router). Clone into `extensions/` under a trusted 9Router checkout. Requires Git and Node 22+.

## Review fork drift

From the host root, run `node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>` with full commit IDs. The command counts reviewed changes and exits nonzero for edits since review, including untracked non-ignored files. It excludes this nested checkout. Review the reported paths against your feature checklist before advancing either pin. A clean diff does not test behaviour. Nothing is uploaded or written.

## Stage the updater guard, theme, components, usage analytics, quotas, slots, shell, and routing

From the host root, pass a full 40-character upstream commit hash. `--test`, `--theme`, `--components`, `--usage`, `--quotas`, `--slots`, `--shell`, and `--routing` may appear in any order after it, each at most once; unknown or duplicate flags fail. `--components` requires `--theme`, `--usage` requires both `--theme` and `--components`, `--quotas` requires both `--theme` and `--components` but not `--usage`, and `--shell` requires both `--components` and `--slots` (and therefore `--theme`); missing requirements are rejected before any worktree is created. `--routing` has no requirements and is independent of every UI flag. No flag implies another. Requested patches and copies are applied to the index of a detached temporary worktree.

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

# Routing patches alone, verified, then removed
node extensions/stage.mjs <upstream-commit> --routing --test

# Routing alongside the full dashboard stack, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --usage --quotas --slots --shell --routing --test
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
- `--routing` is independent of `--theme`, `--components`, `--usage`, `--quotas`, `--slots`, and `--shell` and copies no files. After any selected UI patches, it applies in order `extensions/routing-alias.patch`, `extensions/routing-openrouter.patch`, `extensions/routing-picker.patch`, and `extensions/routing-translation.patch`:
  - `routing-alias.patch` resolves provider aliases to canonical ids before capability lookups in `open-sse/services/capacityAdapter.js` and `open-sse/services/combo.js`, and reports model capabilities under the canonical provider id in `src/app/api/v1/models/route.js`. It adds `tests/unit/capacity-adapter-alias.test.js`.
  - `routing-openrouter.patch` adds per-model OpenRouter upstream pinning: settings plumbing and validation for `openrouterModelProviders` (trimmed, empty by default), forwarding the selected provider into `handleChatCore`, and `applyOpenRouterProviderSelection` in `open-sse/services/provider.js` to restrict the request with `provider.only` while preserving other provider options. It adds `tests/unit/openrouter-provider-routing.test.js`.
  - `routing-picker.patch` adds a per-model "OpenRouter provider" control on the OpenRouter provider detail page (`src/app/(dashboard)/dashboard/providers/[id]/page.js`), saving through `/api/settings`. It uses existing upstream theme tokens and needs no UI flag.
  - `routing-translation.patch` puts injected system prompts for Responses requests into `instructions` (including `input[]`-only bodies), repairs a trailing assistant tool call that lacks a following tool result before translation, and runs that repair from `open-sse/translator/index.js`. It adds `tests/unit/ponytail-responses-format.test.js` and `tests/unit/tool-call-repair.test.js`.
- `--test` performs structural patch/staging checks only: unchanged guard markers, identical CSS bytes, staged CSS, the layout import replacement, the wrapper's first at-rule importing globals, component token/behavior markers, usage markers (measured-TPS helper and duration plumbing, opaque API-key identity and aggregation, route redaction and observability settings, usage UI TPS/refresh markers), quota markers (reset-schedule and per-provider aggregation helpers, pooled quota summary, quota table token classes), identical staged slot copy and all slot mount markers, shell/endpoint token and mount markers, routing semantic markers (alias-aware capability lookups and canonical model capability id, OpenRouter selection helper and settings/request plumbing, picker save handler and gated control in both model rows, Responses instruction injection and tool-call repair), reverse applicability of every applied patch, and rejection of duplicate applies with the index unchanged. It then force-removes the temporary worktree, even on failure.
- Without `--test`, the worktree is kept at the printed `Staging: <dir>` path, including on failure, for diagnosis. Review staged changes with `git diff --cached` there. It has no installed dependencies; install upstream dependencies in it before building or rendering. Remove it from the host root with `git worktree remove --force <dir>` when done.
- A successful run logs `Update guard verified`, plus `Slate-console theme verified`, `Slate components verified`, `Usage data verified`, `Usage details verified`, `Usage UI verified`, `Quota utilities verified`, `Quota pool verified`, `Quota table verified`, `Dashboard slots verified`, `Slate shell verified`, `Slate endpoint verified`, and/or `Routing alias verified`, `OpenRouter provider pinning verified`, `OpenRouter model picker verified`, `Routing translation verified` for the enabled options (in that order; `--shell` logs both shell/endpoint lines and `--routing` logs all four routing lines).

`--theme` alone is a token/style overlay, not a full component restyle; `--components` adds restyling for the shared primitives listed above and requires it; `--usage` adds analytics timing, details, and usage UI patches on top of both; `--quotas` adds the pooled quota/reset preview and quota table restyle on top of theme and components, independently of `--usage`; `--shell` adds restyling for the shell and endpoint surfaces listed above and requires components and slots; `--routing` adds alias-aware capability routing, per-model OpenRouter provider pinning with its picker, and Responses/tool-call translation repairs, independently of all UI flags. Staging does not install, build, deploy, restart a server, commit, or verify runtime visuals; `--test` does not validate styling or runtime behavior. Use only trusted vanilla revisions. This is not yet a replacement for a customized installation.

Patch context from 9Router is covered by UPSTREAM-LICENSE.
