# @xpert-ai/plugin-spaces

## 0.6.0

### Minor Changes

- 0a8ca35: Make the project library available to every project type and allow project members to open and edit content without configuring an Assistant. Preserve project permissions, shared files and versions, while keeping Agent tools and AI actions behind the Assistant capability boundary.

  Declare plugin-owned runtime dependencies explicitly; keep NestJS as host-provided peers so isolated installations share the host framework. Requires a host loader that supplies the declared @nestjs/common and @nestjs/core peers.

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.5.1

### Patch Changes

- 63bdf53: Accept UTF-8 BOMs in XLSX XML parts so Office imports and opens valid workbooks without changing the source bytes.
  Resolve Office's shared XLSX implementation through the workspace dependency so clean installs test the same implementation that the release packages together.

  Reconnect retained Markdown tabs after context changes and reload clean documents after an epoch change. Preserve unsaved and in-flight edits without replaying them into a new context or restored version.

  Show upload errors inside the Spaces import dialog, reject empty and oversized files before creating resources, and avoid re-uploading completed files when retrying a partially completed selection.

## 0.5.0

### Minor Changes

- a5500f9: Load the library through indexed, server-paginated file and resource streams with stable merged ordering. Reconcile sources separately, load folders on demand, scroll the whole sidebar, and show declared resource icons and file-format icons. Requires a host SDK with catalog refresh and coverage capabilities.

### Patch Changes

- b62ddf3: Keep native document categories discoverable independently of creation support, and filter registered file types before pagination while preserving folder placement and access boundaries.
- 0f62360: Require the published SDK and Contracts 3.37.2 release for indexed content discovery, resource coverage, refresh operations, and artifact type icons. Align development dependencies with that supported host contract so clean builds use the same interfaces as Spaces.

## 0.4.0

### Minor Changes

- fec6323: Add governed Artifact references to Spaces, including version selection, share links, revocation, and localized artifact type labels. Keep references subject to source and project permissions, and require explicit confirmation for independent copies.

  Require Plugin SDK and Contracts 3.29.0 for the Artifact Library capability and permission-checked export API. Bundle one React runtime in Spaces and Markdown Editor remote views.

  Resolve React and React DOM declarations against each remote view's own type dependencies so shared UI icons, controls, and JSX use React 18 consistently in a workspace that also installs React 19.

## 0.3.1

### Patch Changes

- eeee40e: Declare the public GitHub repository and npm access for Spaces so its existing release workflow can publish with trusted-publisher provenance.

## 0.3.0

### Minor Changes

- 8117ba6: Register native presentations, static sites and live dashboards in the Project content catalog. Discover types and create implementations dynamically in Spaces, with logical folder placement, editor preferences and permission-checked knowledge projections. Use current Project membership for shared resources; preserve personal ownership boundaries and native Markdown identities. SpaceItemCatalog exposes native pages and files without introducing a historical-data migration layer.

  Add self-contained Presentation Studio source backup/recovery, lifecycle and collaboration handling; Sites source editing and full-package version restore with concurrency checks; and Live Dashboard draft conflicts, viewer-specific partial query results and fixed-version sharing. Expose each implementation as an optional Assistant capability. Deploy with the coordinated host resource catalog and Plugin SDK release, including its capability composition and collaboration-client changes.

  Expose a revision-checked presentation metadata rename tool to Assistants. Preserve slide content and the collaboration document identity while broadcasting the change, recording the Agent actor and updating editing presence. Subscribe the document picker and Workbench tab title to shared metadata, including changes made from other conversations; retain pending local edits and advance the revision on remote updates.

  Propagate recorded presentation source-file failures to the platform's durable materialization recovery, preserving accepted edits and the previous immutable snapshot until a retry succeeds.

  Let Presentation Studio action groups wrap to the Workbench pane width and fit the slide canvas without a fixed minimum viewport, preserving access to export and inspector controls in narrow panes.

  Align Spaces content labels with I18nObject and the shared remote-view localization adapter, accepting optional translations and falling back to English when needed.

  Complete duplicate/recycle/restore operations across the three types. Copies retain source content with independent identities and omit publications, credentials and live query results. Add safe revision-bound outline cards, list/grid switching, provider templates, implementation selection and an explicit handoff to the current Assistant. Display source synchronization independently of collaboration status and refresh opted-in live dashboards only while their view is active. Keep UI text in shared-adapter locale catalogs, including optional Traditional Chinese catalogs.

### Patch Changes

- Require published contracts/plugin-sdk 3.28.0 for content catalog, project files and extensible resource integrations, and align development dependencies with the runtime peer requirements.

## 0.2.0

### Minor Changes

- 90bd390: Add Project-backed collaborative Spaces with file organization, knowledge search, resource references, subpages, and explicit Feishu document text-copy imports. Project permissions and Assistant bindings govern shared access.

  Add a Tiptap/Yjs Markdown editor with block actions, insert menus, tables, formulas, authorized images and attachments, presence, and save-aware navigation inside ChatKit Workbench. Add a separate version-checked XLSX file editor through the platform's generic content editor contracts.

  Share host-themed shadcn controls and centralized English/Simplified Chinese dictionaries across Remote Views, including accessible component labels.

  These features require the accompanying platform content contracts/runtime and ChatKit content commands. Existing published platform SDK packages do not yet provide the complete interface: release the platform packages, align plugin dependency ranges and the lockfile with those releases, then publish the plugins. Source validation with a local platform build does not establish compatibility with the currently pinned published packages. Feishu imports are local text copies, not remote writeback or bidirectional synchronization.

- 4d8ab94: Register Spaces as an optional Assistant capability with a quick creation switch, localized metadata and tool-calling model requirements. Enabling it composes the primary Agent middleware and managed instructions; Project creation, bindings and authorization stay with the platform. Requires the platform capability catalog with supportsQuickCreation metadata for Cloud creation.
