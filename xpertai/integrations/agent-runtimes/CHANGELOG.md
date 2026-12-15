# @xpert-ai/plugin-agent-runtimes

## 0.4.4

### Patch Changes

- afe17fe: Declare LangChain Core, NestJS Common, Zod, reflect-metadata and RxJS as runtime dependencies so Agent Runtimes installations resolve these libraries without relying on host-provided or transitive dependencies. Keep the Xpert SDK, contracts and Claude Agent SDK peer dependencies unchanged.
- 94c8c89: Keep a Codex Computer task's saved outcome and output when cancellation finishes descendant cleanup, so its terminal status matches the completion evidence. Incomplete cleanup remains nonterminal.
- d87c113: Declare Codex CLI compatibility as >=0.159.2 without an upper bound. Use the host's standard SemVer matcher while retaining concrete executable selection and version probing.
- 812244e: Add provider-owned native Codex presets with validated model, reasoning effort, and explicit model-size mappings. Consume immutable authorized runtime configuration snapshots and require the Computer runner to advertise support before starting, so native account constraints cannot silently fall back to Model Gateway. Keep Coding options out of generic Assistant, Project, and Pipeline configuration.

  Move managed profile declarations into each runtime provider and keep shared profile/process helpers independent of provider catalogs and option schemas. Inject preset configuration only into Codex Computer and validate process receipt ownership against the calling provider.

- aaae3bc: Expose bounded Codex diagnostics and stable attention episodes without treating a live process diagnostic as termination or replay authorization. Runtime attention delivery requires matching host contracts and must be release-qualified before publication.
- 70317d0: Retain unresolved process observations and bounded launch diagnostics across repeated inspection. Only discard confirmed terminal receipts, and classify a supervisor-confirmed unstarted process as failed.

## 0.4.2

### Patch Changes

- 9e40181: Recognize a typed Codex completion after a recovered transport error while retaining explicit terminal failures and nonzero exits.
- 59cbe07: Clarify that file-transfer selection does not reduce the assigned implementation and delivery requirements, and continue ordinary implementation and readiness work until completion or a concrete blocker.

## 0.4.1

### Patch Changes

- 7d54aad: Clarify optional report and artifact delivery for agent runtimes. Export an explicitly selected report even when no additional paths are supplied, advertise report transfer only when the runner supports it, and preserve execution completion when report or file delivery fails. Bound ordinary replies by UTF-8 bytes and mark oversized output as truncated instead of returning partial evidence.
- 25ef2f4: Keep Computer CLI completion recoverable when protocol logs are temporarily unavailable, without relaunching the task. Distinguish verified event gaps from transport interruptions and preserve nonzero process-exit diagnostics.

  Export an explicitly selected report even when no additional artifact paths are supplied. Prefer host-prepared task instructions and skill copies, with a fallback limited to the assigned Project workspace.

## 0.4.0

### Minor Changes

- 084e68c: Replace the unreleased task-result envelope protocols with ordinary Markdown reports and independent delivery statuses. Require the coordinated 3.36 host SDK/contracts upgrade. No old result protocol compatibility is retained.

## 0.3.2

### Patch Changes

- ddbc0d0: Report a confirmed runner exit without a verifiable CLI result as failed, carrying matching descendant-completion evidence so Project tasks can recover. Preserve unknown when process ownership or completion cannot be proven; never infer successful work or replay a task from a missing result.
- 9d9f194: Expose invocationId consistently in launch, status and cancellation receipts while retaining the existing taskId alias. Clarify that task_status/task_cancel accept invocation identities, not Project task/execution IDs, and describe bounded waiting versus already registered Project result delivery without changing host waiting or cancellation behavior.
- 47d7ea2: Compose implementation workspace instructions in the Runtime plugin using the host task context and runner receipt, independent of Computer/provider metadata. Preserve review prompts and existing task input. Requires a host/SDK exposing AgentRuntimeContext.projectTask; absence leaves prompts unchanged.
- a91b69d: Support explicit xpert-task-result-file references after verified CLI completion. Resolve the report through the host runner's optional readTaskResultFile operation, checkpoint before cleanup and fail invalid submissions without exposing rejected contents. Advertise file submission only when the SDK validator and host reader are available; retain the inline protocol without changing artifact export or business acceptance.

## 0.3.1

### Patch Changes

- 9bef3e8: Route local controls to their original host, drain owned descendants before completion, retain business receipts across cleanup, and fence remote cancellation by the original invocation/session. Require host SDK/contracts 3.28.0 or newer with completion evidence v2. Verify the published npm peers and packed production artifact without source checkout substitution.

## 0.3.0

### Minor Changes

- 31084f6: Capture public Qwen, Codex and OpenCode activity through the optional host recorder. Preserve stable tool identity, source checkpoints, truncation diagnostics and finalization order. Emit one direct execution resource card and retain independent file deliveries.
- cb067a0: Add managed Computer runtimes for CodeBuddy 2.161.1, Kimi Code 2.1.1 and
  Claude Code 2.1.63. Reuse checkpointed single-prompt execution, scoped recovery,
  cancellation, explicit file delivery and public coding activity. Verify native
  terminal receipts instead of treating a completion sentence as success.
  Kimi tool outcomes remain unknown when the protocol omits them.

  Requires the accompanying host CLI profiles and SDK prompt-argument transport;
  release together with the contracts/plugin-sdk 3.20.0 host update.

- 31084f6: Add Computer execution for Codex 0.159.2 using the host-managed JSONL task transport. Checkpoint before dispatch, inspect without replay, require final protocol and process-exit evidence, export explicitly requested files, and persist results before cleanup. Preserve the existing non-Computer App Server adapter.
- 31084f6: Add a Qwen Code 0.24.7 Computer Runtime with structured result verification,
  checkpointed recovery, cancellation and explicit artifact delivery. Share the
  Computer JSONL lifecycle with Codex while keeping provider result parsing separate.

### Patch Changes

- 31084f6: Preserve concrete Qwen/Codex completion failure diagnostics before Computer
  cleanup and return them through invocation errors. Keep recovered intermediate
  permission failures as diagnostic facts instead of overriding a successful final
  CLI receipt. Continue requiring verified protocol completion and process exit 0.
- 31084f6: Report OpenCode activity and actual assistant-message start time from the matching submitted run, without inventing percentages or treating admission as execution. Preserve task-specific requirements for complete code evidence and JSON-encoded review reports in the result envelope.
