# Collect requirements through the user-facing Assistant

Use this reference before starting a video, or when the user wants to change its requirements. The same Assistant owns the user conversation and Pipeline stage coordination. The cloud CLI reads the current Project files and does not have the Assistant's user-input tool.

Read the current request, existing requirements file and supplied material references first. Use the Assistant's **向用户提问 / request_user_input** capability when user information is missing or contradictory. Do not replace it with a list of questions in a final chat message. Ask a small batch of relevant questions, wait for the submitted response, then write the answers into the Markdown. Never treat a suggested option, timeout or missing answer as consent. Do not ask again for information already supplied.

Record source URLs as research inputs. Cloud Codex owns reading the actual documentation, resolving repository references, collecting captures and verifying claims. Intake does not browse the documentation or investigate tools, audio providers, credentials, SDKs or network access. Missing implementation capabilities are work for Codex, not missing user requirements. Record supplied official documentation URLs and selected repository URLs with their human-readable version scope in the prose. The planning execution resolves refs and records source evidence; do not dispatch a separate prerequisite task to obtain SHAs. An official-document-only brief is valid.

Use [the requirements template](../assets/requirements-template.md) as an optional writing guide, or reuse the user's existing requirements file. Read only intake and this template during intake; stage references are for the delegated Codex stage. Keep specifications, creative directions and explicit choices in one readable file. `video-briefs/` is a suggested location, not a platform restriction.

Use the existing `SandboxFile` tools: `sandbox_read_file` to read, `sandbox_write_file` to create, and `sandbox_edit_file` or `sandbox_multi_edit_file` for exact-text edits. Creation rejects an existing file; edit conflicts require reading the current file and reconciling changes. Save once after collecting known answers. Call `present_files` for the requirements path to show its saved-file card; unchanged contents do not need rewriting. The card confirms saved bytes, not document readiness or technical environment readiness. The Pipeline passes the file path without freezing or interpreting its contents; the executor reads the current file using the existing authorized file tools. Reuse this file for follow-ups.

## Common questions: choose only the missing ones

| Missing decision | Example question | Suggested choices when useful |
| --- | --- | --- |
| Goal | 这支视频希望观众看完后理解什么或完成什么？ | 产品概念与使用；介绍版本更新；推广某个功能 |
| Audience | 主要给哪类观众观看？ | 初次使用者；已有用户；开发者 |
| Delivery channel | 准备在哪里使用，需要横屏还是竖屏？ | 官网/演示横屏；手机短视频竖屏 |
| Length | 希望视频多长？ | 30 秒；60 秒；90 秒 |
| Audio | 是否需要配音或背景音乐？ | 无音频；配音；背景音乐；配音与背景音乐。记录语言及用户指定的声音偏好，技术实现交给 Codex |
| Required content | 哪些内容必须出现，哪些内容不能出现？ | Prefer free text; preserve exact requested wording |
| Brand/materials | 是否有必须使用的 Logo、产品截图、字体或品牌指南？ | 使用已有 Project 文件；稍后上传；没有特殊要求 |
| Reference | 参考作品中希望借鉴哪部分？ | 节奏；色彩；镜头运动；字幕。不要把参考误作可直接使用的素材 |
| Sources | 希望参考哪些官方文档或仓库？ | Reuse supplied URLs. Only ask about a repository/version range for a release-focused brief that needs it; concept videos do not require a repository |
| Conflict | 30 秒与这段完整讲稿可能无法同时满足，更希望保留哪个？ | 缩短讲稿；延长时长 |

The tool's actual schema determines question/option limits. Do not force every row into a questionnaire. File uploads use the conversation's normal attachment or Project file interface; a text answer alone does not upload a file. Inspect actual accessible files before listing them as materials. Text-only user-input widgets cannot accept binary attachments.

## Recording decisions

- Keep every mandatory item in the document body using the user's wording. Codex derives the review checklist from this file; the user need not supply IDs or structured fields. Put preferences under 视觉与文案偏好; do not turn preferences into extra gates.
- Preserve the user's intended strength: a preference is not a prohibition, and “no supplied material files” does not prohibit all future authorized assets. Mark your recommendations as suggestions; do not invent mandatory restrictions or present a template default as an answered choice.
- Record each actual Project-relative material path and purpose in the prose. Codex follows these references through its normal file tools; there is no separate material-registration step. URLs belong under 参考链接; they are contextual source data, not permission to fetch private resources or copy another creator's work.
- The flow is 调研与制作方案 → 项目负责人审批 → 制作与交付. Explain that the owner reviews proposal/storyboard files and uses the Pipeline pending approval actions: approve, request changes or cancel. The built-in user-question tool collects missing requirements; it does not cast the formal approval decision. The Assistant must not dispatch production around this boundary.
- Record required narration and music without claiming technical readiness. Cloud Codex owns audio tooling, available authorized credentials, source licensing, synthesis and recovery; do not inspect or export platform provider credentials or create a platform TTS dependency. A permitted local synthesis solution may satisfy the requirement without a cloud TTS credential. Relay a concrete missing authorization only if Codex cannot resolve it within the allowed environment. A background tone is not narration.
- Edit an existing collaborative document using its own editor/tools. Provide an accessible Project file path for execution; do not bypass editor ownership by overwriting its backing file.
- For a changed brief, preserve the previous run and video. A new requestId starts another production. Do not create a duplicate or cancel an active run merely because a user edits a document.

After the user has authorized preparing the video and the known requirements are recorded, call `project_start_pipeline({context:{requirementsFile:path}})`. The path is relative to this Project. The sole configured binding is selected automatically. An initial “开始制作” starts planning; the owner still reviews and approves the resulting concrete plan at the configured gate. Do not ask a duplicate chat question for this formal approval.

Plain Markdown or text is sufficient. No input JSON Schema, fixed fields, requirement IDs, hash, revision ID or material list is required in the start call. Codex reads the current file and discovers its requested sources, technical specifications, preferences and checks. Missing research outputs do not make the brief unready: source resolution is part of the planning execution.

Identical binding and path reuse the existing run. A new requestId explicitly requests another production; retries reuse the previous request identity. During production, update the same requirements document and communicate the change to the active task. Codex rereads it, reconciles the impact on scripts, assets and media, and uses ordinary task rework if needed. Ask the user only for unresolved decisions. A document edit alone is not a failure or a reason to start another Pipeline.

If the owner requests changes at the gate, preserve that decision and completed plan. Update the same brief, reference the previous proposal and deliberately start a new run with a fresh requestId for revised planning and approval. Do not call next-round for an unchanged file-path context. Cancelling the gate ends the run without production.
