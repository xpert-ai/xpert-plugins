# Canvas

Canvas 是面向 Xpert 和 data-xpert 的 Agentic 可视化工作空间。它把 tldraw 无限画布、人工可编辑的 Workbench、Canvas Assistant 模板和 Agent middleware tools 组合在一起，让用户和 AI 可以在同一个画布里完成创意规划、图片生成、标注反馈、版本审阅和持续迭代。

当一次对话需要“可共同编辑的视觉载体”时，Canvas 就很适合使用：项目规划板、情绪板、线框草图、图片评审、AI 图片占位框，以及需要保留版本记录的白板协作，都可以沉淀在 Canvas 里，而不是散落在一次性的聊天附件中。

## 产品亮点

- 无限画布：适用于白板、视觉规划、情绪板、线框图和图片看板。
- Canvas Workbench：支持人工审阅、直接编辑、标注、版本浏览、版本恢复、导入和导出。
- Canvas Assistant：把当前画布、选中图形、插入目标和视口快照带入 Agent 对话，让 AI 理解用户正在看的内容。
- AI 图片占位框：用户可以先框定图片位置和比例，再让 Agent 生成图片并精准填入。
- Agent middleware tools：支持仅创建画布元数据、用简化 DTO 分阶段创建 Shape、定向更新已有 records、插入图片、渐进式查询、更新状态、记录失败，以及发布和撤销受治理的 Artifact 链接。编辑类 Agent 工具只更新工作副本，不创建版本。
- 工具契约强制渐进式披露：`canvas_get_document` 只返回计数和 revision，`canvas_list_records` 每页最多返回 40 条摘要，`canvas_get_record` 只展开一个精确记录；Agent 写入前必须统计全部创建、更新和删除操作，超过 12 条硬上限时先拆成语义阶段，每阶段优先控制在 6–8 条，并获得供下一阶段继续使用的紧凑收据。新建 `text`、`geo`、`note`、`frame` 和 `arrow` 时只需提交简化 DTO，服务端负责生成 tldraw ID、父页面、合法索引、默认属性和 richText。
- 平台 Collaboration/Yjs 是实时内容的唯一权威：Workbench 和 Agent 的修改按 tldraw record 合并，并实时流入所有已打开的 Canvas 会话。
- 实时显示协作者和 Agent presence；关键节点仍可保存显式版本，视口快照继续写入 Xpert 工作区供视觉检查。
- 人工控制 Artifact 分享：把已同步的 tldraw revision/page 绑定后排队，在平台 sandbox-browser 池中渲染并发布自包含只读查看器；不会创建 Canvas 版本，也不会新增重复的发布模型。

## Spaces 项目资料库

启用 Canvas 和 Spaces 两个系统插件。将 Canvas 的 `projectLibraryMode` 配置为 `create` 并重启 API 后，进入「项目 → 资料库 → 新建 → 白板」。可从当前文件夹创建，也可从白板分类或项目链接重新打开。独立项目资料库无需绑定 Assistant。在 ChatKit 内，请先选择已绑定的项目，再从「协作空间 → 白板」打开。无论 Assistant 是否启用了 Canvas 工具，资料库都按需加载独立的单板编辑器（`canvas__canvas_board`）。要让 Assistant 直接在原件绘制，请为绑定的 Assistant 同时启用 Spaces 和 Canvas 中间件。通用画布工作台仍独立可用。平台目录保存原件引用，内容由 Canvas 和平台 Yjs 共同管理，编辑器收到写入确认后才显示已保存。断线时保留当前窗口内尚未确认的修改，重连前请勿强行关闭窗口。

本地 ChatKit 的沙箱 iframe 使用 `about:srcdoc`，没有 localhost 主机名。开发时在 Canvas 目录执行 `pnpm build:local`，再让平台直接加载该工作区构建（部署时跳过重复构建）。开发资源不会打入 npm 包，生产环境忽略它们，普通构建会清除它们。生产部署请配置有效的 `TLDRAW_LICENSE_KEY` 或 `XPERT_TLDRAW_LICENSE_KEY`。

