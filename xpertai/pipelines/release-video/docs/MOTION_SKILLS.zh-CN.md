# 可复用的视频制作技能

## 目标与边界

用户安装本 Pipeline 和 Assistant 模板、授权自己的 Codex CLI 后，制作任务应能直接获得固定版本的 Remotion 指南、可参考的产品动效配方和视觉验收标准。技能属于这个业务插件；不向 Project、Pipeline binding 或 Xpert options 增加 coding 字段。视频仍由云电脑里的 Codex CLI 制作，沿用其原生认证。

## 集成方案

1. 官方 [Remotion Agent Skills](https://www.remotion.dev/docs/agents/skills)：锁定 `remotion-dev/skills` 的提交和文件摘要，制作阶段自动安装到视频工程的 `.agents/skills/remotion-best-practices`。该技能包含 create、markup、render、captions 等参考，执行时显式读取相关内容。安装器只获取技能文件，不运行远端安装脚本，不修改全局 Codex 配置。
2. [video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft)：随包提供 Apache-2.0 授权的三组镜头配方、对应 TSX、所需参考 fixture、来源与许可。选择集合展开、时间线推进、多角色协作三种表达。它们提供动作参考，最终品牌、文案、素材和产品事实来自当前任务。
3. Pipeline 自有 `motion-design.md`：连接调研、分镜、制作和独立审核，规定真实界面素材、中文可读性、阅读停留、动作表达和最终视频抽帧检查。模板默认自主制作，沿用现有 Pipeline 阶段和 Project Tasks 审核，不引入第三方工作流的额外审批、发布或编辑器服务。

调研和评审围绕当前主题、选用的产品表述与少量候选截图展开；不把整个仓库的图片盘点、无关文档通读加入验收前置条件。每条表述的所有部分仍须有证据，选用画面必须逐张核实；不使用的未知素材不阻塞已有的可靠证据。

## 分发与执行

现有 `release-video` 技能资源由模板声明依赖；每个阶段将完整技能目录写入当前 Project 的 operation 目录，Codex 按 `skillPath` 读取。分镜阶段使用随包动效参考；制作阶段在工程目录运行：

```sh
node <skill-directory>/scripts/prepare-motion-skills.mjs --project <video-project>
```

首次需要 Git 和 GitHub 网络；相同摘要的安装可直接复用。已有不同版本或用户改动会明确报错，不覆盖用户文件。离线准备可用 `--checkout` 指向锁定提交的本地 checkout，仍会验证提交和文件摘要。安装结果写入 `motion-skills-receipt.json`，制作记录携带该收据和 Remotion/浏览器/字体版本。

官方技能在云电脑安装，不在这个包里重新分发；随包镜头参考在 `references/shotcraft/UPSTREAM.json` 记录精确来源和修改范围。更新上游时同时更新固定提交、摘要和受影响的验证。

制作默认使用当前 Remotion 版本配套的 Chrome Headless Shell，通过 `npx remotion browser ensure` 准备；不因云电脑已有 Playwright 桌面浏览器就强制复用。先做有耗时记录的短片试渲染，再完整导出；异常慢速时保留日志、检查浏览器与资源条件并有界恢复。正片中的来源标签采用面向观众的简洁表达，完整证据限制留在制作与审核记录中。

视觉返工先试渲受影响的帧窗口，检查转场及端点后再输出候选。可以复用已核验片段，通过局部渲染、实测关键帧与时间戳的拼接，或经画质核查的高质量重编码完成修复；不把逐像素相同或零额外编码代际加入用户未要求的验收条件。首次独立评审应完整检查分镜中的每个切镜、淡出和交叉淡化，一次报告发现的实质偏差；过渡重叠与静止阅读画面的可读性分别核验。

验收清单的 `payload.findings` 只记录未解决缺陷：`verdict: "pass"` 必须配合空数组；存在未解决问题则为 `fail`。信息性观察、符合分镜的行为、已接受限制和已解决问题保留在 Markdown 报告中，说明证据与处理结论。导出前同时检查 JSON Schema 与此业务约束。只修正文档分类时复用原视频和有效媒体证据，更新报告与清单摘要后独立复审，无需重新制作视频。

## 本轮实施与验证范围

- 增加固定版本安装器、镜头参考和设计规范，更新模板版本与三个相关阶段的指导。
- 验证全新安装、离线复用、内容篡改拒绝、不覆盖已有技能、打包内容与 Project 文件传递。
- 构建、测试、生命周期加载及实际归档验证后，部署到本地 Xpert Pro 并刷新现有 Assistant suite，保留模型和账号配置。
- 以“XpertAI Project 概念及使用”为真实主题跑完流水线，检查视频事实、实际场景、字体、节奏、画面和媒体参数。测试记录、截图和成片保存在本地验收目录，不提交到代码仓库。
