# @xpert-ai/plugin-code-review

## 0.7.3

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.7.2

### Patch Changes

- f32a001: Adapt Code Review to the Project Pipeline context input contract. Pass the review binding ID through `context` when starting a pipeline and validate it as a nonempty string in both repository and local snapshot subject adapters. Requires a host with context-based pipeline startup.

## 0.7.1

### Patch Changes

- 0da7ea0: Align Code Review and Lark with the versioned Event Inbox decision contracts. Keep transient Lark endpoint timeouts retryable while preserving permanent credential failures.
- ac07096: Build Code Review and Lark against the published Xpert Plugin SDK and Contracts 3.38.0 for Event Inbox decisions. Both plugins support hosts with SDK and Contracts versions matching `^3.37.0`.

## 0.7.0

### Minor Changes

- c20e086: Support per-repository Event Inbox migration and durable inbound Feishu messages and card actions.

## 0.6.0

### Minor Changes

- a1aa012: Add repository-level PR review publication for the primary Assistant and standard or lightweight project pipelines. Repository managers can save results in Xpert, confirm publication, or automatically post a GitHub review comment.
- a1aa012: Trace failed workflow steps through repository workflows and scripts at the run commit, and report the affected files and verified repair commands.

### Patch Changes

- a1aa012: Verify workflow diagnosis citations against the full raw job log and commit contents. Display GitHub job step numbers separately from source and log lines.

## 0.5.3

### Patch Changes

- 9fbe318: Read plugin configuration on demand through the host's installation-bound readConfig method before resolving GitHub App credentials. Keep status errors tied to the same configuration read and propagate database failures rather than using a stale reference. Older hosts retain snapshot compatibility.

## 0.5.2

### Patch Changes

- bdea451: Prevent Code Review automation from exhausting shared API database connections. Keep GitHub, authorization and platform capability calls outside database transactions while preserving atomic quota reservations, policy revision checks and audit writes.

  Replace repository-wide supervision with one Managed Queue job per record and phase: reserve quota, prepare a snapshot, dispatch and observe. Process webhook deliveries individually and separate workflow evidence preparation from dispatch. Scope renewable exclusion to a single PR or record during one stage, release it before handoff, and retain ownership checks at mutation boundaries. Preserve stable dispatch IDs, stale-job rejection, concurrent PR processing and periodic recovery of committed unfinished stages after queue failures or worker restarts.

  Persist authenticated webhook events before acknowledgement and retry lock contention and transient authorization failures without creating duplicate review runs. When schema synchronization is externally managed, apply `migrations/20261105-webhook-inbox.sql` before loading this release. Keep automation paused during a rolling upgrade until every API instance has the updated transaction boundaries and scan/step processors, then resume automation.

## 0.5.1

### Patch Changes

- 6fc3fe9: Show repository binding ownership and maintainer details after live repository authorization, distinguish same-organization Assistant conflicts, and redact cross-tenant ownership information.

## 0.5.0

### Minor Changes

- 5fbd73d: Add a composable Code review Assistant capability with private pull request reviews and server-side GitHub event automation. Repository rules can use the current Assistant or retain the existing Project pipeline mode.

  Diagnose failed or timed-out workflow runs with bounded job logs, evidence-backed findings and private results in the Code Review workbench. Add scoped event subscriptions, duplicate-delivery protection, task recovery and pause/revocation checks. Give Code Review tools a shared icon, including historical tool calls.

  Requires the companion platform/SDK release providing trusted trigger scope, supplementary run instructions and Assistant trigger status. Release that platform/SDK first and update this plugin's SDK dependency and lockfile before publishing. When schema synchronization is externally managed, apply `migrations/20261102-assistant-events.sql` after the existing migrations. Existing repository rules retain Project pipeline mode; existing Assistants are not automatically subscribed to GitHub events.

### Patch Changes

- 0db16d3: Diagnose GitHub job timeouts reported as cancelled only when run-bound timeout evidence confirms the cause. Preserve ordinary cancellation skips, require Checks read access for timeout evidence, and retry unavailable evidence without consuming Assistant quota.
- 5fa073f: Update the GitHub setup guide with supported PR and Workflow triggers, execution modes, authorization and webhook requirements, configuration status limits, and separate event acceptance steps in English and Chinese.
- ac0d5aa: Show the actual review for the latest PR commit when a later lifecycle event is skipped. Display the selected pipeline round's final summary, findings and GitHub review link in the workbench.

  Keep authorized snapshots visible when a pipeline report cannot be read, and acknowledge saved pins and viewed files independently of the report refresh.

  Require Xpert SDK and contracts 3.31.0 or a compatible later 3.x version for Assistant execution and middleware support.

