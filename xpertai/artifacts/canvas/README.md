# Canvas

Canvas is an Agentic visual workspace for Xpert and data-xpert. It combines a tldraw infinite canvas, a human Workbench, an Assistant template, and Agent middleware tools so people and AI can create, review, annotate, version, and refine visual work in one place.

Use Canvas when a conversation needs a shared visual surface: project planning boards, moodboards, wireframes, annotation-driven image iteration, AI image slots, and reviewable whiteboards that remain editable after the Agent has contributed.

## Product Highlights

- Infinite canvas for whiteboards, visual plans, moodboards, wireframes, and image boards.
- Canvas Workbench for human review, direct editing, annotation, version browsing, restore, import, and export.
- Canvas Assistant template that carries the current document, selected shapes, insertion target, and snapshot image into the Agent conversation.
- AI image holders that let users reserve exact slots for generated images, then ask the Agent to fill or replace those slots.
- Agent middleware tools for metadata-only creation, simplified staged shape creation, targeted record patches, image insertion, progressive record reads, status updates, failure reporting, and governed Artifact link publishing/revocation. Editing tools update the working copy but never create versions.
- Progressive disclosure is enforced by the contract: `canvas_get_document` returns counts and revision only, `canvas_list_records` returns at most 40 summaries per page, and `canvas_get_record` drills into one exact record. Before writing, the Agent counts all planned create/update/remove operations and splits totals above the hard limit of 12 into semantic stages, preferably 6–8 operations each; every accepted stage returns a compact receipt for the next stage. New `text`, `geo`, `note`, `frame`, and `arrow` shapes use simplified DTOs; Canvas generates tldraw ids, parents, indices, defaults, and rich text server-side.
- Platform Collaboration/Yjs is the live source of truth: Workbench edits and Agent record updates merge at tldraw-record granularity and stream into every open Canvas session.
- Live collaborator and Agent presence, plus explicit versions and viewport snapshot images stored in the Xpert workspace for visual inspection.
- Human-controlled Artifact sharing: queue a strongly-bound tldraw revision/page, render it in the platform sandbox-browser pool, and publish a self-contained read-only viewer; this never creates a Canvas version or a duplicate publication model.

## Spaces project library

Enable both system plugins and set Canvas `projectLibraryMode` to `create`. Restart the API, then choose **Project → Library → New → Whiteboard**. Boards can be created in folders and reopened from the Whiteboard category or a project link without an Assistant. In ChatKit, select a bound project and open the board from Spaces. The catalog opens a dedicated on-demand board editor (`canvas__canvas_board`) whether or not the Assistant has Canvas tools. The full Canvas workbench stays independent. To draw on the original, enable both Spaces and Canvas middleware on the bound Assistant. Spaces stores the catalog reference. Canvas uses the platform Yjs document for collaboration. The saved indicator waits for the write acknowledgement. Keep the window open until pending changes sync after a disconnection.

For local development with ChatKit’s sandboxed `about:srcdoc` iframe, run `pnpm build:local` in the Canvas package, then load that workspace build without rebuilding it. The iframe has no localhost hostname. The separate development assets are excluded from the npm package, ignored in production and removed on the next normal build. Use a valid `TLDRAW_LICENSE_KEY` or `XPERT_TLDRAW_LICENSE_KEY` for production.

Project owners, managers and editors can create and edit boards in an active project. Members have read access. Only owners and managers can publish, replace or revoke a public snapshot. Anonymous visitors with the link can see only the published image.

The default mode is `off`. Use `view` to stop new creation while keeping access and editing on existing boards. Mode `off` disables the project entry and public viewer while retaining data. Revoke links before disabling if they must remain invalid after reactivation.

### Public snapshots

The host and SDK must support `sharing.projectAccess = 'public-snapshot'` and `ArtifactShareInput.expectedActiveLinkId`. For local builds follow [local platform packages](../../../docs/local-platform-packages.md). Before release, update the SDK peer and development dependencies and lockfile to a published version with both additions.

The platform owns the image, fixed Artifact version and public link. Configure a reachable HTTPS origin with the platform's `PUBLIC_BASE_URL` or `ARTIFACTS_PUBLIC_BASE_URL`. Static snapshots default to the API origin. Only loopback permits HTTP. Forward `/artifacts/share/:slug` to the API and redact the path in proxy logs. Project HTML exports cannot create a second public link.

After confirmation, the browser renders every shape on the current page, including shapes outside the viewport. The server checks management access, board identity, revision, page and image format. It re-encodes the PNG and trusts the pixels submitted by the manager without rerendering the scene. Input is limited to 8 MiB of base64, 4096 pixels per side and 8 million pixels total. The viewer receives no scene records, other pages or collaboration session.

Each board has at most one active public snapshot. A project link preserves project permissions. Owners and managers can reopen the dialog to copy the current link. Republishing invalidates the previous link. Later edits stay private. Revocation blocks future requests but cannot recall an image already displayed or saved.

## Screenshot Slots

