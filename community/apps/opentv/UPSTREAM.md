# OpenTV upgrade boundary

OpenTV is tracked as an upstream project at [nexu-io/opentv](https://github.com/nexu-io/opentv). The current pinned commit is recorded in [vendor/opentv-upstream.json](vendor/opentv-upstream.json).

## Upgrade procedure

1. Run `pnpm --filter @xpert-ai/plugin-opentv sync:upstream:update` with network access.
2. Review the changed upstream commit and the files listed in the manifest.
3. Update only `src/lib/upstream-adapter.ts` and the domain mapping when OpenTV changes a contract.
4. Run `pnpm --filter @xpert-ai/plugin-opentv typecheck`, `build`, and `remote:check`.
5. Keep Xpert entities, Tool Provider methods, view provider, and Assistant DSL independent from upstream source layout.

The sync script checks the pinned commit and the selected source paths. It does not copy the OpenTV repository into this plugin. This keeps the integration surface small and makes an upstream upgrade a reviewable contract update.

## Allowed adapter surface

- Project and canvas shape mapping
- Asset and execution job status mapping
- OpenTV tool names and input/output schemas
- Upstream provenance and commit metadata

The Xpert host remains responsible for tenant scope, persistence, authorization, model calls, and Assistant execution.
