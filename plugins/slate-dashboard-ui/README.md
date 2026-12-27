# Slate Dashboard UI

Applies one coordinated Slate redesign across the dashboard shell, shared controls, provider and combo pages, usage surfaces, and public brand/login/callback pages. It also adds empty sidebar, header, and endpoint mount points used by bundled UI contributions such as Account Routing. These are source patches compiled into the app at build time, not runtime theme switches.

**Files:** Slate stylesheet and layout integration, shared component styling, dashboard slots, shell and endpoint styling, provider/page/shared/brand patches.
**Depends on:** none. Account Routing uses the sidebar mount point supplied here.
**Install:** included automatically when staging the complete plugin set; rebuild and restart 9Router.
