# 9Router Extensions

Independent integration tools for [9Router](https://github.com/decolua/9router). Clone into `extensions/` under a trusted 9Router checkout. Requires Git and Node 22+.

## Review fork drift

From the host root, run `node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>` with full commit IDs. The command counts reviewed changes and exits nonzero for edits since review, including untracked non-ignored files. It excludes this nested checkout. Review the reported paths against your feature checklist before advancing either pin. A clean diff does not test behaviour. Nothing is uploaded or written.
## Stage the updater guard, theme, components, and slots

From the host root, pass a full 40-character upstream commit hash. `--test`, `--theme`, `--components`, and `--slots` may appear in any order after it, each at most once; unknown or duplicate flags fail. `--components` requires `--theme` and is rejected before any worktree is created. Requested patches and copies are applied to the index of a detached temporary worktree.

```sh
# Guard only (the default), then verify and remove the worktree
node extensions/stage.mjs <upstream-commit> --test

# Guard plus the optional theme, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --test

# Guard, theme, and component primitives, kept for inspection
node extensions/stage.mjs <upstream-commit> --theme --components

# Guard, theme, components, and empty slot mounts, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --components --slots --test

# Slots alone, independent of the theme, kept for inspection
node extensions/stage.mjs <upstream-commit> --slots
```

- `--theme` copies `extensions/slate-console.css` unchanged to `src/app/slate-console.css`, stages it, and applies `extensions/slate-console.patch` to replace `import "./globals.css";` with `import "./slate-console.css";` in `src/app/layout.js`. Upstream `src/app/globals.css` stays untouched. `extensions/slate-console.css` must exist and its first at-rule must be `@import './globals.css';` (single or double quotes), followed by the overlay rules.
- `--components` requires `--theme` and applies `extensions/slate-components.patch` to restyle 12 existing shared UI primitives (Avatar, Badge, Button, Card, Drawer, Input, Loading, Modal, SegmentedControl, Select, Toggle, Tooltip) using the theme's tokens and global focus styling. It copies no files, adds no CSS entry or import, and leaves other components unchanged. The patch expects `extensions/slate-components.patch` in place; without `--components`, shared components stay upstream.
- `--slots` is independent of `--theme` and `--components`. It copies `extensions/DashboardSlot.js` unchanged and exclusively to `src/shared/components/DashboardSlot.js`, stages it, and applies `extensions/dashboard-slots.patch` to add `<DashboardSlot name="header.actions" />` in `src/shared/components/Header.js` and `<DashboardSlot name="sidebar.navigation" onClose={onClose} />` at the end of the sidebar navigation in `src/shared/components/Sidebar.js`. The shipped `DashboardSlot.js` has a static, empty registry for both slots, so staging it unmodified adds no DOM. Register your own client components by editing the staged `src/shared/components/DashboardSlot.js` (or `extensions/DashboardSlot.js` before staging); static imports and registry entries are user customization, not supplied by this extension. The host working tree is not modified.
- `--test` performs structural patch/staging checks only: unchanged guard markers, identical CSS bytes, staged CSS, the layout import replacement, the wrapper's first at-rule importing globals, component token/behavior markers, identical staged slot copy and mount markers, reverse applicability of every applied patch, and rejection of duplicate applies with the index unchanged. It then force-removes the temporary worktree, even on failure.
- Without `--test`, the worktree is kept at the printed `Staging: <dir>` path, including on failure, for diagnosis. Review staged changes with `git diff --cached` there. It has no installed dependencies; install upstream dependencies in it before building or rendering. Remove it from the host root with `git worktree remove --force <dir>` when done (or `git worktree remove -f <dir>` on Git versions without the long form).
- A successful `--test` run logs `Update guard verified`, plus `Slate-console theme verified`, `Slate components verified`, and/or `Dashboard slots verified` for the enabled options.

`--theme` alone is a token/style overlay, not a full component restyle; `--components` adds restyling for the shared primitives listed above and requires it. Staging does not install, build, deploy, restart a server, commit, or verify runtime visuals; `--test` does not validate styling or runtime behavior. Use only trusted vanilla revisions. This is not yet a replacement for a customized installation.

Patch context from 9Router is covered by UPSTREAM-LICENSE.
