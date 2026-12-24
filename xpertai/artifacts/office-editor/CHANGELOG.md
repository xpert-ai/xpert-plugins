# @xpert-ai/plugin-office-editor

## 0.8.2

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.8.1

### Patch Changes

- 63bdf53: Accept UTF-8 BOMs in XLSX XML parts so Office imports and opens valid workbooks without changing the source bytes.
  Resolve Office's shared XLSX implementation through the workspace dependency so clean installs test the same implementation that the release packages together.

  Reconnect retained Markdown tabs after context changes and reload clean documents after an epoch change. Preserve unsaved and in-flight edits without replaying them into a new context or restored version.

  Show upload errors inside the Spaces import dialog, reject empty and oversized files before creating resources, and avoid re-uploading completed files when retrying a partially completed selection.

- Updated dependencies [1abd8f8]
- Updated dependencies [63bdf53]
  - @xpert-ai/artifact-tool@0.1.2

## 0.8.0

### Minor Changes

- 36d13b3: Open and edit XLSX, XLS, CSV and TSV files in project and Assistant workspaces. Cell edits preserve existing XLSX formatting, leading zeros in delimited text identifiers, and hidden worksheet states in XLS files. Workbooks containing XLS formulas open read-only. Workspace file editing requires Xpert contracts and plugin SDK 3.39.0 or later in the 3.x series.

### Patch Changes

- 47b142e: Hide Office Editor and Live Dashboard views from Workbench recommendations by default. Files, resource cards, and workflows can still open the relevant view on demand.

## 0.7.1

### Patch Changes

- b62ddf3: Use the shared Excel and PowerPoint file-type artwork for document Views and include its attribution in published packages.
- eb37fd1: Expose a theme-aware spreadsheet icon for the collaborative workbook view so host workbench tabs can distinguish workbooks from other document types.

## 0.7.0

### Minor Changes

- 8117ba6: Integrate the existing Univer editor with the generic Spaces Spreadsheet catalog and resource editor protocol. Project-native workbooks use immutable JSON source snapshots, idempotent creation, permission-checked version saves, and the same CAS writer for Assistant tools. Keep existing XLSX, Docs and Slides flows; do not advertise snapshot collaboration as real-time cell merging.

### Patch Changes

- Require published contracts/plugin-sdk 3.28.0 for content catalog, project files and extensible resource integrations, and align development dependencies with the runtime peer requirements.

## 0.6.0

### Minor Changes

- 90bd390: Add Project-backed collaborative Spaces with file organization, knowledge search, resource references, subpages, and explicit Feishu document text-copy imports. Project permissions and Assistant bindings govern shared access.

  Add a Tiptap/Yjs Markdown editor with block actions, insert menus, tables, formulas, authorized images and attachments, presence, and save-aware navigation inside ChatKit Workbench. Add a separate version-checked XLSX file editor through the platform's generic content editor contracts.

  Share host-themed shadcn controls and centralized English/Simplified Chinese dictionaries across Remote Views, including accessible component labels.

  These features require the accompanying platform content contracts/runtime and ChatKit content commands. Existing published platform SDK packages do not yet provide the complete interface: release the platform packages, align plugin dependency ranges and the lockfile with those releases, then publish the plugins. Source validation with a local platform build does not establish compatibility with the currently pinned published packages. Feishu imports are local text copies, not remote writeback or bidirectional synchronization.

## 0.5.1

### Patch Changes

- 4c0a7c6: Publish application covers using the platform's marketplace screenshot inheritance. Keep App overrides optional, synchronize portable manifest versions, and verify runtime/manifest screenshot metadata and bundled image assets before publishing.

## 0.5.0

### Minor Changes

- 88c1f06: Publish refreshed application cover images and SVG/PNG icons, including bundled branding assets and marketplace screenshot metadata.

## 0.4.4

### Patch Changes

- 7cc62cd: Expose the bundled applications in Xpert discovery with localized app descriptions, business categories, dedicated organization workspaces, and links to their Assistant templates. Keep portable and runtime metadata aligned, enable the Sites template for Xpert, and require compatible app configuration contracts.
