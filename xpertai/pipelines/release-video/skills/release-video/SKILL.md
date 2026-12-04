---
name: release-video
description: Collect video requirements through user questions into a Project Markdown file, then research a fixed repository range and use cloud Codex with Remotion to produce and independently review the requested video and delivery files.
---

# Repository release video

For an initial user request or a requirements edit, read [requirements intake and common questions](references/requirements-intake.md). The user-facing Assistant asks missing questions using its built-in capability and records answers in the Project Markdown. It delegates the inspected file reference when ready.

For an assigned Pipeline stage, read the task's source input, exact work identity, frozen requirements Markdown, material files and result schema. Perform only that stage. The platform has already launched the cloud Codex execution: use its current shell and browser tools, never start a nested Codex process.

This workflow uses the cloud Computer's own Remotion installation and pinned official Agent Skills. The complete package includes [product video direction and motion recipes](references/motion-design.md); read them for script, produce and review. It does not use Xpert Motion, `motion_*` tools or a platform video-render queue. Skills guide your work; they do not grant access to another Project, credentials or host files.

## Stage routing

| Assigned stage | Read | Required result |
| --- | --- | --- |
| `research` | [Repository research](references/research.md) | Fixed repository evidence with file/commit references and defensible user benefits |
| `script` | [Copy and storyboard](references/storyboard.md) | Timed scenes whose claims map to accepted research |
| `produce` | [Cloud production](references/production.md) | Remotion source, locked dependencies, real MP4, preview images and media inspection receipt |
| `review` | [Independent review](references/review.md) | Independently checked candidate with the stage schema's explicit `pass` or `fail` verdict |

## Files and final result

- Read upstream files at the exact paths and digests supplied by the host. Do not reconstruct research or script from memory when the fixed files are available.
- The current context materializes all accepted ancestor stages in order, including the immediately preceding stage. Read them through `context.upstream[].files[].path`; `originalPath` records provenance and is not the materialized input path. `context.previous` contains that stage's sealed evidence, and `previousDigest` is copied exactly into `script.payload.researchDigest`, `produce.payload.scriptDigest`, or `review.payload.candidateDigest`. These fields identify the complete sealed upstream evidence, not individual file bytes. In particular, `review.payload.candidateDigest` is NOT the MP4 SHA-256; keep that file hash in the media receipt. Independently verify this equality before accepting a stage. Read earlier-stage files only from these explicit materialized paths; never assume another stage's working directory is a valid input.
- Work inside the task's assigned Project-relative output directory. Every `files[].path` must begin with `context.outputDirectory + '/'`: use the full Project-relative path, not a basename or output-relative path. Payload references to delivered files must exactly match their manifest paths. Keep repositories, package caches and the video project's node_modules out of deliverable manifests.
- Follow the injected `stage-result.json` schema exactly; it is the authoritative stage protocol. Copy all host-supplied work fields without editing or inventing identities. List every requested deliverable except `stage-result.json` itself in `files`, with its actual relative path, size, media type and SHA-256. Export `stage-result.json` through `delivery.paths`; its hash is recorded by the delivery Artifact. Never put the manifest in its own `files` array or require a manifest self-hash.
- Every exported file must be at most **10 MiB (10485760 bytes)**, the Computer artifact export limit. This applies separately to the MP4, source archive and all other files. Check actual byte sizes before requesting delivery; the larger Project file-write limit does not apply to Computer artifact export.
- For this package's `review` stage, `payload.verdict` is exactly `pass` or `fail`. The independent Project Tasks review envelope is a separate platform protocol and may use `changes_required`; do not put that value in `stage-result.json`.
- Include source files, required assets, a dependency lockfile and source archive where requested so another execution can reproduce the composition. Never include credentials, `.env`, browser profiles, tokens, installed dependencies, caches or rendered outputs in that archive. If only the archive exceeds 10 MiB, repair its contents/compression and update its manifest entry; preserve the bytes of an already valid MP4 instead of rendering it again.
- Declare complete delivery files through the runtime's supported result envelope. A text response containing a filename does not upload the file or finish its Project task.
- Stop after producing the specified results and affected checks. Missing credentials or uncertain external outcomes are explicit failures; do not fabricate content or repeat a paid provider request blindly.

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

Preserve the accepted repository range, source artifacts and installed tools between stages. If installation is incomplete, repair that installation once using its concrete error. Reuse package/browser caches; do not reinstall a working toolchain or regenerate accepted upstream documents during a render retry. A new composition needs a new digest and new review. Keep the failed render's diagnostics alongside its replacement result.

Read the current Project service instructions before starting a persistent preview. Use the platform's supported service manager when a preview must survive this execution; a detached child PID is not proof of persistent service ownership.
