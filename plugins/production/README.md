# Production glue

Applies production-oriented host integration: avoids a build-time Google font download, isolates the development output directory, and removes duplicate background token-refresh startup. It also verifies the standalone custom-server and build wiring expected by the staged release.

**Files:** `production.patch`.
**Depends on:** none; staged last so it can verify the integrated layout.
**Install:** included automatically when staging the complete plugin set; rebuild and restart 9Router.