| 访问者 | 打开原件 | 新建与共编 | 发布或撤销公开快照 |
| --- | --- | --- | --- |
| 项目 owner、manager | 可以 | 可以 | 可以 |
| 项目 editor | 可以 | 可以 | 不可以 |
| 项目 member | 只读 | 不可以 | 不可以 |
| 匿名持链接者 | 不可以 | 不可以 | 只能查看该次发布的图片 |

配置默认是 `off`。切到 `view` 可停止新建，保留已有白板的项目访问和编辑。切到 `off` 会停用项目入口及公开查看，保留数据。需要永久废止链接时，先在白板上撤销。

### 公开当前页

宿主和 SDK 需支持 `sharing.projectAccess = 'public-snapshot'` 和 `ArtifactShareInput.expectedActiveLinkId`。本地构建请参考[链接本地平台包](../../../docs/local-platform-packages.md)。正式发布前需将 SDK 的 peer 依赖、开发依赖及锁文件更新到包含这两项变更的已发布版本。

平台统一存储图片、固定版本及分享链接。可通过平台的 `PUBLIC_BASE_URL` 或 `ARTIFACTS_PUBLIC_BASE_URL` 设置访客可达的 HTTPS 地址，默认使用 API 地址。仅回环地址允许 HTTP。反向代理应将 `/artifacts/share/:slug` 转发给 API，并在日志中隐藏链接。项目白板的 HTML 导出不允许另行发布 PUBLIC 链接。

选择「公开快照」并确认后，浏览器渲染当前页全部图形，包括视区外的内容。服务端校验管理角色、原件、修订、页面和图片格式，解码后重新编码 PNG。服务端信任管理者提交的像素，不会再次渲染白板来逐像素比对。Base64 输入最大 8 MiB，单边最多 4096 像素，总计最多 800 万像素。访客不能读取图形源数据、其他页面或协作会话。

每块白板只保留一个有效的公开快照。点击「复制项目链接」不会授予匿名访问权。项目所有者和管理者可重新打开对话框复制当前有效的链接。重发会替换旧链接，编辑原件不会自动更新快照。撤销阻止后续读取，已经打开或另存的副本仍可能存在。

## 效果截图位

后续可以把产品截图放在这里。下方路径只是建议占位，替换成实际图片即可。

| 位置 | 建议素材路径 | 截图内容 |
| --- | --- | --- |
| Workbench 总览 | `assets/screenshots/workbench-overview.png` | 左侧画布列表、中间 tldraw 画布、顶部工具栏、右侧版本和日志面板。 |
| AI 图片占位流程 | `assets/screenshots/ai-image-holder.png` | 选中的图片占位框，以及 Agent 生成并插入后的图片效果。 |
| 标注评审 | `assets/screenshots/annotation-review.png` | 箭头、文字标注和批注意见如何成为 Agent 修改依据。 |
| 版本历史 | `assets/screenshots/version-history.png` | 已保存版本、恢复操作和当前版本状态。 |

## 典型流程

1. 从用户需求、模板提示词、导入的 tldraw 快照或 Workbench 操作创建画布。
2. 用户在 Workbench 中绘制、排版、标注，record diff 通过平台协作会话同步；后台自动保存只维护视口图片、选区和查询投影。
3. 用户选择图片占位框、批注、图形或页面区域，并让 Canvas Assistant 基于当前选择继续处理。
4. Agent 先读取摘要，只分页查询下一步需要的 records，再分阶段提交有界补丁；Yjs update 被接受后会立即出现在打开的 Workbench 中。
5. 到达评审节点时，由人工在 Workbench 版本面板点击“新建版本”，之后可以恢复历史版本或追踪修改记录。
6. 个人白板可在“分享”面板中操作，或明确要求 Agent 发布固定 Artifact 快照，也可以让一个稳定链接跟随最近一次明确发布的 Artifact 内容；公开链接必须二次确认。

