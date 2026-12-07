---
'@xpert-ai/plugin-material-identity-governance': patch
---

Adapt Material Identity Governance to the Project Pipeline context input contract. Pass the material case ID through `context` when starting a pipeline and validate it as a nonempty string in the subject adapter. Requires a host with context-based pipeline startup.
