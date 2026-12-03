# 安装与使用

## 运行条件

- 支持此包公共 SDK 契约的 Xpert Pro，已就绪的数据库、API 与 Project 文件存储。
- 已加载支持 `managed-codex-native` 的 Agent Runtimes 插件；宿主支持通用 Provider 配置快照，Pro Computer 声明并执行 Codex 配置版本 1。
- 已授权且使用原生认证的云电脑 Codex Runtime；制作和独立执行审核使用同一预设解析出的 binding，以不同执行隔离审核。
- 云电脑能访问目标公开 GitHub 仓库和 npm，能运行 Node、Chromium、ffmpeg/ffprobe，并有中文字幕所需字体。制作任务负责在用户环境中安装或复用缺失工具。
- 可工作的 Assistant 模型配置和 Project 模型额度。

当前主机禁止原生 Pipeline 的 Runtime 节点直接启动 Computer，因此本包使用受支持的 Assistant 阶段执行器，再经 Project Tasks 派发 Codex。不要把云电脑 Runtime bindingId 填进 Pipeline 配置 bindingId。

## 构建、打包与部署

在 `xpertai` 执行 Nx build、test，并运行 package 的 `verify:dist`。打包包含 `dist`、技能、脚本、文档与 suite profile。生产安装必须能解析包声明的运行依赖；只有主机明确提供的 SDK、Contracts、TypeORM 与 Nest TypeORM 使用 host peer。

安装到已授权的目标实例时使用该主机的 `plugin:deploy:archive publish <package.tgz>` 或受支持的 `plugin:deploy:local`。凭据来自环境或 Keychain，不写入文档和包。按包声明的 scope 安装；遇到 `pending_restart`，重启对应 API，再用 archive verify 或 descriptor 确认运行版本与归档一致。

在 xpert-pro 工作区发布新的 Assistant suite：

```sh
corepack pnpm assistant:suite:init \
  --profile "$RELEASE_VIDEO_PACKAGE/profiles/release-video.json" \
  --api-url "$XPERT_API_URL" \
  --org-id "$XPERT_ORG_ID" \
  --workspace-id "$XPERT_WORKSPACE_ID" \
  --run-id "$RELEASE_ID" \
  --manifest-file "$PRIVATE_RECEIPT"
```

更新已安装 suite 时使用 `--refresh --installation-file <原 receipt> --manifest-file <新 receipt>`，保留原宣传视频 Assistant 身份及现有模型配置；恢复同一候选的中断发布使用 `--resume`，避免创建重复 Assistant。Profile 只有一个 `entry` Assistant，`roles` 和 `externalRoleKeys` 均为空。Pipeline 的 `coordinator` 是执行槽名称，绑定该 Assistant 的 ID；需求、调度、阶段执行与交付均由它负责。升级旧双 Assistant 安装时，旧协调助手断开连接但保留历史记录，已有流水线快照保持不变；后续配置选择原宣传视频 Assistant。可移植 profile 按插件名匹配当前已加载版本，suite 回执记录并固定实际版本；恢复发布仍使用精确回执，避免在 Changesets 升版后保留失效的版本常量。

当前阶段资源按 operation 固定且不可覆写。升级前应让已有 Pipeline 完成或通过平台完成取消，再安装并刷新 suite；不要在运行中替换包含不同 schema/skill 的包，否则旧 operation 再次准备资源会因摘要变化被拒绝。保留旧包与发布回执，不能通过覆盖已固定文件绕过检查。

## 创建与配置 Project

创建普通 Project 生命周期管理的专用类型：

```json
{
  "name": "仓库更新宣传视频",
  "workspaceId": "<工作空间 UUID>",
  "projectType": {
    "applicationKey": "@xpert-ai/pipeline-release-video:release-video",
    "projectTypeKey": "release_video"
  },
  "xpertIds": ["<已发布宣传视频 Assistant UUID>"]
}
```

请求 `POST /api/xpert-project`。随后读取 `GET /api/xpert-project/:projectId/pipelines/catalog?protocol=3`，确认 `release_video` 贡献存在，按返回的表单构造：

```json
{
  "requestId": "<本次配置请求 UUID>",
  "contributionKey": "release_video",
  "templateRef": "release_video.production@1.4.1",
  "assistants": {"coordinator": "<已发布宣传视频 Assistant UUID>"},
  "parameters": {}
}
```

请求 `POST /api/xpert-project/:projectId/pipelines/catalog/configure`，保存返回的 `bindingId`。示例中的 UUID 占位符必须替换，不能直接提交。本版本使用贡献定义的预算；仅当 catalog 的 `form.nativeModelBudget` 存在时才能提交预算覆盖字段，不能仅凭 binding 中有预算就传入该字段。

## 启动与结果

Assistant 先读取随包安装的 `release-video` skill，按需调用内置“向用户提问”。常用问题在 `references/requirements-intake.md`，文档模板在 `assets/requirements-template.md`。用户可以从对话描述需求、上传素材、直接编辑 Project Markdown，或指定已有 ContentDocument 的确切版本。助手把回答写进文档；模板的建议规格不能代替用户的选择。