## 在 Xpert 中的组成

- Workbench view：面向人的交互界面，用于创建、编辑、标注、导入导出、版本管理和审阅画布。
- Canvas Assistant：开箱即用的可视化工作流助手模板，适合图片生成、图片放置和基于标注的修改。
- Agent middleware tools：面向 Agent 的结构化自动化能力，用于安全地创建文档、更新记录、插入图片、发布或撤销受治理的 Artifact 链接，以及记录失败。
- 可安装 skill：指导 Agent 正确使用 Canvas 上下文、选区数据、视口快照和图片插入目标。
- 工作区快照：当前视口图片保存到 `files/canvas/documents/{documentId}/snapshots/current.png`；显式版本的图片保存在 `files/canvas/documents/{documentId}/snapshots/versions/`。
- Artifact 分享：Managed Queue 只传 export id；版本化的 `canvas.export` Sandbox Action 通过 Workspace Files 读取权威快照，在 Playwright 中使用 tldraw 渲染，并返回经过完整性校验的 portable file reference。Artifact、ArtifactVersion 与持久链接仍由平台持有；`CanvasArtifactExport` 只保存异步任务状态和执行证据。

## 适合场景

- 产品和项目团队把模糊想法整理成共享视觉计划。
- 设计和内容团队基于人工标注持续迭代 AI 生成图片。
- Agent 需要长期可编辑的视觉记忆，而不是一次性的聊天图片。
- 审阅流程要求每一次 AI 修改都可查看、可恢复、可追踪。

## 包含的插件能力

- 面向 Xpert 和 data-xpert 的 Marketplace app 元数据。
- Canvas Workbench 扩展视图。
- Canvas Agent middleware。
- Canvas Assistant 模板。
- 位于 `skills/` 下的 Canvas Agent Skill。
- 位于 `assets/` 下的 logo 和 composer icon。

## 验证

```bash
pnpm test
pnpm build
```

### 本地浏览器验收

将 `XPERT_PLATFORM_PATH` 指向已安装 Playwright Chromium 的宿主源码，执行 `node scripts/test-board-image.mjs`。离线测试检查导出的 PNG 是否包含视区外的两个中文标签，并核对原件的选区和镜头未变。ChatKit 沙箱通过当前页的只读副本生成快照，字体可能回退到系统字体。当前页含嵌入式 iframe 或视频时，此方式暂不支持发布。

在 macOS 本机安装宿主的 Playwright Chromium，设置 `XPERT_PLATFORM_PATH` 指向宿主源码，`CANVAS_E2E_FIXTURE` 指向权限为 0600 的私有 JSON 文件。使用隔离测试项目，在文件里提供 `org`、`project` 和 `users`。`users.owner`、`users.editor`、`users.reader` 各含一个 `email`，密码保存在钥匙串服务 `xpert-spaces-test-password`，reader 对应项目 member。默认连接本机 API 3333 和 Cloud 4300，可通过 `XPERT_API_URL` 与 `XPERT_WEB_URL` 覆盖。使用简体中文界面，将公开链接地址设为 API 同源。运行 `node scripts/project-whiteboard-acceptance.mjs` 将创建测试白板，验证三人共编和只读限制、发布合成图片并撤销链接。测试白板会保留在隔离项目中。

### 协作生命周期兼容

Canvas 使用不带依赖补丁的 tldraw 5.6.0，需要 Node.js 22.12 或以上。编辑器销毁后的字体加载由上游处理。同版本 `@tldraw/assets` 的全部语言翻译随插件打包，通过公开的 `assetUrls` 接口以 data URL 加载，打开和切换语言不再依赖翻译 CDN；构建时检查资源版本及目录完整性。回归检查覆盖字体销毁、翻译加载，以及 5.1.1 白板的迁移、保存与重开。字体、图标等其他资源保持既有加载方式。

工作台按请求序号忽略晚到响应；主题更新保留当前画布，宿主实例或授权作用域变化则先清理旧编辑器和协作会话，再加载新资源。
