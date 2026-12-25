# 9Router Extensions

Independent integration tools for [9Router](https://github.com/decolua/9router). Clone into `extensions/` under a trusted 9Router checkout. Requires Git and Node 22+.

## Review fork drift

From the host root, run `node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>` with full commit IDs. The command counts reviewed changes and exits nonzero for edits since review, including untracked non-ignored files. It excludes this nested checkout. Review the reported paths against your feature checklist before advancing either pin. A clean diff does not test behaviour. Nothing is uploaded or written.

## Stage the updater guard, theme, components, slots, and shell

From the host root, pass a full 40-character upstream commit hash. `--test`, `--theme`, `--components`, `--slots`, and `--shell` may appear in any order after it, each at most once; unknown or duplicate flags fail. `--components` requires `--theme`, and `--shell` requires both `--components` and `--slots` (and therefore `--theme`); missing requirements are rejected before any worktree is created. `--shell` does not imply any other flag. Requested patches and copies are applied to the index of a detached temporary worktree.

```sh
# Guard only (the default), then verify and remove the worktree
node extensions/stage.mjs <upstream-commit> --test

# Guard plus the optional theme, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --test

# Guard, theme, and component primitives, kept for inspection
node extensions/stage.mjs <upstream-commit> --theme --components

# Guard, theme, components, and default-empty slot mounts, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --slots --test

# Slots alone, independent of the theme, kept for inspection
node extensions/stage.mjs <upstream-commit> --slots

# Guard, theme, components, slots, and dashboard shell plus endpoint surfaces, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --slots --shell --test

# The same full stack, kept for inspection
node extensions/stage.mjs <upstream-commit> --theme --components --slots --shell
```

- `--theme` copies `extensions/slate-console.css` unchanged to `src/app/slate-console.css`, stages it, and applies `extensions/slate-console.patch` to replace `import "./globals.css";` with `import "./slate-console.css";` in `src/app/layout.js`. Upstream `src/app/globals.css` stays untouched. `extensions/slate-console.css` must exist and its first at-rule must be `@import './globals.css';` (single or double quotes), followed by the overlay rules.
- `--components` requires `--theme` and applies `extensions/slate-components.patch` to restyle 12 existing shared UI primitives (Avatar, Badge, Button, Card, Drawer, Input, Loading, Modal, SegmentedControl, Select, Toggle, Tooltip) using the theme's tokens and global focus styling. It copies no files, adds no CSS entry or import, and leaves other components unchanged. Without `--components`, shared components stay upstream.
- `--slots` is independent of `--theme` and `--components`. It copies `extensions/DashboardSlot.js` unchanged and exclusively to `src/shared/components/DashboardSlot.js`, stages it, and applies `extensions/dashboard-slots.patch` to add `<DashboardSlot name="header.actions" />` in `src/shared/components/Header.js` and `<DashboardSlot name="sidebar.navigation" onClose={onClose} />` at the end of the sidebar navigation in `src/shared/components/Sidebar.js`. The shipped `DashboardSlot.js` has a static, empty registry for `sidebar.navigation`, `header.actions`, and `endpoint.tools`, so staging it unmodified adds no DOM. `--slots` itself mounts only the sidebar and header slots; the `endpoint.tools` mount is added by `--shell`. Register your own client components by editing the staged `src/shared/components/DashboardSlot.js` (or `extensions/DashboardSlot.js` before staging); static imports and registry entries are user customization, not supplied by this extension. The host working tree is not modified.
- `--shell` requires `--components` and `--slots` and copies no files. After the slot mounts, it applies `extensions/slate-shell.patch` to restyle the dashboard shell (`Sidebar.js`, `Header.js`, `HeaderMenu.js`, `LanguageSwitcher.js`, and `layouts/DashboardLayout.js`) with theme tokens while preserving the updater guard, the 9Remote link, and both existing slot mounts. It then applies `extensions/slate-endpoint.patch` to restyle `EndpointPageClient.js` and its `EndpointRow`, `SecurityWarning`, `StatusAlert`, and `Tooltip` components with theme tokens, and to mount `<DashboardSlot name="endpoint.tools" />` with no props after the tunnel/dashboard-access card and before the API Keys card. That slot is empty unless you register your own static components as described above; no tool components are supplied. The endpoint keeps its upstream `machineId` prop.
- `--test` performs structural patch/staging checks only: unchanged guard markers, identical CSS bytes, staged CSS, the layout import replacement, the wrapper's first at-rule importing globals, component token/behavior markers, identical staged slot copy and all slot mount markers, shell/endpoint token and mount markers, reverse applicability of every applied patch, and rejection of duplicate applies with the index unchanged. It then force-removes the temporary worktree, even on failure.
- Without `--test`, the worktree is kept at the printed `Staging: <dir>` path, including on failure, for diagnosis. Review staged changes with `git diff --cached` there. It has no installed dependencies; install upstream dependencies in it before building or rendering. Remove it from the host root with `git worktree remove --force <dir>` when done.
- A successful run logs `Update guard verified`, plus `Slate-console theme verified`, `Slate components verified`, `Dashboard slots verified`, `Slate shell verified`, and/or `Slate endpoint verified` for the enabled options (`--shell` logs both of the last two, in that order).

`--theme` alone is a token/style overlay, not a full component restyle; `--components` adds restyling for the shared primitives listed above and requires it; `--shell` adds restyling for the shell and endpoint surfaces listed above and requires both. Staging does not install, build, deploy, restart a server, commit, or verify runtime visuals; `--test` does not validate styling or runtime behavior. Use only trusted vanilla revisions. This is not yet a replacement for a customized installation.

Patch context from 9Router is covered by UPSTREAM-LICENSE.
