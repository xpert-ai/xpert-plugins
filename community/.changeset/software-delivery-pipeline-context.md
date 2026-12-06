---
'@community/apps-software-delivery': patch
---

Adapt Software Delivery to the Project Pipeline context input contract. Pass the requirement ID through `context` when starting a pipeline and validate it as a nonempty string in the subject adapter. Requires a host with context-based pipeline startup.
