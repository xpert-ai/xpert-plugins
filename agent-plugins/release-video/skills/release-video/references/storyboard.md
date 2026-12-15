# Copy and storyboard

Read research.md and sources.md from the current planning execution, or reuse the supplied research files for a revision. Build the narrative from verified claims and source citations. Research and storyboard are delivered together as the plan; no separate research acceptance is required before writing the storyboard.

Read [Product video direction](motion-design.md). Select the relevant bundled motion cards and record their exact implementation paths alongside each scene. For a concept-and-usage topic, explain what the concept contains, when it is useful, and one concrete workflow from starting action to visible result. Use verified current behavior at the frozen repository head; do not describe an established feature as a newly released change. The readable storyboard carries visual direction, brand tokens and motion details; write it in ordinary Markdown.

For a short developer-facing launch film, use a clear sequence: a specific problem, two or three changes that improve it, a concrete workflow example, and a closing next step. Each scene needs its duration, on-screen copy, visual description, optional narration and supporting source citations. A title or brand-only scene may have no factual claim; mark it as such instead of attaching an unrelated source.

- Keep duration and scene timing consistent with the requested video length. Prefer one readable thought per scene.
- Separate subtitles from large titles. Chinese subtitles need enough screen time; do not cram a report paragraph into a five-second shot.
- Propose screenshots or code diagrams only when the relevant evidence or real UI is available. Label illustrative mockups in the report and avoid presenting them as a captured deployed product.
- Every numerical, security, compatibility, performance or availability claim must have evidence. Never transform “implemented” into “released” or “deployed”.
- Respect the supplied brand and language. Use known local assets and note their source. Do not invent a brand affiliation or customer endorsement.
- Follow the brief's audio requirements. Required narration/music does not require a preselected provider: the production Codex execution owns authorized audio tooling and credential discovery in its Computer, or a suitable licensed local synthesis solution. Supply the actual narration text and timing in the storyboard. Do not silently downgrade requested audio; a narration script is not an audio track.

Deliver `storyboard.md` with the narrative, scene timings, visual direction, actual narration and supporting citations. The producing stage should be able to implement it without revising the facts or inventing missing scene content.