Add product screenshots here when they are ready. Suggested paths are only placeholders.

| Slot | Suggested Asset | Show |
| --- | --- | --- |
| Workbench overview | `assets/screenshots/workbench-overview.png` | Document list, main tldraw canvas, toolbar, and version/log inspector. |
| AI image holder flow | `assets/screenshots/ai-image-holder.png` | A selected holder frame and an Agent-generated image inserted into it. |
| Annotation review | `assets/screenshots/annotation-review.png` | Markups, arrows, and text notes used as review instructions for the Agent. |
| Version history | `assets/screenshots/version-history.png` | Saved versions, restore controls, and a clear current-version state. |

## Typical Workflows

1. Start a canvas from a user request, template prompt, imported tldraw snapshot, or Workbench action.
2. Sketch or arrange content in the Workbench while record diffs sync through the platform collaboration session; background autosave maintains viewport and selection projections.
3. Select a frame, image holder, annotation, or other shape and ask Canvas Assistant to act on that context.
4. Let the Agent inspect a summary, list only the records needed for the next decision, and submit bounded stages; accepted Yjs updates appear in the open Workbench immediately.
5. A human saves an explicit version from the Workbench version panel when a review milestone is reached, then restores or compares versions later.
6. For personal boards, a human can open Share—or explicitly ask an Agent—to publish a fixed Artifact snapshot or keep one stable link on the latest explicitly published Artifact content. Public links require explicit confirmation.

## How Canvas Fits Into Xpert

- Workbench view: the interactive product surface for creating, editing, annotating, importing, exporting, versioning, and reviewing canvases.
- Canvas Assistant: a ready-to-use Assistant template for visual workflows, including generated image placement and annotation-aware edits.
- Agent middleware tools: the structured automation layer that lets Agents safely create documents, update records, insert images, publish or revoke governed Artifact links, and record failures.
- Installable skill: guidance for Agents so they use Canvas context, selection data, snapshots, and image insertion targets correctly.
- Workspace snapshots: the current viewport image is written to `files/canvas/documents/{documentId}/snapshots/current.png`; saved versions keep their own images under `files/canvas/documents/{documentId}/snapshots/versions/`.
- Artifact share: Managed Queue carries only the export id; a versioned `canvas.export` Sandbox Action reads the authoritative snapshot through Workspace Files, renders with tldraw in Playwright, and returns an integrity-checked portable file reference. The platform still owns Artifact, ArtifactVersion, and durable link state; `CanvasArtifactExport` stores only async job state and evidence.

## Best For

- Product and project teams turning rough ideas into shared visual plans.
- Designers and content teams iterating on generated imagery with human markup.
- Agents that need a durable visual memory instead of one-off chat attachments.
- Review workflows where every AI edit should be inspectable, restorable, and auditable.

## Included Package Surfaces

- Marketplace app metadata for Xpert and data-xpert.
- Canvas Workbench extension view.
- Canvas Agent middleware.
- Canvas Assistant template.
- Canvas Agent Skill under `skills/`.
- Logo and composer icon assets under `assets/`.

## Verify

```bash
pnpm test
pnpm build
```

### Local browser acceptance

With `XPERT_PLATFORM_PATH` set to the host checkout and Playwright Chromium installed there, run `node scripts/test-board-image.mjs`. This offline test checks that two offscreen Chinese labels appear in the exported PNG and that the live selection and camera stay unchanged. ChatKit's sandbox renders a read-only copy of the current page with system font fallbacks. Embedded iframes and videos cannot be published with this renderer.

Run `node scripts/project-whiteboard-acceptance.mjs` on macOS with the source host and its Playwright Chromium installed. Set `XPERT_PLATFORM_PATH` to the host checkout and `CANVAS_E2E_FIXTURE` to a private JSON file with mode 0600. Use an isolated project with `org`, `project` and `users` fields. Each of `users.owner`, `users.editor` and `users.reader` supplies an `email` with a password in the `xpert-spaces-test-password` Keychain service. The reader has the member role. The script defaults to local API port 3333 and Cloud port 4300. Override these with `XPERT_API_URL` and `XPERT_WEB_URL`. Use the Chinese UI and set the public origin to the same API origin. The test creates a board, checks simultaneous edits and member access, publishes a synthetic image and revokes its link. It leaves the board in the fixture project.

### Collaboration lifecycle compatibility

Canvas uses tldraw 5.6.0 without dependency patches and requires Node.js 22.12 or later. Upstream handles font loads that settle after disposal. All supported translation catalogs from the matching `@tldraw/assets` version are bundled through the public `assetUrls` API as data URLs, so loading translations and switching languages do not depend on a CDN. Build-time validation rejects missing or mismatched catalogs. Regression checks cover font disposal, translation URLs, and loading and reopening 5.1.1 snapshots. Other assets, such as fonts and icons, retain their existing loading behavior.

Workbench data responses use request sequence checks. Theme updates preserve the active editor; a changed host instance or authorization scope clears the old editor and collaboration session before loading the new resource.
