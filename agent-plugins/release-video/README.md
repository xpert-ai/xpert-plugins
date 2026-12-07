# Release Video — Agent Plugin

通过导入文件包安装「仓库更新宣传视频助手」。同一个 Assistant 收集需求、调度方案准备，经人工审批后调度制作与一次独立成片评审，并发送可打开、下载的成片资源卡片。

本包没有 `package.json`、Nest Module、服务端入口、生命周期脚本或插件数据库实体。宿主需要支持 `xpertai` v3 Project 应用声明；安装本包无需重启 API。Skill 中的 JavaScript/Python/TSX 文件仅供授权的云电脑执行或用作素材，不在 API 中加载。

## 安装与使用

1. 将本目录打包为 ZIP，或使用 `node agent-plugins/scripts/quickstart.mjs --pack release-video`。在平台的 Agent Plugin 入口导入并发布到目标工作区。
2. 从导入包安装并发布 `release-video-assistant` 模板，选择可用的对话模型。其 Skill 依赖由标准模板安装流程固定和安装。
3. 第一次对话创建 `agent-plugin/release-video:production / release-video` 类型的 Project。在 Project 的 Pipeline 配置中选择本包模板，协调执行者选择这个 Assistant。配置需要项目管理权限，导入包不代替用户授权。
4. 宿主先具备 Computer 和 Codex runtime 提供方（当前由通用 Agent Runtimes 提供），再在云电脑连接中授权 Codex 原生账户，并选择用户要求的模型。Assistant 通过项目任务执行器目录选择已授权的云电脑 Codex，并在调度时传入所需模型；不包含账户、密钥、部署 ID 或 Model Gateway 设置。视频业务包不加载 Native Module，通用执行环境仍是平台的前置能力。
5. 发送真实视频需求。缺少的业务决定通过 Assistant 的「向用户提问」能力收集，常见问题保存在 Skill。TTS、音乐、依赖安装和渲染由云电脑 Codex 在已授权范围内解决。
6. 检查需求文档卡片、项目阶段与任务，再打开最终成片卡片。下载包括视频、源码、需求副本与验收材料。

## 文件协议

应用图标通过 `extensions.xpertai.interface.icon` 声明（内嵌 `assets/icon.svg` 的 data URI），封面复用 `appConfig.presentation.screenshots` 第一张图 `assets/cover.svg`。图片随 ZIP 分发，无需外部图床；宿主将包内封面转换为可显示的图片数据。

- `templates/`：一个 Assistant 的声明式模板。
- `xpertai/project.json`：Project type、各阶段交付文件名与评审要求。
- `xpertai/pipeline.json`：既有 Project Pipeline DSL，没有第二套调度器。
- `xpertai/document.json`：可选的需求目录与模板建议。
- `skills/release-video/references/stages/`：各阶段给 Codex 的任务说明。
- `skills/release-video/`：需求问题、事实调研、Motion/Remotion 技能、渲染与独立检查。

需求文档复用 `SandboxFile` 和 `present_files`。启动只需 `project_start_pipeline({context:{requirementsFile:"video-briefs/requirements.md"}})`，传入 Project 相对路径即可。素材路径和参考链接写在正文里，Codex 自行读取。

需求使用普通 Markdown 或文本。平台不复制或冻结需求，不要求哈希、结构化字段或素材登记。制作过程中可修改同一文件，Agent 重新读取、核对影响并调整工作；存在无法自行判断的用户意图时再提问。同一路径默认复用已有启动请求，明确要另做一版时使用新的 requestId。

默认采用两个工作节点和一个人工审批节点：**调研与制作方案 → 项目负责人审批 → 制作与交付**。方案阶段交付 `proposal.md`、`research.md`、`sources.md`、`storyboard.md`；负责人在“项目任务 → 流水线待办”中选择“通过并制作”“要求修改”或“取消制作”。审批等待只保存状态，不占用 Codex 执行，也不轮询模型。只有通过才派发制作。要求修改和取消会结束本次运行并保留文件与决定；修改普通需求文档后，以新的 `requestId` 发起修订方案，复用已有调研。

制作阶段读取获批方案，交付视频、封面、源码和媒体检查文件，复用已有 review 子任务独立检查一次成片；不另设流水线 review 节点，不评审评审者。主观听感需要用户确认时等待回答，继续同一候选。Assistant 的任务验收、聊天中的“同意”和负责人正式审批是不同动作。无需 `stage-result.json`、`payload`、业务输出 Schema 或额外 verdict 字段。已有运行保留原定义，新配置使用 2.4.0。

文件生成后，Assistant 使用已有的 `present_files` 和项目相对路径展示可打开、下载的文件卡片，不必等待评审或验收。尚未评审时在回复中说明即可。文件内容和业务质量由 Codex、独立评审及已有任务决策负责；文件展示与阶段推进相互独立。展示失败可重新调用 `present_files`，无需重新制作视频。

## Native 版本迁移

新包的应用身份和旧 `@xpert-ai/pipeline-release-video` 不同。新需求使用新模板和新 Project，不修改历史会话、任务、产物或 Native 数据表。已有 Native 执行先完成或明确取消，再停用旧 Assistant。旧安装的历史页面仍属于旧插件；卸载前应导出需要长期保留的历史交付。本文件包不依赖旧模块，也不会自动卸载其他环境中的旧模块。

## 真实需求示例

> 做一条 60 秒中文视频，向首次接触 XpertAI 的用户介绍 Project 是什么、解决什么问题、怎样开始使用。根据官方文档和经核实的仓库版本写文案。1920×1080、30fps，简洁有质感，包含动画演示、同步中文字幕、中文配音和背景音乐。用 gpt-6-astra 与现有 Codex 原生认证。先保存需求文档，必要时向我提问；视频生成后先提供可打开和下载的文件卡片，评审完成后告诉我结果。

## 来源与调研

直接在需求正文中写官方文档网址、仓库网址和可选的版本范围描述。概念视频可以只使用官方文档。精确提交号由制作执行中的调研环节解析，不能作为需求采集的前置条件。Codex 在 `sources.md` 中记录内容快照、时间戳和实际版本，后续制作使用已归档的证据。独立评审对照原需求检查事实、媒体参数和每条强制要求；平台不解释这些业务内容。

## 审批通知 / Approval notifications

本文件包通过 `appConfig.notifications.channels` 声明可选飞书和邮件提醒。初始化应用时选择实际飞书集成或组织／租户 SMTP；接收人自行绑定飞书账号、验证账号邮箱并设置通知偏好。外部通知默认关闭，方案审批仍显示为站内待办。飞书支持登录工作台审批或直接点击卡片；邮件仅提供登录后的审批链接。无需配置额外 Assistant 触发器，也不增加流水线节点。

The file package declares optional Feishu and email channels through `appConfig.notifications.channels`. Select the real bot or organization/tenant SMTP service during application setup. Recipients link their own identities, verify account email and control notification preferences. External notifications are off by default. Feishu supports a workbench link or direct card decisions; email links back to authenticated approval. No additional Assistant trigger, pipeline node or Native Module is required.
