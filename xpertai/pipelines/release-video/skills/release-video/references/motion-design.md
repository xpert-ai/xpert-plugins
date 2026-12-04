# Product video direction

Use this reference for the script, produce and review stages. The Pipeline has already selected autonomous creation: use the accepted brief, make ordinary creative choices, and continue through the assigned stage. Do not restart another skill's interview, approval workflow, publication flow or editor service. User choices still take precedence.

## Make the product understandable

Start with a concrete problem and show the useful outcome. A concept explainer should answer what the concept contains, when to use it, and how a new user completes one real workflow. A release video should explain verified changes. Avoid narrating commit hashes, SDK internals or setup diagnostics in the film unless the audience explicitly needs them.

Establish a visual system from the product's actual branding: one background, a readable CJK font, a text hierarchy, one accent and consistent spacing. Use actual product captures for interface demonstrations. An abstract diagram may explain relationships, but label it as an illustration in the storyboard and never present invented controls as a real screenshot. Use a dedicated demo Project with non-sensitive sample data for captures.

Keep necessary on-screen labels short and useful to viewers, such as “历史界面示意” for a historical capture or “示意” for a diagram. Keep detailed provenance, candidate status, hashes and deployment-verification limits in the storyboard, source notes and review evidence. Do not turn internal acceptance records into promotional copy; retain configuration limits on screen when they help the viewer understand the workflow.

In the storyboard, record each scene's claim IDs, visual subject, asset source, start/end frame, motion, reading hold, transition and optional audio. Put these details in the readable storyboard rather than adding fields to the host's strict stage-result schema. For a 60-second film, aim for 6–8 scenes: a hook, the concept, a concrete workflow, the visible result and a short next step. Use the requested duration when different.

## Use the supplied motion vocabulary

The package includes a small Apache-2.0 selection from video-shotcraft, with unchanged cards and reference implementations. Read the chosen card AND its TSX before adapting its timing. The exact revision, file hashes and license are in [UPSTREAM.json](shotcraft/UPSTREAM.json) and [LICENSE](shotcraft/LICENSE). The [gallery selection](shotcraft/gallery-selection.json) records the upstream style variants and public preview paths.

| Intent | Recipe | Reference implementation |
| --- | --- | --- |
| Bring related files, tasks or capabilities into one coherent collection | [card-stack](shotcraft/references/shots/ui-entrance/card-stack.md) | [CardStack.tsx](shotcraft/demos/ui-entrance/card-stack/CardStack.tsx) |
| Follow a workflow or milestones, then pause on the outcome | [timeline-travel](shotcraft/references/shots/data/timeline-travel.md) | [TimelineTravel.tsx](shotcraft/demos/data/timeline-travel/TimelineTravel.tsx) |
| Explain several actors contributing to one outcome | [collab-cursor-moves](shotcraft/references/shots/interaction/collab-cursor-moves.md) | [CursorCastEnsemble.tsx](shotcraft/demos/interaction/collab-cursor-moves/CursorCastEnsemble.tsx) |

These are motion references, not product facts. A collaboration metaphor does not establish that the product has live multiplayer cursors. Replace upstream branding, placeholder data and images with the subject's real assets. Do not ship the demo brand in the final film. Adapt camera framing, card count and layout to the evidence and language; never copy all effects into every video. Prefer two distinct motion ideas with clear meaning over repeated animated title cards.

The selected demos include their local fixture dependencies for reading and adaptation. They are not an installed React project. Retain their license if adapted source is delivered. The broader upstream workflow, template, promotion requests and Workbench are intentionally outside this pipeline.

## Visual quality criteria

- At 1080p use approximately 64–96 px titles and 32–44 px supporting copy, adjusted for CJK reading width. Keep essential text inside a 6% safe area. Test at half-size playback, not only a full-resolution still.
- Give each shot one focal subject. Animate relationships or actions; do not let decorative particles, glowing borders or continuous camera motion compete with the explanation.
- Reserve reading holds after the movement resolves. Hold the opening and closing brand/CTA for at least one second and complete workflow results long enough to read. Use shorter copy rather than speeding subtitles through dense paragraphs.
- Use frame-driven springs/interpolation and deterministic randomness. Adapt the chosen recipe's acceleration and stopping behavior; keep cuts and easing coherent across scenes.
- Render an early styleframe before the full film, then inspect one settled frame per scene plus transition boundaries. Inspect final-MP4 frames as well as producer previews.
- Review factual accuracy, demonstrated workflow, brand consistency, typography/glyphs, pacing, motion continuity and audio against the accepted brief. Record defects with time/frame references. A decoding pass alone does not establish video quality.

## Audio

Follow the brief. Silent output still needs readable on-screen explanation. If narration or music is requested, use only an available authorized voice provider or licensed supplied assets, record provenance and check the final playback. Do not substitute an unrelated external service or present synthetic tones as narration. Keep captions legible and align them with speech. Report a missing required audio capability before rendering a misleading substitute.
