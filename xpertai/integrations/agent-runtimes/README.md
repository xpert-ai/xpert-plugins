# Agent Runtimes

## Automatic runtime selection

Install the plugin and add `AgentInvocation` middleware with empty options (`{}`).
Optional `codexPresets` plugin configuration declares named native Codex recommendations; no binding form is needed. All original backends are
retained: Codex App Server, Claude Agent SDK, Pi RPC, external OpenCode, and the six
Computer adapters. Codex/Claude interactive approvals retain their host interaction
flow; Computer transports keep their noninteractive behavior.

At tool invocation, the host discovers deployed, authorized presets. A single choice
is selected automatically; multiple choices are returned for the Agent to select.
The host generates profile IDs, revisions, workspace bindings and isolated paths.
Users never enter UUIDs, commands, endpoint URLs, versions or credentials. Existing
Assistant/conversation access is rechecked; Computer additionally uses its existing
Computer/model/CLI admission. Explicitly disabled presets stay disabled across
revisions. No backend inherits an administrator identity.

### Installed strategy declarations

The host discovers `managedProfiles` from the scoped `AgentRuntimeRegistry`. Each
installed strategy implements `resolveManagedDeployment(reference, scope)` to return
its process/SDK/service launch settings, or `undefined` when its dependencies or
connection are unavailable. The host has no runtime-specific environment variable,
provider allowlist, or deployment inventory. Third-party providers use the same SDK
contract without changing platform configuration.

Codex, Pi and Claude strategies own their protocol defaults (`codex app-server`,
`pi --mode rpc`, and the Claude SDK). These declarations do not install executables
or create authentication. A deployment-specific installed strategy can resolve its
binary path, model/credentials and endpoint through its injected dependencies or
existing connections. It must preserve isolation and credential audiences. Default
process/SDK settings do not inherit the API server's environment or secrets. The
optional Claude SDK dependency must be installed separately.

The OpenCode adapter retains both Computer and remote HTTP execution. Its base
strategy does not guess an external URL: a service-owning installed strategy
provides the `service` spec through `resolveManagedDeployment`; without that
connection the remote preset is unavailable. The service must share the generated
workspace volume at the same canonical path. Computer continues to use its existing
host runner and selected account connection; native presets reject Model Gateway fallback; direct transports retain their own model
and credential behavior.

Resolution is read-only and follows actor authorization. Settings must remain stable
for a given deployment; the host validates the discriminated contract and fingerprints
settings plus strategy provenance. Changed settings or an uninstalled strategy invalidate
old bindings. The scoped host capability rechecks access before handing ephemeral launch
settings to the adapter. Commands, credentials and endpoint URLs never enter persisted
targets, receipts or model-visible results. Workspace directories derive from the host's
existing asset data path; neither tool input nor the strategy chooses the root.

Old plugin `profiles`, middleware `bindings` and old receipts are not accepted or
migrated. Stored records are not deleted. Update old middleware options to `{}`.
This replaces configuration and authorization plumbing while retaining protocols.
Requires host contracts/plugin-sdk **3.28.0 or newer**, including managed-runtime
deployments and completion evidence v2. The workspace uses published npm **3.28.0**
packages. The plugin is published publicly as `@xpert-ai/plugin-agent-runtimes`;
verification alone does not publish or deploy it.

## Execution lifecycle

Computer uses the host's scoped runner and model credentials. Direct adapters use
only the deployment settings supplied for the current authorized target. A durable receipt precedes prompt dispatch. Recovery observes that
receipt and never repeats an uncertain task. Results and requested exports are
checkpointed before guest shutdown; failed persistence keeps the runner available
for reconciliation. No adapter promises rollback or exactly-once remote effects.
Explicit file inputs remain unsupported and fail before launch.

If a runner exits before a verifiable CLI result is recorded, the adapter reports
failure only when the existing completion check proves that this invocation's owned
process and descendants have exited in the original environment instance. Exit code
0 alone does not prove a task result. Missing or mismatched completion evidence keeps
`unknown`; the adapter does not launch a replacement or fabricate a success.
For a truncated final JSONL receipt, it checkpoints the failed result before cleanup
and reports terminal failure only after matching descendant-exit confirmation.
These are execution outcomes; the coordinating Agent still decides task recovery
and business acceptance.

