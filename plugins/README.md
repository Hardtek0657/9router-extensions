# 9Router feature plugins

Each integration bundle is kept in its own folder with a `plugin.json` manifest and its implementation assets. A folder can group related patches that ship together, rather than representing a distinct user-facing feature. The manifest records the stable id, files, and dependencies. `stage.mjs` discovers every folder under `plugins/`, validates the manifests, and includes the whole set automatically; do not pass per-feature flags.

From the 9Router checkout root, stage a fresh install from a pinned upstream commit:

```sh
node extensions/stage.mjs <upstream-commit>
```

This creates a detached worktree containing every plugin integration. Build and package that worktree, then deploy, activate, and launch the resulting release using the workflow in `extensions/README.md`. Verify the full plugin set without keeping the temporary worktree:

```sh
node extensions/stage.mjs <upstream-commit> --test
```

These plugins currently integrate at build time: Next.js compiles their patches and source into the application. They are not hot-loaded into a running process; after updating a plugin, rebuild and restart the app. New feature work should be added as a new folder and manifest, then wired into the stage order with its own verification.
