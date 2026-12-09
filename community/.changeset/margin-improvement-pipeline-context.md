---
'@xpert-ai/plugin-margin-improvement': patch
---

Adapt Margin Improvement to the Project Pipeline context input contract. Pass the margin case ID through `context` when starting a pipeline and validate it as a nonempty string in the subject adapter. Requires a host with context-based pipeline startup.
