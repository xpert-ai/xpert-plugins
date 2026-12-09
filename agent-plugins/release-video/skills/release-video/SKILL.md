---
name: release-video
description: Collect video requirements through user questions into a Project Markdown file, then research declared documentation or repository sources and use cloud Codex with Remotion to produce and independently review the requested video and delivery files.
---

# Repository release video

For an initial user request or a requirements edit, read [requirements intake and common questions](references/requirements-intake.md). The user-facing Assistant asks missing questions using its built-in capability and records answers in the Project Markdown. It starts the Pipeline with business context as `{requirementsFile: path}`. Codex reads the current document and its material references, reconciles edits and adjusts the work. No requirement hash, snapshot, material registration, input schema or YAML front matter is required.

For an assigned Pipeline stage, read the task's source input, current requirements file, material files and declared output paths. The default Pipeline has two work nodes: plan, then produce, separated by a human approval gate. Read references/stages/plan.md or references/stages/produce.md for the assigned stage. Only a project owner approval in the Pipeline can start production; neither a chat answer nor Assistant task acceptance substitutes for that decision. The platform has already launched the cloud Codex execution: use its current shell and browser tools, never start a nested Codex process.

This workflow uses the cloud Computer's own Remotion installation and pinned official Agent Skills. The complete package includes [product video direction and motion recipes](references/motion-design.md); read them for script, produce and review. It does not use Xpert Motion, `motion_*` tools or a platform video-render queue. Skills guide your work; they do not grant access to another Project, credentials or host files.

## Internal activities and independent review

| Activity | Read | Result |
| --- | --- | --- |
| Research | [Repository research](references/research.md) | Captured source evidence, resolved repository revisions when applicable, and defensible user benefits |
| Storyboard | [Copy and storyboard](references/storyboard.md) | Timed scenes whose claims map to captured research |
| Production | [Cloud production](references/production.md) | Remotion source, locked dependencies, real MP4, preview images and media inspection receipt |
| Independent final review | [Independent review](references/review.md) | Readable review report, requirements checklist and independent media inspection |

Research and storyboard belong to the plan execution, which exports proposal.md, research.md, sources.md and storyboard.md. The owner then approves, requests changes or cancels in the Pipeline pending approvals. Waiting is persisted and consumes no CLI execution or polling model calls. Only approval starts produce. Rework or cancellation ends the run without production; revise ordinary files and start a new run with a fresh requestId when requested, reusing valid research. Production includes one independent final review subtask, not another Pipeline node. Do not review intermediate documents separately or review the reviewer. Keep internal progress in task updates.

## Files and final result

- Read the current brief, materials and completed stages directly from the Project-relative paths supplied in the task. The installed skill supplies stage instructions and references. Do not reconstruct previous work from memory.
- Write this stage's outputs at the Project-relative paths supplied in the task. Deliver them through the existing runtime file export and Project task mechanism. Narrative text naming a file does not export it. The platform computes hashes and records formal task acceptance; no extra result envelope, payload fields or copied work identities are required.
- Reports, source research, storyboard and requirements checklist are ordinary Markdown. Choose a clear layout and meaningful evidence. Technical tools may produce JSON receipts such as media inspection or lockfiles; these are ordinary artifacts, not a platform business schema.
- Each exported file must be at most **10 MiB (10485760 bytes)**. Check actual sizes before export. Keep editable source, required assets, a dependency lockfile and toolchain/skill receipt in the source archive; exclude credentials, tokens, `.env`, browser profiles, installed dependencies, caches and rendered outputs.
- For the produce stage, inspect the exact fixed candidate through an independent execution, then use the existing Project task decision to accept or request rework. A review report about failed work does not make the stage successful. A CLI exit or a valid file format alone is insufficient acceptance. If only subjective listening or taste remains unverified, preserve the candidate and let the Assistant ask the user before a formal decision. An ASR mismatch or unavailable audio input is not a confirmed defect. Reuse saved answers after resume; keep improvement remarks distinct from an explicit request to rework.
- Preserve valid MP4 bytes when only an archive or report needs correction. Updated files need new artifact versions and the required review. Use present_files with Project-relative paths to show the video and requested attachments as soon as the files are available, including before review or acceptance. State any pending review in the reply. Presentation retries reuse existing files rather than re-rendering.
- Keep technical recovery within the authorized cloud environment. Surface actual missing authority or uncertain external outcomes; do not fabricate content or blindly repeat paid provider requests.

## Media inspection

The included [inspector](scripts/inspect-video.mjs) runs in the cloud Computer. Set dimensions, frame rate and duration from the brief:

```sh
node <skill-directory>/scripts/inspect-video.mjs \
  --root <Project-directory> --file <relative-output-directory>/final.mp4 \
  --width 1920 --height 1080 --fps 30 --duration 45 \
  > <relative-output-directory>/media-check.json
```

Require a zero exit status before retaining a successful receipt. The inspector checks the container, H.264 video stream, expected dimensions/frame rate/duration, complete video/audio decoding, decoded frame count and unchanged candidate bytes. It outputs the SHA-256 of the inspected file. Use `--require-audio true` only when the brief requires audio. Custom binary paths can be supplied with `--ffprobe` and `--ffmpeg` after locating installed tools. A successful receipt proves those technical checks, not factual accuracy or visual quality.

## Recovery and reuse

Preserve accepted source snapshots and resolved repository revisions, source artifacts and installed tools between stages. If installation is incomplete, repair that installation once using its concrete error. Reuse package/browser caches; do not reinstall a working toolchain or regenerate accepted upstream documents during a render retry. A new composition needs a new digest and new review. Keep the failed render's diagnostics alongside its replacement result.

Read the current Project service instructions before starting a persistent preview. Use the platform's supported service manager when a preview must survive this execution; a detached child PID is not proof of persistent service ownership.
