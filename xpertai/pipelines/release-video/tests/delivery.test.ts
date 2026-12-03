import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RunnableLambda } from '@langchain/core/runnables'
import { createResourceCardContent } from '@xpert-ai/plugin-sdk'
import { VideoDelivery, VIDEO_VIEW_KEY } from '../src/lib/delivery.js'
import { VideoEvidence, evidenceRef } from '../src/lib/evidence.js'
import { VideoStore } from '../src/lib/store.js'
import { VideoDeliveryView } from '../src/lib/delivery-view.js'
import { bytesDigest, digest } from '../src/lib/constants.js'

const c = { projectId: 'project', actor: { tenantId: 'tenant', organizationId: 'org', userId: 'user' } }
function fixture() {
  const buffer = Buffer.from('immutable accepted video')
  const work = { roundId: 'round', generation: 1, inputDigest: 'input', operationId: 'review' }
  const video = {
    path: 'final.mp4',
    fileName: 'final.mp4',
    mimeType: 'video/mp4',
    artifactId: 'video',
    versionId: 'accepted-version',
    size: buffer.length,
    sha256: bytesDigest(buffer)
  }
  const poster = {
    ...video,
    path: 'poster.png',
    fileName: 'poster.png',
    mimeType: 'image/png',
    artifactId: 'poster',
    versionId: 'poster-version'
  }
  const production = {
    stage: 'produce',
    work: { ...work, operationId: 'produce' },
    manifest: { stage: 'produce', payload: { videoPath: video.path, posterPath: poster.path } },
    artifacts: [video, poster]
  }
  const review = {
    stage: 'review',
    work,
    manifest: { stage: 'review', payload: { verdict: 'pass', candidateDigest: digest(production) } }
  }
  const row = {
    context: { ...c, work, inputs: { previous: { kind: 'evidence', value: evidenceRef(production as any) } } },
    evidence: review
  }
  const calls: any[] = []
  const store = {
    operation: async (scope: any, id: string, mode?: string) => {
      calls.push({ scope, id, mode })
      if (scope.projectId !== c.projectId || scope.actor.tenantId !== c.actor.tenantId) throw Error('denied')
      return id === 'review' ? row : { evidence: production }
    },
    capabilities: {
      require: () => ({
        readArtifactVersion: async (request: any) => {
          calls.push(request)
          return {
            artifact: { ...c.actor, projectId: c.projectId },
            version: { workspaceFileRef: { path: 'immutable/reference' } },
            buffer,
            mimeType: 'application/octet-stream',
            fileName: video.fileName
          }
        }
      })
    }
  }
  return {
    service: new VideoDelivery(new VideoEvidence(store as any)),
    video,
    poster,
    review,
    production,
    row,
    calls,
    buffer
  }
}

