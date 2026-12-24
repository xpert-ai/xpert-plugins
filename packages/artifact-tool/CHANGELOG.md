# @xpert-ai/artifact-tool

## 0.1.2

### Patch Changes

- 1abd8f8: Mark the xpert-artifact CLI entry point as executable so it can be invoked directly from the package source.
- 63bdf53: Accept UTF-8 BOMs in XLSX XML parts so Office imports and opens valid workbooks without changing the source bytes.
  Resolve Office's shared XLSX implementation through the workspace dependency so clean installs test the same implementation that the release packages together.

  Reconnect retained Markdown tabs after context changes and reload clean documents after an epoch change. Preserve unsaved and in-flight edits without replaying them into a new context or restored version.

  Show upload errors inside the Spaces import dialog, reject empty and oversized files before creating resources, and avoid re-uploading completed files when retrying a partially completed selection.

## 0.1.1

### Patch Changes

- d6dd7b5: Add the spreadsheet SDK and CLI for native XLSX authoring, formula calculation,
  revision-checked cell edits, preserved charts and tables, and PDF/PNG previews.
  Publish the shared package through the official xpertai release workflow.
