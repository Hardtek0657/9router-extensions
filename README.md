# 9Router extensions

Feature integrations for [9Router](https://github.com/decolua/9router). Related integrations live together under `plugins/<id>/` with a manifest and README. A bundle can group patches that ship together, rather than represent a separate user-facing feature. Staging discovers every bundle, validates its manifest and dependencies, and includes the complete set automatically. There are no per-feature flags.

Requires Git and Node.js 22 or newer. Clone this repository into `extensions/` under a trusted 9Router checkout.

## Fresh install

From the 9Router checkout root, use a full upstream commit ID:

```sh
node extensions/stage.mjs <upstream-commit>
```

The command creates a detached worktree with the complete plugin set. Build and package that worktree, then deploy, activate, and launch the release. The [Windows release preview guide](docs/release-preview.md) has the full sequence. To check the full set and remove the temporary worktree:

```sh
node extensions/stage.mjs <upstream-commit> --test
```

Plugins currently integrate at build time: Next.js compiles their patches and source into the application. They do not hot-load into a running process, so rebuild and restart 9Router after staging.

## Plugin docs

Each `plugins/<id>/` folder has a `plugin.json` manifest listing its files and dependencies and a `README.md` describing the bundle. Add new work to the appropriate related bundle when it ships together; create a new folder and manifest for a distinct integration, then wire it into staging and verification.

## Review upstream drift

From the host checkout root, compare full upstream and reviewed-fork commit IDs:

```sh
node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>
```

The audit reports changes since the reviewed fork commit, including untracked non-ignored files. Review them against your feature checklist before changing either pin. A clean diff does not test behavior.

## License

Patch context from 9Router is covered by [UPSTREAM-LICENSE](UPSTREAM-LICENSE).
