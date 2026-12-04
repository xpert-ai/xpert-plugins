# Coding defaults acceptance — 2026-12-01

This is the historical receipt for the candidate identified below. Current source removes all Xpert.options, Project/Pipeline and dispatch Coding defaults. Templates now reference provider-owned runtime presets, whose configuration is pinned in authorized targets. This revised source has not been deployed or live-accepted; the following records describe only the historical candidate.

## Delivered candidate

- Plugin: `@xpert-ai/pipeline-release-video@0.0.4`.
- Accepted archive SHA-256: `6a50f0140a183cb92e0cc4a3b60bd8961f1747847c9ad655b5ca5dc4382b31c1`.
- Pipeline: `release_video.production@1.1.0`, requiring host feature `pipeline.coding_defaults@1`.
- Running host: local `xpert-pro`, API `http://localhost:3000`, with the current uncommitted implementation. Baseline HEAD: `1e8b832f8cc4867bf156a4692fc3c1d23b105b72`. Shared source was implemented in `xpert` (baseline `ccdc52e836f33499a08229fa3d37780cf7f63c12`) and integrated into Pro.
- Archive installation, targeted API restart, loaded-version/hash verification and catalog retrieval with `protocol=3` passed. The two existing Assistant IDs, model hashes and environment bindings were preserved; both were republished as version `3`.
- A new configuration binding selects Pipeline `1.1.0`; historical Pipeline runs remain intact.

## Automated checks

- Contracts: 6 suites, 70 tests passed.
- Shared dispatch/context/DTO/configuration regression: 5 suites, 98 tests passed.
- Final Pro selection/launch/dispatch/context/DTO regression: 6 suites, 222 tests passed.
- Dedicated PostgreSQL fixture: 8 tests passed, including stage and binding precedence persisted in native Assistant dispatch intent. Its temporary database was removed afterward.
- Plugin: 26 tests passed, build passed, and the built plugin loaded and closed through plugin-dev-harness. The harness uses ORM mocks; the PostgreSQL and live host checks provide separate integration evidence.
- Archive contains 48 entries, compiled exports and packaged resources, with no source/test tree. Runtime metadata matches the package version. The metadata source checker cannot analyze the existing Zod-wrapped `createRequire` pattern; built runtime metadata and the installed archive were checked directly.

The shared and Pro test groups overlap; their counts are not additive. Plugin tests use the updated host's public contracts because this change introduces a new host contract; the declared host capability also prevents an older Pipeline host from silently ignoring the settings.

## Real native Codex runs

Both tasks were dispatched through the refreshed coordinator in the existing video Project. Persisted dispatch inputs contain neither `bindingId` nor `target`; the host selected the authorized `codex-computer` binding from the configured CLI.

| Case | Effective selection | Evidence |
| --- | --- | --- |
| Assistant defaults, no task `coding` override | `gpt-6.1-terra`, `high`; model source `cli_default`, effort source `assistant` | Invocation `f911bc75-5026-5b67-ac6a-a1dc5eee019a`; returned `CODING_DEFAULTS_INHERITED_OK` |
| Task tier override | `small → gpt-6-luna`, `medium`; both sources `dispatch` | Invocation `1d9a9c49-6743-5a3a-ada8-c699bdc62bbb`; returned `CODING_DEFAULTS_SIZE_OK` |

Both invocations succeeded with settled provider control evidence, and the coordinator marked both Project tasks done. Both receipts record native connection revision `2` and contain no Model Gateway grant. The second request retains the Assistant recommendation plus the explicit dispatch layer, proving that precedence and provenance survive persistence.

Saved account settings were identical before and after: `model=null`, `effort=null`, configuration version `sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a`. The account model catalog refreshed between probes; the inherited run correctly used the catalog default available at launch, without pinning an earlier discovery result or writing account preferences.

## Evidence and scope

Private local receipts are under `/Users/xpertai07/Pro/.xpert-local-environment/coding-defaults-20261201/`: accepted archive, deployment verification, suite receipt, Pipeline catalog/configuration, dispatch inputs, invocation records, account setting snapshots, test logs and `acceptance.json`. Credentials were not copied into these records or the package.

This follow-up validates Coding defaults. The previously accepted video remains the video-production example; it was not regenerated. Model size tiers require explicit model ID mappings. Native Codex uses the existing execution-review path; this change does not enable the platform's unsupported native evidence-only review mode. No new visual settings editor was introduced. Source changes have not been committed or pushed.
