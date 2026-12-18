# OpenTV Studio for Xpert

This community plugin brings the OpenTV project and canvas model into Xpert with the platform's standard Assistant template, Tool Provider, entities, and remote workbench view.

## Foundation milestone

The first milestone intentionally keeps the OpenTV UI behind a small remote-component boundary. Installing the plugin exposes an OpenTV Studio workbench with a project sidebar, graph canvas, tool status, and upstream revision badge. The sample graph is a visual smoke test for the plugin installation path.

The backend already uses Xpert entities and optimistic canvas revisions. The Assistant only receives Xpert tools such as `opentv_list_projects`, `opentv_create_project`, `opentv_get_canvas`, and `opentv_save_canvas`. OpenTV's standalone chat runtime is not embedded.

## Build

```bash
pnpm --filter @xpert-ai/plugin-opentv typecheck
pnpm --filter @xpert-ai/plugin-opentv build
pnpm --filter @xpert-ai/plugin-opentv remote:check
pnpm --filter @xpert-ai/plugin-opentv sync:upstream
```

The generated remote file is copied to `dist/remote/opentv.html` during build. The runtime serves that file through the Xpert view provider.

## Scope

- OpenTV's domain vocabulary and graph-oriented canvas are preserved.
- Xpert owns authentication, model invocation, Assistant conversations, storage, and lifecycle.
- Media generation, FFmpeg execution, MCP compatibility, and provider-specific credentials will be added behind the same adapter boundary.
- The plugin does not start OpenTV's Hono server or Electron sidecar inside Xpert.
