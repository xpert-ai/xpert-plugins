---
'@xpert-ai/plugin-analytics-files': minor
---

Add explicit token-sharing authorization for project-backed file datasets. Creating and maintaining a delegation requires management access to the source Project; ordinary query or group-view access does not authorize external disclosure. Recheck source authorization through the platform so account shares retain their existing viewer-permission behavior.

Requires matching Xpert platform and plugin SDK support for Analytics token delegation and source-Project access checks.
