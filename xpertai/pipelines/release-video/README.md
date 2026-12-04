# 仓库更新宣传视频 Pipeline

`@xpert-ai/pipeline-release-video` 把一个主题与固定 GitHub 提交范围转成有证据、可编辑、可独立验收的宣传视频。

```text
主题 + 仓库版本 → Assistant 按需提问 → Project 需求文档
  → 固定文档与素材版本
  → 调研实际 diff → 宣传文案与分镜
  → 云电脑 Codex CLI 安装 Remotion Skills、制作并渲染
  → 独立检查固定候选 → Project 中交付 MP4 与源码
```

Xpert 原生 Project Pipeline 负责阶段、任务、执行、重试和证据。同一个 Assistant 收集需求、启动流水线、派发云电脑 Codex 任务并交付成片；视频在云电脑中生成。此包不使用 Xpert Motion 功能。

实施、视频制作和独立执行审核均选择已授权的 `provider=codex-computer` 运行时。独立审核通过另一次执行检查固定候选实现，可复用同一 Codex binding，无需切换 Claude 或其他 CLI。用户指定 `native` 认证时，各次执行沿用已登录的原生认证；认证不可用则明确报错，不回退 Model Gateway。

- [实施计划](docs/PLAN.zh-CN.md)
- [安装与使用](docs/USAGE.zh-CN.md)
- [文件需求与交付设计](docs/FILE_REQUIREMENTS.zh-CN.md)
- [常见问题与需求收集](skills/release-video/references/requirements-intake.md)
- [需求文档模板](skills/release-video/assets/requirements-template.md)
- [Coding CLI 默认配置](docs/CODING_DEFAULTS.md)
- [默认配置验收记录](docs/CODING_DEFAULTS_ACCEPTANCE.md)
- [固定提交示例输入](docs/example-brief.json)
- [可移植 Assistant suite](profiles/release-video.json)
- [云电脑制作技能](skills/release-video/SKILL.md)

支持一个公开 GitHub 仓库、完整提交 SHA、10–180 秒 H.264 MP4。主题、受众、视频规格和特殊要求维护在需求文档中；模板提供 60 秒、1920×1080、30 fps、无音频的建议规格，缺失选择由 Assistant 通过“向用户提问”收集。配音、音乐、工具安装和技术修复由云电脑 Codex 自行完成；凭据使用其执行环境已有授权，平台不代管或转交 TTS 凭据，也不替 Codex 调试。可使用满足质量与许可要求的本地语音模型。需求保存即返回校验结果；派发后结束协调回合，由任务完成事件恢复。启动后固定文档和素材；当前采用自动完成流程，不含分镜/样片人工暂停节点。最终卡片提供视频、源码、固定需求和验收文件。

Computer 产物导出要求每个文件不超过 10 MiB（10485760 字节），MP4 与源码归档分别受此限制。`stage-result.json` 的 `files` 仅列其他交付物，不包含清单自身；清单通过 `delivery.paths` 单独导出，其哈希由交付 Artifact 记录。

从 `xpertai` 工作区执行构建与测试：

```sh
corepack pnpm exec nx run release-video:build
corepack pnpm exec nx run release-video:test
```

包的安装、实际加载、Assistant 发布以及真实视频验收是不同状态；历史验收记录见 `docs/ACCEPTANCE.zh-CN.md`（0.0.2/0.0.3）与 `docs/CODING_DEFAULTS_ACCEPTANCE.md`（已被替代的 0.0.4 方案）。当前 Provider 预设方案需单独部署和验收。

## Motion skills

The template includes product-video direction and three attributed video-shotcraft motion recipes. Cloud Codex installs the pinned official Remotion skill through the bundled installer; existing matching files are reused, and user changes are never overwritten. See [integration and distribution](docs/MOTION_SKILLS.zh-CN.md).
