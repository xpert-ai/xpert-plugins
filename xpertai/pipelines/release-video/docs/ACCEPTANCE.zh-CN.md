# 实际部署与验收记录

> 历史记录：以下结果只适用于记录中的 0.0.2/0.0.3 候选，不代表当前 Provider 预设方案已部署或通过真实验收。

日期：2026-12-01。实现从 xpert-pro 启动的本地平台和已有云电脑完成。真实示例完整流水线已于 15:16:59 UTC 核实完成：四个阶段及 accepted 终点均 completed，round completed，无未解决提醒和活跃任务。最终加固包的部署回执在文末追加。

## 包与检查

- 包：`@xpert-ai/pipeline-release-video`；首个实际运行版本为 `0.0.2`，交付加固版本为 `0.0.3`。
- `0.0.3` Nx build 通过，28 个编译文件与源码摘要匹配；15 项领域/HTTP 检查与 10 项媒体检查（合计 25 项）全部通过。
- 元数据静态分析器不识别 `z.object(...).parse(createRequire(...))`，因此返回三项来源分析提示；源码与 dist 实际均从本包 package.json 读取 version、level、artifactNamespace，生命周期加载及归档导入另行核对，未为静态分析限制改写有效实现。
- `0.0.3` plugin-dev-harness 对构建产物的 Nest 加载与关闭通过。ORM 使用 harness mock，不代替实际平台数据库验收。
- `0.0.2` 归档经过隔离生产依赖导入检查、受支持 archive publish、API 重启和唯一服务实例 archive verify；真实数据库和阶段工具均已执行。该归档 SHA-256 为 `d8994ebe25e46d54da58c21cb0692462840606f02d4ff28e987b4ce545c32a6d`。
- 两个 Assistant 已通过 suite CLI 发布；更新使用原安装回执刷新同一组身份，保持既有模型配置。
- 最终归档安装与加载结果以发布目录的 archive verify 回执为准；不将构建或打包成功当作加载成功。

## 固定真实示例

