---
'@xpert-ai/plugin-ev-motor-lifecycle': patch
---

Adapt EV Motor Lifecycle to the Project Pipeline context input contract. Pass the motor case ID through `context` when starting a pipeline and validate it as a nonempty string in the subject adapter. Requires a host with context-based pipeline startup.
