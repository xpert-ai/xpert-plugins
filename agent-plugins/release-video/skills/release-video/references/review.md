# Independent candidate review

Assess the current candidate files at the Project paths supplied in the task, without modifying the candidate. Read the current requirements, production files, research and storyboard directly from the Project. If research or storyboard needed to verify a claim is missing, report the missing evidence and fail that required check. Do not guess earlier paths, patch the candidate or replace missing artifacts with your own render.

If the platform supplies a separate review directory, treat `candidate/` as read-only. Place any screenshots, tool output or temporary work under `output/` and report file paths relative to that review workspace as required by its delivery contract.

## Required checks

On the first review, enumerate every scene boundary in the accepted storyboard and inspect each specified cut, fade or overlap; report all material deviations found in that pass, rather than stopping after the first defect. During re-review, check the repaired finding and regress the other boundaries without inventing new stylistic requirements. A brief-specified crossfade may briefly overlap text: assess its bounded transition separately from the readability and duration of stable reading holds.

1. Recompute hashes for the submitted MP4 and other requested evidence. They must match the immutable candidate references supplied by the host.
2. Run `inspect-video.mjs` independently against that MP4, with the brief's dimensions, fps, duration and audio requirement. This includes full decoding; reading the producer's media report alone is insufficient.
3. Inspect the actual video or frames extracted from the MP4 for every scene, plus important transitions and the closing frame. Producer preview images are supplementary: they might not match the final export. Check glyphs, clipping, readable text timing, content placement, contrast and unintended blank frames.
4. Compare actual on-screen claims with accepted research and cited commits. Check that status wording distinguishes implementation, release and deployment. If a claim needs live verification that was not provided, mark that limit explicitly.
5. Check the source/lockfile delivery is present and corresponds to the candidate. A rebuild is optional unless the task explicitly requires reproducibility testing; never overwrite the submitted MP4 or archive when testing it. Audit all used glyphs, including symbols, against bundled fonts. For a rebuild test, compare scene content, timing, layout, glyph coverage and actual visual differences. Exact hashes of the delivered candidate are mandatory, but byte-identical re-encoding or pixel-identical decoded frames from a separate lossy render are not acceptance requirements unless explicitly requested. Preserve measured differences and investigate substantive visual defects; do not invent a pixel-identity gate.
6. When audio is expected, check presence, playback and synchronization. Skip narration/music checks only when the brief explicitly calls for silent video.
7. Apply [Product video direction](motion-design.md) to the final candidate: check whether a new viewer can understand the concept and follow the demonstrated workflow, whether movement explains the subject, and whether reading holds and brand styling match the accepted storyboard. Confirm the source includes the pinned motion-skill receipt and any adapted reference license. Record concrete time/frame evidence for visual defects; do not turn personal taste into an arbitrary rejection.

## Report and decision

Write `review.md` in ordinary Markdown. State whether the actual candidate satisfies the brief, with reproducible evidence for any failure. Separate unresolved defects from informational observations, accepted limitations and resolved findings. A failure to access, decode or verify a required item is a stated limitation, not a pass. Do not turn optional stylistic preferences into blockers.

The existing Project Tasks review mechanism and formal decision are the authoritative acceptance record. Do not invent a separate application verdict protocol. The stage objective is a candidate that passes review, not merely completion of a report. If there are unresolved required findings, report them and request rework or rejection; never formally accept the summary just because the report was written. Preserve the fixed candidate during inspection. A revised candidate requires a new accepted artifact version and independent review.

## Check the original requirements

Read the entire file at `requirementsFile` in the task business context and inspect every mandatory item, including prohibited content. Write `requirements-check.md` using a readable checklist or table: original requirement wording/section, observed result and concrete time/frame or file evidence. Compare the finished checklist back against the whole brief to catch omissions. No supplied requirement IDs or JSON fields are required. Preferences guide judgment but are not invented mandatory gates.

Record the current requirements used for this review in `requirements.md`. Reconcile changes since production; if they make the candidate inadequate, record the needed rework before acceptance. Independently run the media inspector on the fixed MP4 and save `media-review.json`; do not reuse the producer's report as your own inspection. A successful probe does not prove content accuracy or narration quality. Deliver all four review files through normal task file delivery. Their content is read by Codex and the Assistant, while the platform uses the task's formal acceptance and immutable artifact references for progression and cards.

## Human listening and bounded review

Perform this review once on the finished candidate through the existing review subtask. Do not independently review the review report. Separate confirmed defects from checks you cannot perform. If audio input is unsupported, technical measurements and ASR can inform questions but cannot establish a listening failure. Report the precise uncertainty, preserve the candidate, and let the Assistant collect human feedback before any formal rework decision. Reuse the saved answers on resume. Explicit acceptance with a preference such as faster narration is acceptance plus an improvement note unless the user requires a revision. After an actual repair, inspect the changed scope and reuse unaffected evidence instead of repeating the entire production.
