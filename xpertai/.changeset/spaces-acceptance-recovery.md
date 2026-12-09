---
'@xpert-ai/artifact-tool': patch
'@xpert-ai/plugin-office-editor': patch
'@xpert-ai/plugin-markdown-editor': patch
'@xpert-ai/plugin-spaces': patch
---

Accept UTF-8 BOMs in XLSX XML parts so Office imports and opens valid workbooks without changing the source bytes.
Resolve Office's shared XLSX implementation through the workspace dependency so clean installs test the same implementation that the release packages together.

Reconnect retained Markdown tabs after context changes and reload clean documents after an epoch change. Preserve unsaved and in-flight edits without replaying them into a new context or restored version.

Show upload errors inside the Spaces import dialog, reject empty and oversized files before creating resources, and avoid re-uploading completed files when retrying a partially completed selection.
