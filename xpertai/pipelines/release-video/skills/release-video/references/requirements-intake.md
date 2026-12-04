# Collect requirements through the user-facing Assistant

Use this reference before starting a video, or when the user wants to change its requirements. The same Assistant owns the user conversation and Pipeline stage coordination. The cloud CLI works from frozen files and does not have the Assistant's user-input tool.

Read the current request, existing requirements file and supplied material references first. Use the Assistant's **向用户提问 / request_user_input** capability when user information is missing or contradictory. Do not replace it with a list of questions in a final chat message. Ask a small batch of relevant questions, wait for the submitted response, then write the answers into the Markdown. Never treat a suggested option, timeout or missing answer as consent. Do not ask again for information already supplied.

Record source URLs as research inputs. Cloud Codex owns reading the actual documentation, resolving repository references, collecting captures and verifying claims. Intake does not browse the documentation or investigate tools, audio providers, credentials, SDKs or network access. Missing implementation capabilities are work for Codex, not missing user requirements. Delegate a bounded research prerequisite only when its result is necessary to resolve a required repository version; finish the turn after dispatch.

Start from [the requirements template](../assets/requirements-template.md). Read only intake and this template during intake; stage references are for the delegated Codex stage. Keep the 制作规格 labels, creative directions and explicit choices in one Markdown file under `video-briefs/`. Read an existing file before editing and supply expectedHash. Save once after collecting known answers. The save receipt validates the saved bytes and returns source, SHA-256 and ready/issues; fix concrete issues, but do not read back or rewrite unchanged content. When production is authorized and ready=true, start with that receipt. Otherwise finish with the saved resource card. Reuse the file for follow-ups. Saving and structural readiness do not claim that the Computer's technical prerequisites are already available.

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
| Repository | 以哪个仓库和版本范围为事实来源？ | Ask in the user's terms; resolve refs with authorized source tools, never fabricate commit SHAs |
| Conflict | 30 秒与这段完整讲稿可能无法同时满足，更希望保留哪个？ | 缩短讲稿；延长时长 |

The tool's actual schema determines question/option limits. Do not force every row into a questionnaire. File uploads use the conversation's normal attachment or Project file interface; a text answer alone does not upload a file. Inspect actual accessible files before listing them as materials. Text-only user-input widgets cannot accept binary attachments.

## Recording decisions

- Keep every mandatory item as a separate bullet under 必须包含、禁止出现 or 验收要求. These sections become the review checklist. Put preferences under 视觉与文案偏好; do not turn preferences into extra gates.
- Preserve the user's intended strength: a preference is not a prohibition, and “no supplied material files” does not prohibit all future authorized assets. Mark your recommendations as suggestions; do not invent mandatory restrictions or present a template default as an answered choice.
- Under 素材文件 list `Project-relative-path | intended use` for each actual local file. The host pins its bytes at start. URLs belong under 参考链接; they are contextual source data, not permission to fetch private resources or copy another creator's work.
- The current flow is 自动完成. It does not yet include a storyboard/sample approval gate. If requested, explain this through user input and obtain an actual supported choice; do not silently remove the requested gate or promise it exists.
- Record required narration and music without claiming technical readiness. Cloud Codex owns audio tooling, available authorized credentials, source licensing, synthesis and recovery; do not inspect or export platform provider credentials or create a platform TTS dependency. A permitted local synthesis solution may satisfy the requirement without a cloud TTS credential. Relay a concrete missing authorization only if Codex cannot resolve it within the allowed environment. A background tone is not narration.
- An existing ContentDocument can be supplied by documentId/revisionId and the read tool's SHA-256; edit it using its own editor/tools. Do not bypass editor ownership by overwriting the backing file.
- For a changed brief, preserve the previous run and video. A new requestId starts another production. Do not create a duplicate or cancel an active run merely because a user edits a document.

After the user has authorized production and the document is ready, report its path and selected specifications, then call release_video_start yourself with the inspected source, SHA-256 and this Project's configured Pipeline binding. Do not request another approval for an already explicit “开始制作”.
