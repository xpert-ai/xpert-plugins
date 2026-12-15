---
'@xpert-ai/plugin-canvas': patch
'@xpert-ai/plugin-code-review': patch
'@xpert-ai/plugin-cut': patch
'@xpert-ai/plugin-db-studio': patch
'@xpert-ai/plugin-docx-editor': patch
'@xpert-ai/plugin-drawio': patch
'@xpert-ai/plugin-excalidraw': patch
'@xpert-ai/plugin-lucidchart': patch
'@xpert-ai/plugin-maps': patch
'@xpert-ai/plugin-markdown-editor': patch
'@xpert-ai/plugin-meetings': patch
'@xpert-ai/plugin-motion': patch
'@xpert-ai/plugin-office-editor': patch
'@xpert-ai/plugin-pdf-viewer': patch
'@xpert-ai/plugin-pencil': patch
'@xpert-ai/plugin-pptx-editor': patch
'@xpert-ai/plugin-presentation-studio': patch
'@xpert-ai/plugin-sites': patch
'@xpert-ai/plugin-spaces': patch
'@xpert-ai/plugin-story-studio': patch
---

Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
controls, including Pencil's toolbar. Preserve existing icon names, theme
inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
marks, custom icons, colored file illustrations, document geometry and
third-party editor internals unchanged. Retain the upstream MIT notice in
self-contained view bundles.