- 仓库：[xpert-ai/xpert](https://github.com/xpert-ai/xpert)。
- 范围：`580014f80cabba19c5a30ce9afc042fad02066d5..5a1b0518160bc61c00d9ac9b9fecec9a4d953aee`。
- [实际提交及 diff](https://github.com/xpert-ai/xpert/commit/5a1b0518160bc61c00d9ac9b9fecec9a4d953aee) 经 GitHub 连接器核实，云电脑再独立研究。
- 主题：工具调用进度更易读。18 秒、1280×720、30 fps、简体中文、无配音；6 个场景，5 个证据支持的变化。
- 不宣称该提交已发布，也不虚构性能提升。场景中模拟界面明确标注“示意”。

| 阶段 | 观测结果 |
| --- | --- |
| research | 读取真实提交、6 个变更文件，输出报告与证据；独立 execution review、正式接受和领域提交均完成 |
| script | 输出 6 个分镜，逐项引用 claimIds，时长合计 18 秒；以 native Codex 重新独立审核并正式提交 |
| produce | 云端 Codex 安装官方 Remotion Skills、建立工程并渲染；精简源码与补齐字体后，五个 Artifact 导出完成，独立审核、正式接受与领域提交完成 |
| review / accepted | 完成媒体与内容复核、22 帧目视检查和独立执行审核；candidateDigest 误填已受控修复，清单和说明已重新独立复核通过；最终审核运行依据真实停止证明结算为 succeeded；15:00:34 UTC 正式接受 summary，领域提交返回 submitted=true、verdict=pass，15:16:59 UTC 实测 review 与 accepted 均 completed |

## 真实媒体与工具链

- Codex CLI 0.159.2；Node 24.22.1；npm 11.19.1；Remotion 4.0.548。
- 云电脑自行安装 `remotion-dev/skills`，computedHash 为 `a3fa3a2e4dec900c3d77face87276c75888da901cf65f4c3ce5581ce7880f521`。没有调用 Xpert Motion、其 Assistant、插件或渲染队列。
- Chromium 156.0.8078.4；ffmpeg 7.0.2-static；ffprobe 4.0.2-static。命令、版本与执行身份保存在私有验收回执和源包重建说明。本次在 arm64 主机运行 amd64 Computer 仿真，渲染耗时不应作为原生硬件的性能基线。
- 成片：162,126 字节，H.264/avc1、1280×720、30 fps、540 帧、18 秒、无音轨。
- MP4 SHA-256：`59da4069d3f278b57e831cd0ee07eab2982e78d1c29dac7f0227c78d2bda3f84`。
- 完整解码和捆绑 inspector 通过。独立审核真实抽取开头、场景切换、结尾帧并查看拼图，中文可读、无明显裁切。主协调任务也查看了实际审核帧。
- 因源码归档修复而产生的后续候选保留同一 MP4、封面和媒体收据字节，不重新渲染已通过的成片。

## 本次认证与审核独立性

用户要求 Codex CLI 沿用本次认证、不使用 Model Gateway。Computer CLI 状态接口返回 preference.mode=native、connection.mode=native、revision=2、authentication=authenticated。最终采用的实施与审核执行必须逐条核对实际 `handle.runner.connection` 及不存在 gateway grant；仅有模板提示词不足以证明认证模式。未读取、复制或写入凭据。最终审计共 21 次云端执行，其中 19 次 native Codex；另两次误派的 platform Claude 均已取消，未计入接受证据。审计时没有仍在运行的云端执行。

script 的第一次审核曾被旧协调模板误派给 Claude Computer，出现两次 platform 连接执行；两次均已取消，未纳入最终阶段接受证据。保留这一历史事实。随后以同一授权 Codex binding 创建新的实施与独立审核执行；不通过更换 CLI 实现“独立性”。0.0.3 明确限定全部实施、制作、审核为 codex-computer，沿用用户要求的 native 认证；失败不得回退到 Model Gateway。

## 实际故障、修复与防回归

1. `0.0.1` 缺少资源发现 manifest，模板 setup 无法找到 skill。补齐 `.xpertai-plugin/plugin.json` 和打包校验后发布 `0.0.2`。
2. 当前 catalog 表单不暴露预算覆盖字段；配置按实际表单省略该字段。不能因 binding 有预算就向 configure 传不存在的表单字段。
3. 初次启动遭遇已有 Computer 与主机配置的镜像不匹配；恢复实际绑定镜像，并补齐已存在的 seccomp 配置后，使用原生 retry 恢复。没有更换用户环境、清空持久 home 或修改数据归属。最初失败实例的取消回执仍未形成终态。只读核实对应线程 idle、runControl=null、runs=[]，实际执行不存在，没有继续运行的 Assistant/CLI。平台在 dispatchStartedAt 写入后、execution 建立前拒绝启动，因缺少终态控制证据而无法结算取消；公开 cancel/retry/reconcile 不能补齐此证据。保留为平台恢复问题，不伪报已取消。
4. 首次源码归档 15,607,017 字节，超过 Computer 导出的 10 MiB，实际第 4 个文件读取失败。ProjectFiles 写入上限 25 MiB 不代表完整交付链路上限。0.0.3 将所有 schema、制作说明与校验统一为 10 MiB。
5. 协调器一度将 `delivery.state=received` 误认作文件导出成功。领域提交因缺少已接受的 manifest Artifact 拒绝完成，未让无文件证据的任务进入下一阶段。0.0.3 要求 `result.export.status=completed` 且每个请求路径有不可变 Artifact 版本。
6. 修复归档与 manifest，`files` 不要求 manifest 自身哈希；清单自身由平台 Artifact 记录。首次精简归档已成功导出全部五个文件，但独立审核又发现字体子集漏了 U+22A3，受控修复后归档为 94,273 字节，149 个码位无缺失，独立安装依赖、构建和字体子集重建均通过；13 帧比对无实质视觉偏差，保留媒体原字节。跨重建压缩帧哈希不同作为已知限制，不引入用户未要求的逐像素等价门槛。
7. 给活跃协调器追加纠正时，queue 只保存消息，需客户端以普通 send 消费；后台子任务完成续跑不自动消费 queue。改用带当前 executionId 的 steer 并确认 checkpoint 中出现纠正，不以 HTTP 201 作为消息已消费证明。

8. 最终审核误将 MP4 SHA-256 写入 `payload.candidateDigest`。实际该字段要求 `context.previousDigest`（完整上游 produce 封存证据摘要），领域校验正确拒绝提交。已在原任务内修复清单，并补充报告中两种摘要的说明，再由 native Codex 独立复核通过。0.0.3 的阶段 schema 将该字段固定为实际上游摘要的 JSON Schema const；Ajv 回归验证本次真实误填会被拒绝。阶段 prompt、技能和错误消息也明确这一区别。首个未部署的 0.0.3 候选已退役保留，最终归档包含此修复。

9. 最终独立审核已输出 pass，但原 supervisor 未留下完整清理回执；Docker exec ExitCode=143、PID 消失不足以证明所有后代停止，平台正确保留 unknown。首次清理失败时 native 租约尚余约 94 秒，不能归因为认证过期。14:20:50–14:20:57 平台到期回收整个旧容器，Docker 404 构成旧 generation 的真实停止证明。通过公开 API 重启同一环境后，持久 home 与原 native connection revision=2、authenticated 均保留，未重新登录或读取凭据。随后暴露运行时 adapter 的已保存成功结果与取消状态不一致问题。修复候选 0.3.2 曾安装加载，但旧执行受 provider version pin 保护返回 409；因此通过公开归档接口恢复原 0.3.1（89 个归档文件与旧安装逐字节一致）。本次在 xpert-pro 修正通用收尾逻辑：已有 reportedOutcome 时使用原 pinned strategy.inspect 继续验证清理，不重复发送 cancel；保留原控制意图、版本、目标、完整停止证据与 CAS 校验。两套定向回归 50/50 通过，原 runtime 测试套也通过，独立代码审核无阻断。14:58:41 UTC 原审核 invocation 正式结算为 succeeded，控制证明绑定原 invocation、run、session、target 和 Docker exec。保留原 native revision=2，未修改数据库或伪造回执。

10. 临时运行时升级使诊断任务的结果消费记录进入 `blocked: invocation_ProviderChanged`。恢复原 0.3.1 后，该记录仍阻止 Assistant 子树结算，即使线程已 idle、业务任务已接受、领域证据已提交。通过 Project Tasks 的 `request-check` 重试这条受阻投递，保留已消费记录与停止屏障，不重派制作任务；投递完成后流水线自动进入 accepted。运行时 0.3.2 已回滚；0.3.3 依赖闭包候选仅保留、不部署，本次最终沿用原 0.3.1 与经过测试的宿主收尾修复。

## 发布操作边界

当前阶段文件使用 operation 身份固定，升级包含不同 schema/skill 的包会使旧 operation 的重复资源准备被摘要检查拒绝。先让整条运行结束再升级 0.0.3；不在云端任务运行期间重启服务，不覆盖已固定输入。后续若要支持跨包版本的运行中升级，需要显式保存并校验 operation 资源快照。

业务流水线使用现有公开能力；实际运行暴露的通用收尾缺陷单独修复于 xpert-pro，尚未同步到开源 xpert。没有改写数据库状态、伪造验收或提交 Git。部署实例身份、每次派发、Artifact 版本、原始报告、归档摘要与加载回执保存在工作区之外的私有验收目录；本文件不包含凭据。

## 交付身份与版本边界

- Project：`1d97eb69-2b42-4098-8995-45e9c9e74564`；Pipeline instance：`bda2988c-2a57-84b8-a6f6-80b72cb47b84`。
- run：`2e3e0b64-169e-874b-aefa-c6e059a312e2`；round：`8b099d4a-a2ba-8690-a37d-179ab44f4625`。
- 最终封存 review evidence：`5517a7731b396f1f69aeea1c6733d6658b1c443d66e7301179cdcc87b53c639f`。
- 原生运行时最后审核：`1b3a4f1a-a911-51d9-abd0-0d41c26a7d3f`，最终 succeeded，native revision 2，无 Gateway grant。
- 真实端到端执行版本是 0.0.2；0.0.3 是基于该次验收结果的加固包。已用同一组真实四阶段不可变产物验证 0.0.3 的 schema、固定上游摘要、工作身份、文件哈希/大小和媒体收据；没有把一次 0.0.2 运行描述为完整 0.0.3 重跑，也没有重新渲染已接受视频。
- 最终候选打包后复用该归档部署；后续部署回执追加到本地文档，不为更新验收文字重新打包已验证候选。

## 最终部署确认（打包后追加）

- 最终 `@xpert-ai/pipeline-release-video@0.0.3` 归档 63,442 字节、46 个文件；SHA-256：`4addb691ea88d91b8c0d072c76c729cf6435def547ef1e67b1e6661e191541cc`。
- 归档在全新隔离目录导入成功，生产依赖与已验证闭包一致，仅使用主机明确提供的四项 peer；运行时 metadata 与 package.json 完全一致。归档中的校验代码通过实际四阶段产物验证。
- archive publish generation 39 已接受；从 xpert-pro 重启 API 后，archive verify 确认 1/1 服务实例实际 loaded 0.0.3，API ready。
- suite 使用 refresh 更新原 coordinator 与 entry 身份，均发布 version 2；两者 modelHash 与原回执一致，未替换模型配置。
- 真实 Project catalog、brief GET 均返回 200；部署后原运行仍为 runState=completed、round completed、四阶段与 accepted 均 completed，无未解决提醒。
- 最后 Computer 检查：Codex CLI 0.159.2，preference 与 connection 均 native revision 2，authentication=authenticated、available=true。
- 为保持旧执行的版本绑定，运行时插件维持原 0.3.1；宿主收尾修复已实际用于完成该次执行。运行时 0.3.2/0.3.3 候选不是最终部署版本。
- 本段在固定归档验证、部署之后追加；未为文档回填重新打包或替换已接受候选。
