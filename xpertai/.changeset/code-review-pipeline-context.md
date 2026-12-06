---
'@xpert-ai/plugin-code-review': patch
---

Adapt Code Review to the Project Pipeline context input contract. Pass the review binding ID through `context` when starting a pipeline and validate it as a nonempty string in both repository and local snapshot subject adapters. Requires a host with context-based pipeline startup.
