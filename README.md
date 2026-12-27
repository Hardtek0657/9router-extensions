# 9Router extensions

Feature integrations for [9Router](https://github.com/decolua/9router). Each feature lives in `plugins/<id>/` with its own manifest and README. Staging includes every plugin automatically.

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

Plugins currently integrate at build time. Rebuild and restart 9Router after staging; they do not hot-load into a running process.

## Plugin docs

Start with [the plugin workflow](plugins/README.md), then open the README inside each `plugins/<id>/` folder for that feature’s behavior and dependencies.

## Review upstream drift

From the host checkout root, compare full upstream and reviewed-fork commit IDs:

```sh
node extensions/audit.mjs <upstream-commit> <reviewed-fork-commit>
```

The audit reports changes since the reviewed fork commit, including untracked non-ignored files. Review them against your feature checklist before changing either pin. A clean diff does not test behavior.

## License

Patch context from 9Router is covered by [UPSTREAM-LICENSE](UPSTREAM-LICENSE).
