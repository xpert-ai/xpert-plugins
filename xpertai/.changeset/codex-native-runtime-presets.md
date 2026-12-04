---
'@xpert-ai/plugin-agent-runtimes': patch
---

Add provider-owned native Codex presets with validated model, reasoning effort, and explicit model-size mappings. Consume immutable authorized runtime configuration snapshots and require the Computer runner to advertise support before starting, so native account constraints cannot silently fall back to Model Gateway. Keep Coding options out of generic Assistant, Project, and Pipeline configuration.

Move managed profile declarations into each runtime provider and keep shared profile/process helpers independent of provider catalogs and option schemas. Inject preset configuration only into Codex Computer and validate process receipt ownership against the calling provider.
