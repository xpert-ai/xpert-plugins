# Cloud Computer production with Remotion

The current Codex CLI execution owns installation, implementation, preview, rendering and ordinary recovery inside the assigned cloud Computer. Do not call Xpert Motion or start another coding agent.

## Own the complete production problem

The platform supplies the requirements, authorized Computer and task/file contracts. You own documentation research, tools, dependencies, browser/render repair, audio and intermediate technical decisions. Do not ask the platform Assistant to run shell commands, debug the environment, choose SDKs or solve implementation errors for you. Keep ordinary recovery inside this execution; return concrete evidence only for a real authority or infrastructure blocker.

For narration, inspect the Computer's available authorized services and credential mechanisms without printing secret values. Do not request or extract the platform's model-provider secrets. Select and validate a suitable TTS service yourself; if no authorized service is available, a licensed local speech model is also acceptable when it meets the requested language and quality. Install tools/model assets inside the allowed workspace, verify their license and record versions/source hashes. Never treat the Codex login as authorization for an unrelated paid TTS API. An unknown external synthesis outcome must be checked before repeating a potentially billable request.

Generate real narration audio from the accepted text, inspect intelligibility and pronunciation, and align it with the scenes and captions. For required music, inspect supplied candidates or obtain permitted music yourself; record source, license, attribution and modifications. Keep narration and music stems plus mixing evidence so independent review can distinguish the two. Music must remain below speech, with intentional fades and no clipping. A tone is not a substitute for music or speech. Do not downgrade to silent video without a user decision.

## Prepare or reuse the toolchain

Inspect the current Project instructions and environment first. Confirm Node/npm, Git and the selected package manager. Inspect the existing video directory before scaffolding; preserve its source and lockfile when resuming.

Read [Product video direction](motion-design.md) and the accepted storyboard. Create or select a dedicated video project directory, then install the package's fixed official Remotion Agent Skills:

```sh
node <skill-directory>/scripts/prepare-motion-skills.mjs --project <video-project>
```

The installer verifies the commit and complete file digest from `motion-skills.lock.json`, installs into `.agents/skills/remotion-best-practices`, and writes `motion-skills-receipt.json`. It reuses matching files without network and refuses to overwrite other versions or local edits. Read the installed `SKILL.md` and its create, markup and render references explicitly in this execution; metadata discovery is not proof that the current session read them. For offline preparation, `--checkout <directory>` accepts the exact pinned upstream checkout and still verifies its contents. Do not replace a failed pinned install with an unrecorded latest version.

Use the bundled motion recipes during implementation; keep their original source/license in any adapted source delivery. Record selected recipe names, the installation receipt, Remotion/browser versions and font provenance in `toolchain.json` inside the source archive. The Pipeline already owns stage transitions and independent acceptance; do not start an upstream skill's separate approval, publication or Workbench workflow.

Official sources:

