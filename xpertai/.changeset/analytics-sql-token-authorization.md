---
'@xpert-ai/plugin-analytics-postgres': minor
'@xpert-ai/plugin-analytics-mysql': minor
'@xpert-ai/plugin-hana': minor
---

Add explicit token-sharing authorization for PostgreSQL, MySQL, Doris, and HANA analytics queries. Validate each provider's binding before using the shared `authorizeDataSourceTokenSharing` SDK helper to require management permission on the exact organization data source.

Include the source connection configuration revision in the authorization result so configuration changes or lost permissions invalidate an existing delegation, while business-row updates remain available to live queries. Keep provider-specific query validation and the shared MySQL/Doris protocol implementation intact.

Requires a matching plugin SDK exposing `authorizeDataSourceTokenSharing` and a platform implementing `DataSourceRuntimeApi.assertManage`. Older hosts without this management contract cannot authorize SQL token sharing.
