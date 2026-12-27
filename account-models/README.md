# Account routing

Stage with `--account-models` (includes `--slots`), then build and launch. Open **Account routing** at `/dashboard/account-models` locally. Rules are per connection, saved in the existing database, and apply to subsequent model selections. They narrow eligibility; they do not override provider limits, disabled accounts or existing model restrictions.

For six Codex accounts, select two and assign `*astra*`, then select the other four and assign `*luna*`. Review and save. Unrestricted accounts, including new ones, can still serve either family. A blocked account serves neither. Rules match resolved IDs without the provider prefix, case-insensitively; only `*` is special. A configured combo may still try another model.

This controls model routing, not provider diagnostics, credential refresh, web searches or video status polling. Removing the extension stops enforcement; it does not delete saved rules.
