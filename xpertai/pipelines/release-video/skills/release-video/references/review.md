# Independent candidate review

Assess the exact candidate files supplied by the platform and preserve their bytes. Read the production manifest, expected output specifications and candidate hashes, then the pinned research and storyboard when supplied. The context guarantees only the preceding stage's accepted artifacts; older evidence must be explicitly supplied or carried forward in them. If research or storyboard needed to verify a claim is missing, report the missing evidence and fail that required check. Do not guess earlier paths, patch the candidate or replace missing artifacts with your own render.

If the platform supplies a separate review directory, treat `candidate/` as read-only. Place any screenshots, tool output or temporary work under `output/` and report file paths relative to that review workspace as required by its delivery contract.

## Required checks

1. Recompute hashes for the submitted MP4 and other requested evidence. They must match the fixed production manifest.
2. Run `inspect-video.mjs` independently against that MP4, with the brief's dimensions, fps, duration and audio requirement. This includes full decoding; reading the producer's media report alone is insufficient.
3. Inspect the actual video or frames extracted from the MP4 for every scene, plus important transitions and the closing frame. Producer preview images are supplementary: they might not match the final export. Check glyphs, clipping, readable text timing, content placement, contrast and unintended blank frames.
4. Compare actual on-screen claims with accepted research and cited commits. Check that status wording distinguishes implementation, release and deployment. If a claim needs live verification that was not provided, mark that limit explicitly.
5. Check the source/lockfile delivery is present and corresponds to the candidate. A rebuild is optional unless the task explicitly requires reproducibility testing; never overwrite the submitted MP4 or archive when testing it. Audit all used glyphs, including symbols, against bundled fonts. For a rebuild test, compare scene content, timing, layout, glyph coverage and actual visual differences. Exact hashes of the delivered candidate are mandatory, but byte-identical re-encoding or pixel-identical decoded frames from a separate lossy render are not acceptance requirements unless explicitly requested. Preserve measured differences and investigate substantive visual defects; do not invent a pixel-identity gate.
6. When audio is expected, check presence, playback and synchronization. Do not reject an intentionally silent first-version video for lacking narration.

## Result

Follow the injected stage schema and exact work identity. Set `payload.candidateDigest` to the exact `context.previousDigest` (the sealed produce evidence digest), not the MP4 file hash. Verify that equality separately from the mandatory MP4 SHA-256 check. In this package's `stage-result.json`, set `payload.verdict` to `pass` only when all required technical and content checks passed; otherwise set it to `fail` with reproducible findings and evidence. This is separate from the platform's independent Project Tasks review envelope, whose supported outcome may be `changes_required`. Never use that platform outcome as the video's stage verdict. A failure to access or run the candidate is a stated limitation and a failed required check, not a pass. Keep each finding specific to a frame/time, claim, file or failed check and avoid optional stylistic preferences as blockers.

Include your independent media-check receipt and visual evidence in delivery. The coordinator owns the acceptance decision and any rework dispatch. If the producer changes the composition, the new candidate needs its own digest and review.
