---
'@xpert-ai/plugin-hana': minor
---

Add explicit token-sharing authorization for HANA analytics queries. Validate the provider's binding before using the shared `authorizeDataSourceTokenSharing` SDK helper to require management permission on the exact organization data source.

Include the source connection configuration revision in the authorization result so configuration changes or lost permissions invalidate an existing delegation, while business-row updates remain available to live queries. Keep HANA-specific query validation intact.

Requires a matching plugin SDK exposing `authorizeDataSourceTokenSharing` and a platform implementing `DataSourceRuntimeApi.assertManage`. Older hosts without this management contract cannot authorize SQL token sharing.
