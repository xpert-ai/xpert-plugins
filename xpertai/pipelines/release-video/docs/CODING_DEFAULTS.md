# Provider-owned Coding presets

Release Video selects a named Codex runtime preset through its middleware configuration. Xpert.options, Project settings and Pipeline definitions/stages/bindings do not contain Coding defaults. The Computer executor does not query Assistant configuration.

The unified Assistant template contains this ordinary plugin middleware node:

```json
{
  "provider": "ReleaseVideoMiddleware",
  "options": {
    "runtime": { "provider": "codex-computer", "reference": "managed-codex-native" }
  }
}
```

`managed-codex-native` is the Agent Runtimes provider's built-in preset: existing native authentication, `high` effort recommendation, and no forced model. The same Assistant handles requirements and stage execution; only its provider-owned middleware selects this preset.

For a different model size recommendation, configure a named preset in the Agent Runtimes plugin, then change the middleware's `runtime.reference` to that preset. Example (replace the model placeholder with an available ID from the native account catalog):

```json
{
  "codexPresets": [{
    "reference": "codex-native-large",
    "version": "1",
    "title": "Native Codex large model",
    "options": {
      "type": "codex",
      "version": 1,
      "authentication": "native",
      "modelSize": "large",
      "modelSizeMap": { "large": "<available-model-id>" },
      "reasoningEffort": "high"
    }
  }]
}
```

The provider validates this strict contract. It accepts no token, command, arbitrary CLI argument, identity or permission field. Use `model` or `modelSize`, not both. Size tiers are explicit mappings, never inferred from model names. Provider preset configuration is administrator-owned; an Agent tool cannot override it. The provider determines the CLI, so there is no duplicate `cli` field.

`release_video_context` first validates the assigned operation and then resolves the configured preset through the host's scoped runtime API. It returns `runtime.bindingId`, provider, reference and revision. Both implementation and independent review use that binding. A missing/denied preset fails; it never selects a replacement or starts a process. General Project dispatch continues to require an explicit binding.

The host copies the preset's opaque configuration into `AgentTarget.configuration.providerOptions`. Canonical configuration content participates in binding identity, so changed options create a new binding; reordering JSON keys does not. Each accepted dispatch and invocation retain the resolved target snapshot. The provider and Pro Computer validate the Codex wire format; generic orchestration only transports it. Disabling a preset remains an authorization fence across its revisions.

At process startup, the Computer reads the stored invocation target. Per-field model/effort precedence is saved native account preference, preset recommendation, CLI catalog default. The requested preset snapshot is fixed at dispatch; the effective account/model catalog is checked at process startup and recorded in the private Computer receipt. Recovery retains that process and receipt. No account config or credentials are changed. A native preset on a platform connection fails before Model Gateway credential issuance.

This source candidate requires the accompanying host support for managed-profile configuration snapshots. The runner also advertises the option wire versions it enforces (`providerConfigurationVersions`); the provider rejects an unsupported host before process or credential creation. Older hosts cannot execute the new native preset without its required provider options and enforcement support; legacy unconfigured runtime presets remain available. Use Agent Runtimes 0.4.1 or later with the required host support. Read the installed plugin and template versions from their release receipts. Deployment and business acceptance are separate checks; historical acceptance receipts apply only to their recorded candidates.