- [Agent Skills](https://www.remotion.dev/docs/agents/skills)
- [Create a project](https://www.remotion.dev/docs/)
- [Render CLI](https://www.remotion.dev/docs/cli/render)
- [Still-frame CLI](https://www.remotion.dev/docs/cli/still)
- [Browser management](https://www.remotion.dev/docs/cli/browser)

Create a small Remotion project if none exists. Install compatible versions and retain a lockfile. Use the installed CLI's help rather than guessing flags. Run `npx remotion browser ensure` for the installed Remotion version and use its managed Chrome Headless Shell for ordinary CPU rendering. A browser prepared for interactive Computer testing is not automatically the appropriate video renderer. Do not force a desktop Playwright Chromium through `--browser-executable` simply because it exists. For ordinary DOM/CSS scenes without WebGL/WebGPU, keep the default GL renderer; do not add `--gl=angle` without a measured need. Record the actual browser version and execution architecture. Do not change host privileges or global security settings to bypass a browser failure.

Before a full render, time a bounded representative short render with conservative concurrency and inspect its actual frames. A browser launching successfully does not establish reasonable rendering speed. If the render stalls or is unexpectedly slow, preserve the log, stop only that render's processes, confirm they have exited, and check the managed browser, capture mode, resource pressure and architecture emulation before one measured retry. Do not launch duplicate full renders writing the same output, repeatedly restart all frames without a diagnosis, or silently reduce the brief's resolution/frame rate. Report an unresolved environment blocker with measurements. See [stuck renders](https://www.remotion.dev/docs/troubleshooting/stuck-render), [Chrome Headless Shell](https://www.remotion.dev/docs/miscellaneous/chrome-headless-shell) and [GL choices](https://www.remotion.dev/docs/gl-options).

For a visual fix, inspect the affected frame range, including both sides of each changed transition, before another full render. Confirm cuts, fades and overlaps against the accepted storyboard and settle the change before starting the long render. Reuse earlier performance measurements when the toolchain is unchanged. Consider a partial `--frames` render and reuse of unaffected footage; verify actual keyframes, timestamps and codec compatibility before stream-copy assembly. A documented high-quality re-encode is also acceptable when the brief permits it. Check the assembled video's complete decoding, frame count, duration, seams and visual quality. Do not impose pixel identity or zero additional encoding generations as a new gate, and do not claim a re-encode is lossless without evidence. Preserve the previous candidate and record the chosen method and measurements.

Locate ffmpeg/ffprobe and a font with the requested language's glyphs. Use the existing package's supported binaries or install tools in the authorized user environment. Record paths and versions, never credentials. Successful package installation is not proof that fonts or the browser render correctly: render a short first scene to test them.

## Build and preview

Read the approved storyboard. Implement a deterministic frame-based React composition, with explicit width, height, frame rate and frame count. Use Remotion sequences and animation primitives consistent with the installed skills. Retain source citations alongside scene copy so review can compare it with research; no fixed claim identifiers are required.

Bundle assets locally and make fonts deterministic. When subsetting fonts, inventory actual source strings and JSX text, including arrows, mathematical symbols and decorative labels. Audit every used code point against the bundled font cmaps; retain font licenses and fixed source hashes, and explicitly bundle any required fallback face. Await font readiness before rendering frames. Avoid rendering a network-dependent page whose content can change between runs. Use deliberate typography, sufficient contrast, safe title/subtitle margins and restrained motion. Check Chinese glyphs, long lines, clipping, transitions and the closing frame in actual rendered stills.

Use the running Computer's browser/preview tools to inspect the composition when available. Export representative stills with the real Remotion CLI; inspect every scene at a readable frame and check transition boundaries. A source-code review does not establish visual quality.

## Render and inspect

Use the installed render command, explicit entry point, composition ID and output path. A typical project uses:

```sh
npx remotion render src/index.ts ReleaseVideo out/final.mp4 --codec=h264
npx remotion still src/index.ts ReleaseVideo out/cover.png --frame=30
```

The names are examples; use the entry point and composition you actually created. Render in the cloud Computer itself. Set rendering concurrency conservatively for the Computer's memory/CPU, and retain any failure before reducing concurrency and retrying. Preserve the command's real exit code when saving logs.

Run the supplied `inspect-video.mjs` with the exact brief's dimensions, fps and duration. It must pass before claiming production success. If audio is required, verify it is present and listen to it or inspect playback; a stream existing is not proof of intelligible narration or correct synchronization.

Deliver all files requested by the task: a real MP4, cover/scene frames, media receipt, source archive or selected source files, dependency lockfile and toolchain/skill receipt. Every exported file, including the MP4 and source archive, must be at most **10 MiB (10485760 bytes)**. Verify actual byte sizes before delivery. Choose suitable render compression and archive compression before inspection and acceptance. Exclude node_modules, caches, rendered outputs, raw repository clones and secrets from the source archive. Keep the editable source, required assets and lockfile needed to rebuild the composition. If only the source archive is oversized, repair the archive without re-rendering or changing an already valid MP4.

Deliver `video.mp4`, `source.tar.gz`, `poster.png` and `media-check.json` under the assigned output directory through normal Project task delivery. The media receipt is the inspection tool's ordinary output file; the platform does not parse its contents as a business protocol. Record factual technical evidence so the independent reviewer can verify the actual candidate. The production stage does not approve its own work. Pass the fixed files to independent review.
