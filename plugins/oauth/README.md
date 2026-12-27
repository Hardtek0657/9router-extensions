# OAuth callback fixes

Hardens and cleans up the local OAuth callback flow: uses an IPv4 loopback redirect, checks callback state, clears timers and spinner/server resources, and provides readable light/dark local result pages.

**Files:** `oauth.patch`.
**Depends on:** none.
**Install:** included automatically when staging the complete plugin set; rebuild and restart 9Router.
