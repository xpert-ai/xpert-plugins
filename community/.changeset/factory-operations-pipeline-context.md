---
'@xpert-ai/plugin-factory-operations': patch
---

Adapt Factory Operations to the Project Pipeline context input contract. Pass the factory case ID through `context` when starting a pipeline and validate it as a nonempty string in the subject adapter. Requires a host with context-based pipeline startup.