## Project workspace instructions

For an explicit implementation task in `AgentRuntimeContext.projectTask`, the JSONL
and OpenCode runner adapters supplement CLI input after acquiring the host receipt.
The receipt supplies the actual working directory; the task context supplies purpose.
Neither a provider name nor `executionEnvironment.type` determines this instruction.
The agent is asked to read `project.md` when present, discover relevant installed
skills under `skills/`, apply project/environment constraints, and report conflicts.
Requested delivery paths remain relative to that working directory. The original
prompt, delivery policy and structured input are preserved without mutation.

This requires the matching host/SDK task-context addition. Older hosts, ordinary
invocations, review tasks and remote OpenCode without a runner receipt keep their
existing prompt. The host retains mounting, permissions and reply routing. The
instruction grants no access, does not prove files exist, and adds no new executor.

## Results and resource cards

Adapters preserve ordinary reply text, including JSON or empty replies, without requiring or interpreting an outer result envelope. Replies beyond the 2 MiB UTF-8 transport cap return empty text with `textTruncated: true`, never a partial assessment. Retired `xpert-task-result` and `xpert-task-result-file` blocks are literal text and do not authorize a filesystem read.

Only an explicit `input.delivery.reportPath` requests a report file. The executor writes the requested assessment as UTF-8 Markdown at that exact relative path, without an envelope, platform identities or a model-computed digest. After verified completion, Computer adapters call `readTaskReportFile(receipt, path)`. The host rechecks ownership, environment generation, file permissions, links and the 4 MiB bound. The adapter preserves the report text, records its digest and checkpoints before cleanup. Unavailable, empty or oversized reports produce a separate `result.report` delivery failure; finished execution is not rerun or relabelled as failure. Direct runtimes without a report reader explicitly report unavailable delivery.

