# @xpert-ai/plugin-maps

## 0.2.1

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.2.0

### Minor Changes

- a80b82a: Add a Maps application catalog entry linked to the live Maps Assistant, with localized setup and feature descriptions. Include a Chinese 16:9 marketplace cover, declare and package the artwork, and verify the runtime and portable app configuration together with the distribution assets.

## 0.1.1

### Patch Changes

- d479ad8: Add a right-side Maps Workbench and native MCP App sharing shadcn/ui + Tailwind React components. Support place/nearby search, linked markers and result trays, place details, driving/walking routes, pan/zoom and draft references with interchangeable AMap and Tencent providers. Keep credentials in scoped Connectors, revalidate Workbench Assistant authorization on every request, and provide separate live/demo Assistant templates. Requires the matching host View middleware runtime capability.

  Require plugin-sdk 3.22.0 and contracts 3.21.1 for the published View middleware runtime capability.
