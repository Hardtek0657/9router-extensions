# Update guard

Marks the staged build as customized and disables the in-app updater path so it cannot overwrite the locally integrated plugin build with an upstream update.

**Files:** `update-guard.patch`.
**Depends on:** none; required for every staged plugin set.
**Install:** always included automatically. Review upstream changes and restage/rebuild to update the customized installation.