- cddc09d: Align the sidebar toggle with the navigation icons and restore scrolling in Workflow diagnosis lists and expanded results. Keep the new-review, local-import and repository confirmation dialogs scrollable in short workbench viewports.
- 0db16d3: Allow PR Project pipelines and Assistant workflow failure/timeout diagnosis on the same repository. Preserve workflow settings when switching PR modes and retain Assistant-scoped diagnosis visibility and authorization.

## 0.4.0

### Minor Changes

- 578b922: Bind repository automation to saved Project review pipelines and use the same platform dispatch for manual and webhook starts. Add a lightweight single-reviewer template, preserve PR snapshots across rounds, and navigate the inbox to the authoritative Project approval. Expose persisted upstream findings to verification tools and preserve GitHub App authorization in delegated pipeline work. Existing private records remain private; unbound legacy automation requires explicit configuration. Apply the additive repository-pipelines migration before deployment when schema synchronization is external.

### Patch Changes

- 578b922: Allow manual reviews and repository rules to select a compatible review template and configure its Assistants and parameters inline, without first saving a configuration in Project Tasks. Preserve optional reuse of saved configurations, immutable bindings, permission checks and human publication approval.
- 578b922: Unify Code Review into a compact list/detail workbench with PR grouping, version history, search and filtering, collapsible panes, and contextual in-app pipeline navigation. Add a resizable PR list with keyboard controls, width presets and responsive bounds. Preserve review visibility boundaries and surface run failure reasons alongside snapshots.

## 0.3.3

### Patch Changes

- e692449: Declare the Code Review Project type consistently in pipeline templates, the App contribution and the Assistant workspace defaults. Require Contracts and Plugin SDK 3.26.2 so production startup validates against the published project-type contract.

## 0.3.2

### Patch Changes

- ab498ed: Preserve Project runtime scope when pipeline operations access a saved review. Add authorized Workbench entry resolution for GitHub and local review subjects, allowing Project pipelines to open the exact review inside the current Assistant while rechecking Project and actor access.
- f1b700d: Require published SDK and Contracts 3.26.1 and pin development builds to the same release. Use the canonical Analytics, integration permission, Connector scope and connection command contracts instead of local SDK type extensions or platform dependency overlays. Preserve authorization checks for optional host capabilities and existing configuration migration behavior.

## 0.3.1

### Patch Changes

- 9dae0b7: Use one GitHub system integration for Code Review App credentials and workspace OAuth. Code Review now stores an integration reference, verifies Connector application provenance, and pins repository automation to the confirmed integration and App. GitHub Connector records the original OAuth Client ID and rejects application changes during callback or refresh.

  Upgrade the host configuration-read capability and pinned connection dialog first. Migrate inline App settings to a tenant-level GitHub integration, reauthorize older or mismatching shared connections, and revalidate repository rules. Includes an additive repository migration, English setup/migration documentation, and signed-webhook PostgreSQL acceptance coverage.

  Keep GitHub-specific OAuth selection and error guidance in Code Review. Request the generic host Connector command with an explicit authentication method and integration reference.

  Resolve the selected application through the built-in integration.readConfiguration(id) capability. The host owns configuration tenant and organization authorization; Code Review checks GitHub identity and review execution scope without configuration storage details in PluginContext. Reject unavailable capabilities without falling back to legacy runtime reads.

## 0.3.0

### Minor Changes

- 3cf6f30: Allow saving GitHub App configuration without a webhook secret. Treat omitted, null, empty, and whitespace-only values as unset, while preserving nonblank secrets exactly and requiring at least 32 characters when provided.

  Update the configuration form, setup guidance, and documentation to explain the optional field. Webhook deliveries still require a configured secret and a valid signature; saving without a secret does not enable unsigned deliveries.

## 0.2.0

### Minor Changes

- d08af69: Add Project Pipeline reviews with parallel correctness and security checks, finding verification, and explicit human approval before GitHub delivery. Persist scoped review evidence and delivery receipts, and include the pipeline database migration.

  Support importing local Git changes through the bundled export script and archiving approved review results without posting to GitHub.

  Require published `@xpert-ai/contracts` and `@xpert-ai/plugin-sdk` 3.25.0 or newer, with development dependencies locked to 3.25.0 so clean builds and tests no longer depend on a local platform checkout.

### Patch Changes

- a19f02d: Preserve the trusted View host identity and resolve Agent execution identity from each tool invocation when accessing the GitHub connector. This fixes authenticated repository access and source reads when a conversation has not started or the execution is assigned after middleware construction.

  Keep View authorization separate from Agent execution context and exclude untrusted runtime scope fields from business inputs.

## 0.1.2

### Patch Changes

- eba0b4b: Declare the plugin's GitHub repository and monorepo directory so npm can validate the package against GitHub Actions provenance during publication.

## 0.1.1

### Patch Changes

- d257389: Add a Chinese 16:9 marketplace cover for Code Review, following the Meetings composition with space for the host's information overlay. Configure the app screenshot, declare the local asset in the plugin manifest, and include the branding assets and manifest in the published package.
