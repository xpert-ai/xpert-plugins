# Xpert shadcn-vue primitives

Shared Vue UI primitives for Xpert remote component bundles. The package follows the shadcn-vue source-ownership model: generated Vue SFC sources stay in this package, and consuming plugins import the compiled package entry.

```ts
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger
} from '@xpert-ai/plugin-shadcn-vue'
import '@xpert-ai/plugin-shadcn-vue/style.css'
```

The package was initialized with the official `shadcn-vue` CLI. Run `pnpm shadcn:add <component>` from this directory to add additional registry components, then export the generated component from `src/index.ts`.

Remote bundles that already provide app-specific theme CSS may import only the component entry and style the emitted `data-slot` nodes locally.

## Icons

Import generic UI icons from `@xpert-ai/plugin-shadcn-vue`. Shared controls and
Pencil's toolbar use Hugeicons Free Stroke Rounded: `currentColor`, a default
stroke width of `1.5`, and rounded caps/joins. Existing control names, SVG
attributes, event handlers, slots and explicit size/stroke overrides remain
supported; unlabelled icons are decorative. The provider retains the upstream
MIT notice in self-contained remote bundles.

Map icons added by the shadcn-vue generator to `src/icons.ts` rather than adding
direct Lucide imports. Do not migrate third-party editor internals, document
geometry, brand/plugin/tool marks, custom icons or colored file illustrations.
After building both shared UI packages, run `test:ui-icons` at the repository root.