`release_video_save_requirements` 保存 `video-briefs/*.md` 并展示文件卡片；新建时 `expectedHash=null`，更新时传上次读取的 SHA-256。`release_video_read_requirements` 返回原文、摘要、规格和缺失项；`ready=true` 后由同一 Assistant 调用 `release_video_start` 开工。协同编辑器管理的文件必须通过其文档能力编辑。

同样可通过授权 API 操作：`POST /api/plugins/release-video/projects/:projectId/requirements/save` 接收 `{path,markdown,expectedHash}`；`.../requirements/read` 接收 `{source}`。`source` 为 `{kind:"file",path:"video-briefs/requirements.md"}`，或 `{kind:"document",documentId:"<UUID>",revisionId:"<UUID>"}`。

请求 `POST /api/plugins/release-video/projects/:projectId/briefs`，body 为：

```json
{
  "requestId": "<本次制作请求的稳定 UUID>",
  "bindingId": "<上一步配置返回的 UUID>",
  "requirements": {
    "source": {"kind": "file", "path": "video-briefs/requirements.md"},
    "sha256": "<读取需求文件返回的 SHA-256>"
  }
}
```

重试同一次请求沿用同一个 `requestId`。新需求使用新的请求 ID。启动时固定文档和所列 Project 素材；启动前文件变更会拒绝旧摘要，启动后修改草稿不影响已固定输入。旧 API 的 `brief` 形式仍可重放，Assistant 的启动工具只暴露文档引用。完整规格、内容要求和偏好都维护在文档中；不要从提交标题推断已经发布或部署。

“必须包含”“禁止出现”“验收要求”的条目逐项进入独立验收。成片卡片同时提供源码、固定需求副本、验收报告和逐项检查文件下载。当前流程自动完成，不含分镜/样片人工暂停节点；修改需求后另开制作请求，原任务不会自动取消。详见 [文件需求设计](FILE_REQUIREMENTS.zh-CN.md)。

启动成功会返回 `briefId`、`instanceId`、`runId`、`roundId`。Project Tasks/Pipeline 视图显示阶段进度。可用 `GET /api/xpert-project/:projectId/pipelines/:instanceId/graph` 和 `GET /api/xpert-project/:projectId/task-graph` 查询真实执行状态。

每个阶段把固定的输入、输出 JSON Schema 和本包技能复制到 Project 的 `.release-video/stages/<operationId>/`，返回明确的 `skillPath`。云电脑读取这份版本固定的技能副本；不依赖桌面或 Workspace 技能自动同步。制作任务还会在云电脑安装 Remotion 官方 Skills，并记录来源和实际版本。

阶段结果必须有 `stage-result.json` 及其声明文件，且已成为正式接受的不可变 Project Task Artifacts。单文件不超过 10 MiB，以符合当前 Computer Artifact 导出链路的最小限制；制作任务应在交付前控制码率、剔除依赖缓存并检查文件大小。调研和分镜保留来源与 claim ID；制作交付 MP4、源码、封面及媒体报告；最终独立检查同一候选的视频摘要、完整解码和实际画面。

`stage-result.json` 本身通过 `delivery.paths` 导出，但不得列入自己的 `files` 数组要求自引用 SHA。导出后必须检查 `result.export.status=completed` 且每个请求路径都有不可变 Artifact 版本；`delivery.state=received` 仅证明结果信封被接收。源码包应剔除依赖和缓存，字体子集必须覆盖源代码实际使用的全部字形，包括装饰符号。

上游引用字段必须直接复制 `context.previousDigest`：分镜的 `researchDigest`、制作的 `scriptDigest`、审核的 `candidateDigest` 都引用完整封存证据，而不是文件 SHA。尤其 `candidateDigest` 不能填 MP4 哈希；MP4 哈希记录在媒体收据和文件清单。

审核失败会阻止完成。技术失败使用平台 retry，取消使用平台 cancel；不要写数据库状态或把终端退出成功当成视频验收成功。交付不包含自动发布到外部社交平台。

## 使用本次 Codex 登录认证

在授权云电脑的 Codex 连接设置中选择 native，并确认 authentication 为 authenticated。需要保留原生认证时不要选择 auto（认证缺失时可能选择 platform）或 platform。派发后核对实际 invocation 的 runner.connection.mode=native；历史验收曾验证该状态，当前候选部署后仍需重新核查。认证缺失或失效时先完成该云电脑的正常登录流程，不替换为 Model Gateway，也不把登录凭据写入 Project 文件、插件或报告。

## 成品交付

最终 review 通过并封存后，`release_video_submit` 自动发送已验收视频资源卡片，包含封面、播放入口和 MP4 下载。卡片绑定该次验收的不可变 ArtifactVersion；后续轮次不会替换历史卡片中的视频。打开和下载经过当前 Project 与 Artifact 授权。

`delivery.status=emitted` 表示卡片事件已发送；`unavailable` 只表示展示失败，已封存证据仍然有效。该 Assistant 可用原 `operationId` 和已验收 `taskId` 重复调用提交工具补发卡片，不新建任务或重新渲染。非最终阶段及未通过的 review 不发送成品卡片。