Deploy this source with the matching host SDK/contracts containing the Markdown-report contract (the platform's `markdown-task-reports` changeset, planned 3.36.0). Validate with `XPERT_PLATFORM_ROOT=<host-checkout> pnpm nx run agent-runtimes:verify-source`; registry peers alone do not prove compatibility with these unreleased source APIs. The former JSON result protocol is not supported.

Delivery defaults to `{ "mode": "none" }`. Explicit `files` or `archive` requests collect only caller-selected `paths` plus a selected `reportPath`. Provider output cannot expand this selection. If paths are unknown until completion, the coordinator selects exact paths through delivery recovery; no files are exported from guessed prose or old envelope items. Export failure remains independent of task success. Directory/link/traversal restrictions remain enforced by the host collector.

## Tools

`delegate_task` performs a bounded initial wait, then returns the real task status.
Launch, status and cancellation receipts consistently expose `invocationId`; the
existing `taskId` receipt field is an alias for that same identity. Supply this
invocation ID in `task_status.taskIds` and `task_cancel.taskId`. Project
`projectTaskId` and `taskExecutionId` identify different records and are not accepted
as invocation IDs. The host still validates ownership and access.

`task_status` accepts unique invocation IDs, `mode: any | all`, and `timeoutMs` from
0 to 60,000 (default 30,000). Pending tasks retain their IDs; do not relaunch them.
For ordinary invocations, wait with the same IDs or do independent work. When a
Project dispatch has already registered durable result delivery, finish independent
work and end the current turn so its result event can resume coordination. This is
Agent guidance: it does not create a subscription or suspend the execution by itself.
`task_cancel` requests cancellation; only confirmed process exit means cancelled.
All three tools carry localized display names/icons and optional `changeSummary`.

## Verification

Verify the published npm dependencies after a frozen workspace install:

```sh
corepack pnpm install --frozen-lockfile --ignore-scripts
NX_DAEMON=false corepack pnpm exec nx run agent-runtimes:verify-published
```

This target uses the workspace's installed SDK/contracts, validates their declared
peer ranges, and never substitutes a platform source checkout or its dist output.
It runs the same protocol, packed-artifact and dist-only lifecycle checks described
below. Add `XPERT_RUNTIME_GUEST_TEST_IMAGE=node:22-bookworm` to also run direct
process/Claude SDK protocol fixtures inside a network-isolated Linux container.
These fixtures do not call model providers or establish live Computer acceptance.

After building the matching host SDK/contracts, from `xpertai`:

```sh
XPERT_PLATFORM_ROOT=/path/to/xpert-pro NODE_ENV=production NX_DAEMON=false corepack pnpm exec nx run agent-runtimes:verify-source
```

The verifier compiles against fresh host dist, runs protocol and authorization
boundary fixtures, packs and extracts the distributable, rejects source files and
retired adapters, reruns tests against the extracted package with `NODE_ENV=production`,
and loads that package through `plugin-dev-harness` with no mocks. Only verified
fresh build output replaces local dist. External model/Computer transport is
simulated in plugin tests; the host PostgreSQL test uses a disposable real database.
This validates unreleased source artifacts, not public npm availability or real
model-provider execution. Publish/install matching host and SDK packages before
releasing the plugin.

## Computer Codex transport

Computer Codex uses `codex exec --json --skip-git-repo-check -` with host-selected permission arguments. The host supplies the exact executable/version, temporary model configuration, grant and run directory. The managed guest accepts exactly one prompt; its authenticated loopback endpoint retains bounded JSONL events while the supervisor lives. API reconnects inspect this receipt without sending another prompt. It is not a distributed exactly-once execution guarantee: guest loss remains unknown.

Success requires process exit code 0, `turn.completed`, a final public `agent_message`, and no terminal error event. An intermediate success sentence or a partial output is not completion. The final public message uses the existing typed task-result envelope. No private reasoning is displayed. Output is bounded to 2 MiB / 10,000 records; overflow fails the task rather than returning a truncated success.

Computer mode is noninteractive; it does not implement the App Server approval UI, running messages, or session continuation. Cancellation is confirmed only after host process termination. The `codex-computer` strategy declares session recovery and no interactions. Evidence-only independent review remains restricted to Computer OpenCode; Codex implementations can be reviewed there using pinned evidence.

Files are exported only when requested with `delivery`, using the same host collector as OpenCode. Durable result checkpoint precedes guest cleanup. Failed export keeps the execution outcome and reports a separate export failure. Per-invocation directories/configuration and owner/conversation/generation checks isolate operations; the Computer is still shared by its authorized owner, not a separate security sandbox per invocation.

### Qwen Code on Computer

`qwen-computer` is a managed background adapter for Qwen Code **0.24.7**.
Its built-in preset is discovered automatically. The host resolves commands,
model endpoints and credentials from the current execution. No profile or binding
selection is required from a user.
The host must provide a compatible Qwen `CliModelProfile.background` transport.

Recovery observes the checkpointed Computer process; it never resubmits stdin.
Cancellation requires confirmed process exit. Success requires both exit code 0
and one successful primary Qwen result event, with no terminal error. Earlier
tool permission denials are retained as diagnostic facts; they do not override a
successful final result after the CLI recovered. Missing/duplicate/child-only
results cannot complete the invocation.
File exports and durable result-before-cleanup use the same implementation as
Computer Codex. Execution success does not accept a business Project task.

The host selects CLI permission behavior through the existing tenant
`modelExecutionPolicy.cliPermissions`: default `allow`, optional `restricted`
overrides by tool ID (`qwen`, `codex`, `opencode`). Qwen `allow` uses YOLO;
`restricted` keeps file edits and Node shell approval. Noninteractive executions
cannot request human approval. The effective mode is recorded on new launch
receipts; Runtime bindings cannot override it. Independent evidence-only review
retains the existing OpenCode deny-all tool policy.

Qwen/Codex final receipt checks persist bounded, redacted diagnostics in
`handle.metadata.completion` before stopping the guest. Facts include error code,
exit code, final event type/subtype and an available denied tool/command. Public
`invocation.error` carries the concrete reason to the main Agent and execution
View. Categories distinguish permission denial, CLI error, missing/ambiguous
final result, invalid protocol, process failure/nonzero exit, missing exit code,
incomplete activity and unavailable runner. This does not make CLI success a
business-task acceptance or reinterpret historical generic failures.

Permission/diagnostic verification (2026-10-07): TypeScript build, 62 Runtime
tests and the dist-first lifecycle harness passed. Host checks covered 128 tests.
An isolated real Qwen 0.24.7 process against a local model-protocol fixture allowed
`mkdir` with YOLO and denied it with restricted approvals. The latter still
emitted a successful final event, confirming why execution receipt success must
remain separate from business acceptance. No live model-backed project task or
running platform/plugin deployment was changed by this check.

Earlier acceptance (2026-10-07, before configurable permissions): 47 plugin tests, dist-first lifecycle and the real
Qwen Code task loop passed. A denied first attempt remained failed/blocked;
a corrected retry exported a Node.js program and JSON as two immutable artifacts.
The coordinator automatically resumed, reran the program and independent asserts,
and accepted the task. Failed history and live execution cards were retained.
See the host's `docs/plans/2026-10-06-project-tasks-stage5-acceptance.md` for scope
and limits. That Qwen-only result does not qualify the later Kimi/CodeBuddy adapters; see their separate acceptance below.

### Optional public execution activity

Computer Qwen Code, Codex, CodeBuddy, Kimi Code, Claude Code and OpenCode declare activity version 1 (`presentation: coding`). With a matching host, adapters map allowlisted public text/tool/command/file events into `context.activity`, persist a source checkpoint and flush final activity before recording the result and stopping the runner. No extra Activity Provider registry is required. Hosts without the optional recorder keep the normal execution/result flow.

Codex `error`, `turn.failed` and error items are projected as bounded, redacted diagnostics. While the process remains active, its progress exposes `cli_error` with the original diagnostic summary; later activity clears that current summary. These observations do not automatically cancel the process or imply terminal failure. The coordinating Assistant can read them through Project Task observations and decide whether to wait, investigate or use the host's execution-control tool. A new invocation uses the current model gateway policy; changing that policy does not rewrite a running CLI's launch configuration.

Qwen/Codex consume the paged Computer JSONL bridge; a source generation change or lost buffer is reported as a gap. Qwen's own long-output preview marker remains explicitly truncated. OpenCode reconciles cumulative parts for the current parent message; a bounded latest-message fallback records a source gap rather than claiming full coverage. Only explicit protocol fields become command/file details. Hidden reasoning is excluded; an unrecognized tool remains a generic tool.

Direct background calls emit one host-owned execution Resource Card. Project dispatch already supplies its execution card, so it does not emit a duplicate. Final non-file summaries live in the independent execution view; delivered file artifacts keep their existing cards.

Protocol and lifecycle verification against local SDK/contracts builds:

```sh
XPERT_PLATFORM_ROOT=/path/to/xpert-pro node integrations/agent-runtimes/scripts/verify.mjs --source-checkout
```

The verifier stages built peer packages in a temporary directory, runs public-protocol tests and the dist-first plugin lifecycle harness, then copies the verified dist back. It does not deploy or relink the running platform.

`--source-checkout` labels unreleased source verification explicitly. Built host
manifests must match source manifests. It does not rewrite versions or imply a
registry release. The automatic-runtime extension is covered by the host Changeset.

### CodeBuddy, Kimi Code and Claude Code on Computer

The following additional providers use the same managed Computer JSONL lifecycle:

| Provider             | Tool/version       | Background permission modes | Completion receipt                                                          |
| -------------------- | ------------------ | --------------------------- | --------------------------------------------------------------------------- |
| `codebuddy-computer` | CodeBuddy 2.161.1  | `allow`, `restricted`       | One successful primary `result` event                                       |
| `kimi-computer`      | Kimi Code 2.1.1    | `allow` only                | Final assistant reply, matched tool results and final `session.resume_hint` |
| `claude-computer`    | Claude Code 2.1.63 | `allow`, `restricted`       | One successful primary `result` event                                       |

Every successful receipt also requires exit code 0, complete protocol collection
and no terminal error. CodeBuddy/Claude share the primary-result parser with
Qwen; recoverable tool failures are retained in Activity. Kimi uses its native
public-message parser. It does not expose trustworthy tool success/exit-code
fields, so those tool outcomes remain `unknown`; the overall process result is
verified independently. Thinking, settings, resume commands and private metadata
are not projected into the public process stream.

Kimi 2.1.1 is the Node `@moonshot-ai/kimi-code` CLI, not the earlier Python CLI.
The host's optional `CliModelProfile.background.promptArgument` passes its prompt
as one literal argv value. Other tools continue to use stdin. No shell expansion,
PTY, prompt replay or additional Runtime registry is introduced. A private Kimi
agent restricts tools and removes subagents; the fixed version forces automatic
approval in prompt mode, so the host rejects `restricted` before creating a
process. Do not bypass that rejection by changing the requested mode in a binding.

Claude/CodeBuddy use only Bash/Read/Write/Edit/Glob/Grep, an empty MCP configuration
and disabled ambient settings. Host-selected `allow` uses `bypassPermissions`;
`restricted` uses `dontAsk` with file tools and `Bash(node:*)`. CLI approval controls
are not a filesystem sandbox. Existing interactive launch behavior is unchanged.
These Computer providers have no interactive approval or follow-up message API;
the separate `claude-code` Agent SDK provider remains unchanged.

Configure each profile with its provider, `executionEnvironment: "computer"`,
stable `id`/`version` and authorized workspace IDs. Bind and publish it on the
Assistant exactly like `qwen-computer`. All three support observed-session
recovery, confirmed cancellation, explicit file export, public Activity and the
existing execution Resource Card. They do not extend independent evidence review
beyond the existing OpenCode path. Aider remains interactive-only in Computer;
installation or text output is not a qualified background completion protocol.

Acceptance on 2026-10-07: **78 protocol tests**, dist-first lifecycle loading,
**90 host tests** and **11 real Docker supervisor tests** passed. Three real
model-backed project tasks each dispatched once, exported a Node program and JSON,
automatically resumed the coordinator, reran actual checks and reached `done` by
explicit acceptance. Each conversation had two successful runs and one execution
card; authorized downloads verified all six files. CodeBuddy/Kimi/Claude exposed
7/5/5 Activity items respectively. This is API/SDK acceptance, not another Desktop
visual test. Full scoped receipts remain in the host's protected local environment.

Primary protocol references: [CodeBuddy headless mode](https://www.codebuddy.ai/docs/cli/headless),
[Kimi Code command reference](https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-command.html).
Fixed installed-version help/source and real execution receipts take precedence
when current online documentation describes a newer protocol.

## Original-host control and descendant completion (phase 3.2)

This change requires the published host/SDK **3.28.0** `completionEvidence: 2` contract. Local Codex, Pi and Claude executions are bound to the original host boot and execution generation. A different API replica persists cancellation; the original host reconciles it. A missing host or ambiguous receipt never authorizes another start. Business results are saved before process cleanup; failed final persistence retains the original receipt for another observation attempt.

Local process profiles now require Python 3. The Linux supervisor adopts orphaned descendants, including children that leave the original process group, and reports completion only after reaping the entire owned family. Claude uses the installed SDK's `spawnClaudeCodeProcess` hook. Platforms without this supervision capability, including the current macOS fallback, can stop the known process group but return `unknown` without descendant evidence. Use a verified Linux/Computer path when confirmed termination is required.

Unconfirmed process observations retain their bounded, redacted launch diagnostic across repeated status and cancellation requests. A missing acknowledgement remains `unknown` while the original stop intent is preserved; it does not authorize replay. Only a supervisor receipt confirming `not_started` classifies an unavailable executable as failed before launch. Confirmed terminal observations can be released after persistence.

Computer adapters require a new runner receipt with `supervision: 1` and matching invocation/process/environment-instance evidence. Legacy `exited` replies remain unconfirmed. Persisted business outcomes survive cleanup and are consumed on recovery without another prompt. Remote OpenCode creates one session per invocation; legacy, mismatched-generation or reused sessions are not aborted. Its `abort=true` and idle responses do not certify remote background-tool exit, so this remote mode does not claim strong completion support.

Pause drains already admitted turns and their required synchronous dependencies; it does not send cancellation or suspend a process in the middle of a tool. The host owns pause/resume admission and independent/shared task boundaries.

Run source validation from the `xpertai` workspace root with fresh platform dist:

```sh
XPERT_PLATFORM_ROOT=/path/to/xpert \
XPERT_RUNTIME_GUEST_TEST_IMAGE=node:22-bookworm \
NX_DAEMON=false corepack pnpm exec nx run agent-runtimes:verify-source
```

The optional guest image runs the process protocol fixtures and installed Claude SDK transport in a disposable network-isolated Linux container. It does not invoke real model services or establish full provider CLI acceptance. The normal verifier also loads and unloads the built plugin through `plugin-dev-harness`. No publishing, installation into a running platform, or deployment is performed.

Codex Computer diagnostics also expose a typed `progress.attention` episode. Consecutive observed errors reuse its persisted identity across polling, truncated previews and restart; observed productive activity clears it, and a later episode receives a new identity. The host can durably wake the originating Assistant to inspect current evidence and decide whether to wait or stop. No error text or retry count automatically cancels or relaunches the CLI. Requires a host with Runtime attention delivery support; verify the loaded host and plugin together when deploying locally.

## Codex CLI compatibility

Computer Codex declares `>=0.159.2` in `executionTools.versions`. A host with standard SemVer range support uses this declaration consistently for discovery, tool status and launch, without imposing an upper bound. The host still selects the concrete CLI version and executable through its policy and probes the installed binary; this range neither installs a CLI nor changes authentication or permissions. Exact declarations from other adapters remain exact. Prereleases require explicit admission. Protocol tests cover 0.159.2 and 0.174.0; a minimum range does not establish that every future release has been tested.

Upgrade the host matcher and this plugin together. Hosts that compare version strings literally or require every range to have an upper bound cannot interpret this declaration correctly. A rejected version should report the configured version and supported range before any task starts.

## Native Codex preset configuration

Each runtime strategy owns its managed profile declarations. The shared `RuntimeProfiles` helper is instantiated with that provider's identity and declarations; it has no global preset catalog, provider whitelist, installation configuration, or Codex-specific option checks. It resolves references, checks workspace/environment/version consistency, and preserves accepted profile versions. Discovery returns copies so callers cannot mutate the provider's declarations.

`codex-computer.profiles.ts` owns the Codex preset schema, built-in native preset, and startup option validation. Plugin registration composes the provider schema and injects only `codexPresets` into `CodexComputerRuntimeStrategy`. Other providers neither receive nor read that configuration. `ProcessRuntime` receives the calling strategy's profile resolver for launch and receipt checks; it rejects receipts belonging to a different provider. Adding another provider does not require editing these common helpers or adding a platform capability.

`managed-codex-native` uses the existing native account with a `high` reasoning recommendation and no fixed model. `managed-codex-computer` retains its previous unconfigured behavior. Additional named presets are configured under `codexPresets` with `reference`, `version`, `title` and strict `options` (`type: codex`, wire `version: 1`, `authentication: native`, optional model/modelSize/modelSizeMap/reasoningEffort). Built-in `managed-` names are reserved; duplicate references are rejected. Commands, credentials, permissions and arbitrary argument lists are not options.

Templates reference a provider and preset from their plugin middleware options. They do not extend Xpert.options. The host must support `ManagedAgentRuntimeProfile.configuration`, cloning it to `AgentTarget.configuration.providerOptions` and incorporating its canonical content into binding identity. The existing scoped runtime API supplies authorization; this is not an access grant. Preset edits create new targets, while accepted invocations retain their original options. Current preset lookup still controls availability, and disabling a preset fences all revisions. Direct process/SDK/service deployment revocation remains unchanged.

The Codex provider validates options before asking the Computer to start. Pro Computer independently validates its launch boundary, reads the effective native model catalog, prioritizes saved account model/effort over preset recommendations, and stores its effective selection in its private receipt. It does not query Assistant settings, rewrite account configuration, change authentication, or use Model Gateway for a native preset. Missing provider options on a configured preset are an error, including on a host without snapshot support. The runner must explicitly advertise `providerConfigurationVersions.codex` containing wire version `1`; the provider checks this before any runner start. An old executor cannot silently ignore the native constraint.
