# 9Router Extensions

Independent integration tools for [9Router](https://github.com/decolua/9router). Clone into `extensions/` under a trusted 9Router checkout. Requires Git and Node 22+.

## Review fork drift

From the host root, run `node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>` with full commit IDs. The command counts reviewed changes and exits nonzero for edits since review, including untracked non-ignored files. It excludes this nested checkout. Review the reported paths against your feature checklist before advancing either pin. A clean diff does not test behaviour. Nothing is uploaded or written.
## Stage the updater guard and theme

From the host root, pass a full 40-character upstream commit hash. `--test` and `--theme` may appear in either order, each at most once; unknown or duplicate flags fail. Both patches are applied to the index of a detached temporary worktree.

```sh
# Guard only (the default), then verify and remove the worktree
node extensions/stage.mjs <upstream-commit> --test

# Guard plus the optional theme, verified, then removed
node extensions/stage.mjs <upstream-commit> --theme --test

# Guard plus theme, kept for inspection
node extensions/stage.mjs <upstream-commit> --theme
```

- `--theme` copies `extensions/slate-console.css` unchanged to `src/app/slate-console.css`, stages it, and applies `extensions/slate-console.patch` to replace `import "./globals.css";` with `import "./slate-console.css";` in `src/app/layout.js`. Upstream `src/app/globals.css` stays untouched. `extensions/slate-console.css` must exist and its first at-rule must be `@import './globals.css';` (single or double quotes), followed by the overlay rules.
- `--test` performs structural patch/staging checks only: unchanged guard markers, identical CSS bytes, staged CSS, the layout import replacement, the wrapper's first at-rule importing globals, reverse applicability of both patches, and rejection of duplicate applies with the index unchanged. It then force-removes the temporary worktree, even on failure.
- Without `--test`, the worktree is kept at the printed `Staging: <dir>` path, including on failure, for diagnosis. Review staged changes with `git diff --cached` there.

The theme is a token/style overlay only, not a full component restyle. Staging does not install, build, deploy, restart a server, commit, or verify runtime visuals; `--test` does not validate styling. Use only trusted vanilla revisions. This is not yet a replacement for a customized installation.

Patch context from 9Router is covered by UPSTREAM-LICENSE.
