# Account Routing

Adds a dashboard page and API for assigning model-ID matching rules to provider accounts. Rules are saved per connection in the existing database and narrow eligibility for later model selections; they do not override provider limits, disabled accounts, or existing model restrictions.

For six Codex accounts, select two and assign `*astra*`, then select the other four and assign `*luna*`. Review and save. Unrestricted accounts, including new ones, can still serve either family. A blocked account serves neither. Rules match resolved IDs without the provider prefix, case-insensitively; only `*` is special. A configured combo may still try another model.

This controls model routing, not provider diagnostics, credential refresh, web searches, or video status polling. Removing the plugin stops enforcement; it does not delete saved rules.

**Files:** `page.js` (dashboard UI), `route.js` (API), `matches.js` (rule matching), `account-models.patch` (host integration).
**Depends on:** `slate-dashboard-ui` for the dashboard sidebar mount point.
**Install:** included automatically when staging the complete plugin set. Build and restart 9Router after staging.
