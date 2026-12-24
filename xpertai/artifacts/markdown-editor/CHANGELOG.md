# @xpert-ai/plugin-markdown-editor

## 0.3.0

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

## 0.2.3

### Patch Changes

- 63bdf53: Accept UTF-8 BOMs in XLSX XML parts so Office imports and opens valid workbooks without changing the source bytes.
  Resolve Office's shared XLSX implementation through the workspace dependency so clean installs test the same implementation that the release packages together.

  Reconnect retained Markdown tabs after context changes and reload clean documents after an epoch change. Preserve unsaved and in-flight edits without replaying them into a new context or restored version.

  Show upload errors inside the Spaces import dialog, reject empty and oversized files before creating resources, and avoid re-uploading completed files when retrying a partially completed selection.

## 0.2.2

### Patch Changes

- 733b467: Open the Markdown editor on demand for a selected document and hide its generic view menu entry. Opening Workbench views now defaults to Spaces instead of an empty Markdown tab, while existing document tabs can still be restored.

## 0.2.1

### Patch Changes

- fec6323: Add governed Artifact references to Spaces, including version selection, share links, revocation, and localized artifact type labels. Keep references subject to source and project permissions, and require explicit confirmation for independent copies.

  Require Plugin SDK and Contracts 3.29.0 for the Artifact Library capability and permission-checked export API. Bundle one React runtime in Spaces and Markdown Editor remote views.

  Resolve React and React DOM declarations against each remote view's own type dependencies so shared UI icons, controls, and JSX use React 18 consistently in a workspace that also installs React 19.

## 0.2.0

### Minor Changes

- 90bd390: Add Project-backed collaborative Spaces with file organization, knowledge search, resource references, subpages, and explicit Feishu document text-copy imports. Project permissions and Assistant bindings govern shared access.

  Add a Tiptap/Yjs Markdown editor with block actions, insert menus, tables, formulas, authorized images and attachments, presence, and save-aware navigation inside ChatKit Workbench. Add a separate version-checked XLSX file editor through the platform's generic content editor contracts.

  Share host-themed shadcn controls and centralized English/Simplified Chinese dictionaries across Remote Views, including accessible component labels.

  These features require the accompanying platform content contracts/runtime and ChatKit content commands. Existing published platform SDK packages do not yet provide the complete interface: release the platform packages, align plugin dependency ranges and the lockfile with those releases, then publish the plugins. Source validation with a local platform build does not establish compatibility with the currently pinned published packages. Feishu imports are local text copies, not remote writeback or bidirectional synchronization.
