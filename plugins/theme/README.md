# Dashboard UI

Adds the Slate console stylesheet as an overlay on the existing global stylesheet, then switches the app layout to load it. It also adds dashboard mount points in the sidebar, header, and endpoint tools area so bundled UI contributions can appear there. These slots render nothing unless a component is registered. Together, these are shared dashboard UI infrastructure used by the styling bundles and Account Routing.

**Files:** `slate-console.css`, `slate-console.patch`, `DashboardSlot.js`, `dashboard-slots.patch`.
**Depends on:** none.
**Install:** included automatically when staging the complete plugin set; rebuild and restart 9Router.
