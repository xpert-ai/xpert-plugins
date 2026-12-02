# Cloud Computer production with Remotion

The current Codex CLI execution owns installation, implementation, preview, rendering and ordinary recovery inside the assigned cloud Computer. Do not call Xpert Motion or start another coding agent.

## Prepare or reuse the toolchain

Inspect the current Project instructions and environment first. Confirm Node/npm, Git and the selected package manager. Inspect the existing video directory before scaffolding; preserve its source and lockfile when resuming.

Install official Remotion Agent Skills in the video project when missing:

```sh
npx skills add remotion-dev/skills
```

Or, inside an existing Remotion project:

```sh
npx remotion skills add
```

Use installer-supported options from its current help to select Codex and a Project-local install in a noninteractive execution. Read the installed `remotion-best-practices/SKILL.md` and relevant referenced rules explicitly in the current session. Do not assume metadata reload or a desktop installation makes skills available here. Record their source and actual digest or pinned commit, alongside the Remotion version.

Official sources:

- [Agent Skills](https://www.remotion.dev/docs/agents/skills)
- [Create a project](https://www.remotion.dev/docs/)
- [Render CLI](https://www.remotion.dev/docs/cli/render)
- [Still-frame CLI](https://www.remotion.dev/docs/cli/still)
- [Browser management](https://www.remotion.dev/docs/cli/browser)

Create a small Remotion project if none exists. Install compatible versions and retain a lockfile. Use the installed CLI's help rather than guessing flags. Chromium must actually launch. Prefer the Computer's prepared browser when compatible; otherwise install the supported browser in the Project's permitted cache. Do not change host privileges or global security settings to bypass a browser failure.

Locate ffmpeg/ffprobe and a font with the requested language's glyphs. Use the existing package's supported binaries or install tools in the authorized user environment. Record paths and versions, never credentials. Successful package installation is not proof that fonts or the browser render correctly: render a short first scene to test them.

## Build and preview

Read the accepted storyboard unchanged. Implement a deterministic frame-based React composition, with explicit width, height, frame rate and frame count. Use Remotion sequences and animation primitives consistent with the installed skills. Retain the claim IDs in source data so review can compare scene copy with research.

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

Deliver all files requested by the task: a real MP4, cover/scene frames, media receipt, source archive or selected source files, manifest, dependency lockfile and toolchain/skill receipt. Every exported file, including the MP4 and source archive, must be at most **10 MiB (10485760 bytes)**. Verify actual byte sizes before delivery. Choose suitable render compression and archive compression before inspection and acceptance. Exclude node_modules, caches, rendered outputs, raw repository clones and secrets from the source archive. Keep the editable source, required assets and lockfile needed to rebuild the composition. If only the source archive is oversized, repair the archive and update its manifest entry without re-rendering or changing an already valid MP4.

Use the host stage-result schema and actual file hashes. The `files` array excludes `stage-result.json` itself; export that manifest separately in `delivery.paths`. Its hash belongs to the delivery Artifact, not to a self-referential manifest entry. Never request or compute a manifest self-hash. The production stage does not approve its own candidate. Pass the fixed files to the independent review stage.
