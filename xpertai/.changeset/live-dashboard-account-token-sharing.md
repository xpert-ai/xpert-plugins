---
'@xpert-ai/plugin-live-dashboard': minor
---

Add organization and specific-account sharing with recipient search, expiry controls, and clear active-link policies. Account shares continue to query with each viewer's own data permissions. Keep authorized dashboards open after data-query failures, with partial results or a recoverable data-unavailable state.

Add explicit, fixed-version token authorization for live queries without account login, including scope confirmation, expiry or no expiry, token replacement, and revocation. Show the persisted authorization after creation and reopening, and require fresh consent for replacement. Token holders can use only approved queries and published filters; sharing does not grant editing or arbitrary source access.

Move standard-dashboard filters into the header and simplify the viewer menu. Preserve filters during refresh and auto-refresh, and support Enter without relaxing the iframe sandbox. Use the shared secure browser UUID helper for remote-view requests in embedded contexts where native `crypto.randomUUID` is unavailable.

Requires matching Xpert platform, Contracts, and plugin SDK support for recipient lookup, token delegation, and the `@xpert-ai/plugin-sdk/browser` entry. Token sharing also requires explicit authorization support from every source provider used by the published dashboard.
