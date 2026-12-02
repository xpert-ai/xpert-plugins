# Provider-owned Coding configuration

## Boundary

Remove Coding configuration from Xpert.options, Assistant DSL validation, Project/Pipeline inputs, and the generic execution receipt. Templates reference a runtime provider preset through plugin middleware options. Agent Runtimes owns named Codex Computer presets and validates their model, modelSize mapping, effort and native authentication constraint. The existing managed-runtime binding mechanism carries the provider configuration as an opaque snapshot; generic host orchestration does not interpret Coding fields.

## Implementation

1. Extend managed runtime profiles with optional provider configuration. Clone it into target.configuration.providerOptions; include its canonical content in binding identity/reuse. New configuration creates a new target; accepted tasks retain their original target snapshot. Keep existing authorization and explicit binding selection. The existing runner capability declares supported provider-option wire versions; the provider rejects unsupported execution hosts before launch.
2. Agent Runtimes supplies a native Codex preset and optional administrator-defined named Codex presets. Each preset has a reference/version and a strict, credential-free Codex configuration. The provider validates snapshot shape; recovery does not reread current preset options.
3. Release Video middleware accepts a provider/preset reference in its template configuration. Its stage-context tool resolves the authorized target and returns the binding reference for implementation and review. It does not start CLI work or modify generic Project/Pipeline schemas.
4. Pro Computer reads only invocation.request.target.configuration.providerOptions for Codex configuration. It validates the native catalog, applies account preferences before preset recommendations, records the effective choice in its private Computer receipt, and never queries Assistant options.
5. Test configuration identity and immutability, dispatch/replay, old targets without provider options, strict provider parsing, native/account/model precedence, release-video context resolution and plugin loading. Stage shared generic plumbing in xpert; keep Pro and plugin batches separate pending review. Do not commit or deploy.

## Delivery status

Source revision implemented and under review. Previous Assistant-only implementation and live receipts are superseded for this design. Real deployment and end-to-end acceptance are separate, pending release steps.
