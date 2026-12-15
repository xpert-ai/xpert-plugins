# @xpert-ai/plugin-pptx-editor

## 0.2.2

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.2.1

### Patch Changes

- b9792b1: Fix overlapping text when entering slide text editing by reusing the authored text layout instead of overlaying a generic textarea. Keep browser selection stable during input and preserve paragraph breaks when saving. Reduce the slide navigation width and thumbnail spacing for a more compact presentation workspace.

## 0.2.0

### Minor Changes

- b56c01e: Add the PPTX Assistant capability and structured tools for native presentation creation, targeted revision-checked editing, validation, rendering and export resource cards. Add a bilingual catalog of 16 DSH template collections with 192 layouts and enterprise PPTX import and native composition through pptx-automizer, preserving source templates, masters, layouts and speaker notes. Route edits through the current content owner and make identical retries preserve subsequent human edits.

### Patch Changes

- b62ddf3: Use the shared Excel and PowerPoint file-type artwork for document Views and include its attribution in published packages.
- fa630d7: Generate version-bound presentation covers through Managed Queue and the isolated Browser Runtime, and attach authorized previews to PPTX resource cards. Recheck source access and revision when rendering or serving cached covers, isolate Sandbox Job identities by the requesting actor, and preserve file cards when preview generation is unavailable. Support both landscape and portrait covers and reject missing slide content before waiting for layout.
