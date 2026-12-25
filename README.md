# 9Router Extensions

Independent integration tools for [9Router](https://github.com/decolua/9router). Clone into `extensions/` under a trusted 9Router checkout. Requires Git and Node 22+.

## Review fork drift

From the host root, run `node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>` with full commit IDs. The command counts reviewed changes and exits nonzero for edits since review, including untracked non-ignored files. It excludes this nested checkout. Review the reported paths against your feature checklist before advancing either pin. A clean diff does not test behaviour. Nothing is uploaded or written.
## Stage the updater guard

From the host root run `node extensions/stage.mjs 5ae63d22847e07042e235b40e1d926b65e509013 --test` (v0.5.123). Tests patch applicability, guard markers, reversibility and duplicate rejection, then removes the temporary worktree. Omit `--test` to keep the detached worktree for inspection. Review `git diff --cached` there. Use only trusted vanilla revisions. If staging fails outside test mode the printed directory remains for diagnosis. No install, build, deployment or server restart occurs. This is not yet a replacement for a customized installation.

Patch context from 9Router is covered by UPSTREAM-LICENSE.