test('card uses validated file references pinned to the accepted version, without raw URLs', async () => {
  const f = fixture()
  const card = await f.service.card(c, 'review')
  assert.equal(createResourceCardContent(card).type, 'resource_card')
  assert.deepEqual(card.open, {
    target: 'workbench.file',
    viewKey: VIDEO_VIEW_KEY,
    targetId: 'review',
    fileKey: 'accepted-version'
  })
  assert.equal(card.resource.artifactId, 'video')
  assert.equal(card.content?.[0].kind, 'image-gallery')
  assert.equal(card.content?.[1].kind, 'file-list')
  assert.equal(JSON.stringify(card).includes('http'), false)
  assert.equal(
    f.calls.every((call) => call.mode === 'read'),
    true
  )
})
test('delivery includes only the accepted source, requirements and review documents', async () => {
  const f = fixture()
  const document = (path: string) => ({ ...f.video, path, fileName: path, mimeType: 'text/markdown', versionId: path })
  Object.assign(f.production.manifest.payload, { sourcePath: 'source.tar.gz' })
  f.production.artifacts.push(document('source.tar.gz'), document('unlisted.md'))
  f.row.context.inputs.previous.value = evidenceRef(f.production as any)
  Object.assign(f.review.manifest.payload, { candidateDigest: digest(f.production), reportPath: 'review.md',
    requirementsPath: 'requirements.md', requirementsCheckPath: 'requirements-check.json' })
  Object.assign(f.review, { artifacts: ['review.md', 'requirements.md', 'requirements-check.json', 'internal.md'].map(document) })
  const result = await f.service.read(c, 'review')
  assert.deepEqual(result.documents.map((item) => item.path), ['source.tar.gz', 'review.md', 'requirements.md', 'requirements-check.json'])
  const card = await f.service.card(c, 'review')
  assert.equal(card.content?.[1].kind, 'file-list')
  assert.equal((card.content?.[1] as any).files.length, 5)
  await assert.rejects(f.service.file(c, 'review', 'internal.md', 'download'), /FILE_NOT_FOUND/)
})
test('preview/download resolve the immutable artifact with the matching access purpose and digest', async () => {
  const f = fixture()
  for (const purpose of ['preview', 'download'] as const) {
    const result = await f.service.file(c, 'review', f.video.versionId, purpose)
    assert.equal(result.mimeType, 'video/mp4')
    assert.deepEqual(f.calls.at(-1), {
      artifactId: 'video',
      artifactVersionId: 'accepted-version',
      purpose: purpose === 'download' ? 'copy' : 'view'
    })
  }
  await assert.rejects(f.service.file(c, 'review', 'new-current-version', 'download'), /FILE_NOT_FOUND/)
  f.buffer.fill(0)
  await assert.rejects(f.service.file(c, 'review', f.video.versionId, 'preview'), /FILE_CHANGED/)
})
test('rejects unsealed or failed review, wrong candidate, stale round and foreign project', async () => {
  const f = fixture()
  f.review.manifest.payload.verdict = 'fail'
  await assert.rejects(f.service.card(c, 'review'), /ACCEPTED_RESULT_REQUIRED/)
  assert.deepEqual(await f.service.emitAfterSubmit(c, 'review'), { status: 'not-applicable' })
  f.review.manifest.payload.verdict = 'pass'
  f.review.manifest.payload.candidateDigest = 'wrong'
  await assert.rejects(f.service.card(c, 'review'), /ACCEPTED_CANDIDATE_MISMATCH/)
  f.review.manifest.payload.candidateDigest = digest(f.production)
  f.production.work.roundId = 'other-round'
  f.row.context.inputs.previous.value = evidenceRef(f.production as any)
  await assert.rejects(f.service.card(c, 'review'), /EVIDENCE_STALE/)
  await assert.rejects(f.service.card({ ...c, projectId: 'other-project' }, 'review'), /denied/)
  f.row.evidence = null as any
  await assert.rejects(f.service.card(c, 'review'), /ACCEPTED_RESULT_REQUIRED/)
})
test('replaying final submission emits the same resource identity; event failure preserves sealed evidence', async () => {
  const f = fixture()
  const events: any[] = []
  const run = RunnableLambda.from(async (_, config) => f.service.emitAfterSubmit(c, 'review', config))
  for (let i = 0; i < 2; i++)
    assert.deepEqual(
      await run.invoke(
        {},
        {
          callbacks: [
            {
              handleCustomEvent: (_name, data) => {
                events.push(data)
              }
            }
          ]
        }
      ),
      { status: 'emitted' }
    )
  assert.equal(events.length, 2)
  assert.equal(events[0].id, events[1].id)
  const sealed = structuredClone(f.review)
  f.service.card = async () => {
    throw Error('temporary presentation failure')
  }
  assert.deepEqual(await f.service.emitAfterSubmit(c, 'review'), { status: 'unavailable' })
  assert.deepEqual(f.review, sealed)
})
test('file access requires a supported host and derives project scope from trusted context', async () => {
  const f = fixture()
  const view = new VideoDeliveryView(f.service)
  const context = {
    ...c.actor,
    hostType: 'agent',
    hostId: 'assistant',
    runtimeScope: { projectId: c.projectId }
  } as any
  assert.equal(
    (
      await view.resolveViewFile(context, 'video', {
        targetId: 'review',
        fileKey: 'accepted-version',
        purpose: 'download'
      })
    ).size,
    f.video.size
  )
  await assert.rejects(
    view.resolveViewFile({ ...context, runtimeScope: null }, 'video', {
      targetId: 'review',
      fileKey: 'accepted-version',
      purpose: 'preview'
    }),
    /PROJECT_REQUIRED/
  )
  await assert.rejects(
    view.resolveViewFile(context, 'other-view', {
      targetId: 'review',
      fileKey: 'accepted-version',
      purpose: 'preview'
    }),
    /VIEW_NOT_FOUND/
  )
})
test('read-only delivery checks Project membership while submission retains edit access', async () => {
  const calls: string[] = []
  let readable = true
  const store = new VideoStore(
    {} as any,
    {} as any,
    {
      require: () => ({
        assertEdit: async () => {
          calls.push('edit')
          throw Error('edit denied')
        },
        listReadable: async () => {
          calls.push('read')
          return readable ? [{ projectId: c.projectId }] : []
        }
      })
    } as any
  )
  await store.access(c, 'read')
  await assert.rejects(store.access(c), /edit denied/)
  readable = false
  await assert.rejects(store.access(c, 'read'), /PROJECT_NOT_FOUND/)
  assert.deepEqual(calls, ['read', 'edit', 'read'])
})
