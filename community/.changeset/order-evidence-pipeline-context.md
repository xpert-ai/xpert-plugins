---
'@xpert-ai/plugin-order-evidence': patch
---

Adapt Order Evidence to the Project Pipeline context input contract. Pass the order case ID through `context` when starting a pipeline and validate it as a nonempty string in the subject adapter. Requires a host with context-based pipeline startup.
