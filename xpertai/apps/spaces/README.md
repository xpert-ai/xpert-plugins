# Xpert Spaces

A **Project content library** delivered by `@xpert-ai/plugin-spaces`. Every project type can use **Project → Library** without configuring an Assistant. `platform/space` remains a writing-oriented preset; other projects keep their business type, files, members, and lifecycle. First authorized use creates one Space metadata record per Project, with no companion project or separate file volume.

For Agent use, enable **Collaborative space** in Assistant capabilities, publish, and bind the Assistant to the project. ChatKit and the Project page use the same content. Agent tools retain middleware, binding, and membership checks; human access uses Project permissions independently. AI actions are hidden when no Assistant host is present.

Install a matching platform with the `project.content` slot, content commands, and host-provided NestJS peers, plus `@xpert-ai/plugin-markdown-editor` for Markdown. The remote UI uses React, shared shadcn/Radix, Tailwind, and host theme tokens. Other editors must register Project-host views; a format provider alone does not guarantee its UI can open in this surface. Unavailable editors do not cause conversion or copying of native resources.

## Public project libraries

Upgrade the host to a version that understands manifest visitor access before installing this system plugin. Review changes to declarations and handlers on each upgrade. They can affect all existing and future public projects that use the View. The platform verifies the system installation and applies project policy and resource checks on each request. Removing a declaration takes effect when the updated provider is loaded.

The Project manifest in [src/view.ts](src/view.ts) opts in the View, `folder.list` and `page.read`. The restricted reader lists folders and previews committed Markdown from the current project without initializing storage. Previews are bound to a single `itemId`, the plugin's registered content provider and the Markdown model. Drafts, history, trash, collaboration, configuration and mutations remain unavailable through the library. Attachments retain their separate Files permissions. Assistant hosts do not inherit these declarations.

Documentation: [overview](docs/index.mdx), [quickstart](docs/quickstart.mdx), [architecture and validation](docs/architecture.mdx), [formulas and child pages](docs/math-subpages.mdx), [live collaboration](docs/collaboration.mdx).

```sh
corepack pnpm exec nx run @xpert-ai/plugin-spaces:build
corepack pnpm exec nx run @xpert-ai/plugin-spaces:typecheck
corepack pnpm exec nx run @xpert-ai/plugin-spaces:test
```

Build bundles the shared UI; run the repository lifecycle harness and metadata check before deployment. No credentials or installed instance ids belong in this package.

The Project can bind an internal knowledge base for keyword indexing and authorized search. Feishu imports create text copies with provenance; source changes do not synchronize automatically. Semantic search configuration, scheduled upkeep, rich DOCX/PPTX editing, cross-node acceptance and broad Office fidelity require separate work.
## 文档导航约定

点击页面先执行 `document.open` 准备资源，再调用 `workbench.content.resolve` 获取注册编辑器，最后通过 `workbench.navigation.open`（`target: workbench.view`）在当前容器打开。两条客户端命令均须在 manifest 声明。不要硬编码 Markdown viewKey、修改宿主 URL，或回退到会打开外层工作区的旧 `workbench.content.open`。`remote/bridge.ts` 保留了响应校验与过期 scope 保护；对应回归见 `tests/content-navigation.test.ts`。
