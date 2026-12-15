# @xpert-ai/plugin-drawio

## 0.5.5

### Patch Changes

- 89e7225: Use the shared Hugeicons Free Stroke Rounded provider for generic remote-view
  controls, including Pencil's toolbar. Preserve existing icon names, theme
  inheritance, accessible labels and size/stroke overrides. Keep brand/plugin/tool
  marks, custom icons, colored file illustrations, document geometry and
  third-party editor internals unchanged. Retain the upstream MIT notice in
  self-contained view bundles.

## 0.5.4

### Patch Changes

- 0589f62: Fix communication with the bound draw.io editor in opaque sandboxed views. Validate the editor window and message origin, use export/xml for host-initiated scene reads, and accept supported XML save responses. Include the updated workbench bundle and editor-channel regression tests.

## 0.5.1

### Patch Changes

- 4c0a7c6: Publish application covers using the platform's marketplace screenshot inheritance. Keep App overrides optional, synchronize portable manifest versions, and verify runtime/manifest screenshot metadata and bundled image assets before publishing.

## 0.5.0

### Minor Changes

- 88c1f06: Publish refreshed application cover images and SVG/PNG icons, including bundled branding assets and marketplace screenshot metadata.

## 0.4.3

### Patch Changes

- 7cc62cd: Expose the bundled applications in Xpert discovery with localized app descriptions, business categories, dedicated organization workspaces, and links to their Assistant templates. Keep portable and runtime metadata aligned, enable the Sites template for Xpert, and require compatible app configuration contracts.
