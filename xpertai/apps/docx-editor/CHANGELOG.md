# @xpert-ai/plugin-docx-editor

## 0.6.1

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.6.0

### Minor Changes

- f6394c6: Add native DOCX project-file editing, conflict-safe saves, Assistant creation and targeted edits, enterprise content-control templates, and resource cards. Add a read-only PDF viewer with local rendering assets, navigation, text search, and original download for both hosts and collaboration spaces.

### Patch Changes

- eac2822: Align the SDK and contracts requirements with the existing organization/personal application scope configuration. Fix ESM test configuration and dependency transformation while retaining the separate TypeScript check, so clean installs can build and validate the DOCX Editor without local SDK links.

## 0.5.7

### Patch Changes

- 4c0a7c6: Publish application covers using the platform's marketplace screenshot inheritance. Keep App overrides optional, synchronize portable manifest versions, and verify runtime/manifest screenshot metadata and bundled image assets before publishing.

## 0.5.6

### Patch Changes

- 853dab2: Ship an atomic, repeatable PostgreSQL migration that converts legacy DOCX project and document references to UUID in place, preserving existing documents, versions, snapshots, operations, indexes, nullability, and foreign keys. Run the packaged migration before schema synchronization when upgrading an existing installation; invalid values or unsupported dependencies abort without changing data. Read runtime plugin level and artifact namespace from package.json.

## 0.5.5

### Patch Changes

- 7cc62cd: Expose the bundled applications in Xpert discovery with localized app descriptions, business categories, dedicated organization workspaces, and links to their Assistant templates. Keep portable and runtime metadata aligned, enable the Sites template for Xpert, and require compatible app configuration contracts.
