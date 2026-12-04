import { Injectable, Logger } from '@nestjs/common'
import type { RunnableConfig } from '@langchain/core/runnables'
import type { ConversationResourceCard } from '@xpert-ai/contracts'
import { emitResourceCard, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { VideoEvidence } from './evidence.js'
import { conflict } from './store.js'
import { canonical, digest, NAMESPACE } from './constants.js'

export const VIDEO_VIEW_PROVIDER = 'release_video.delivery'
export const VIDEO_VIEW = 'video'
export const VIDEO_VIEW_KEY = `${VIDEO_VIEW_PROVIDER}__${VIDEO_VIEW}`

@Injectable()
export class VideoDelivery {
  constructor(readonly evidence: VideoEvidence) {}

  /** Historical cards retain the exact accepted candidate even after a later Pipeline round. */
  async read(c: ProjectPipelineContext, operationId: string) {
    const row = await this.evidence.store.operation(c, operationId, 'read')
    const review = row.evidence
    if (
      !review ||
      review.stage !== 'review' ||
      review.manifest.stage !== 'review' ||
      review.manifest.payload.verdict !== 'pass'
    )
      throw conflict('VIDEO_ACCEPTED_RESULT_REQUIRED')
    if (canonical(review.work) !== canonical(row.context.work)) throw conflict('VIDEO_EVIDENCE_IDENTITY_MISMATCH')
    const production = await this.evidence.input({ ...row.context, actor: c.actor }, 'read')
    if (
      production.stage !== 'produce' ||
      production.manifest.stage !== 'produce' ||
      review.manifest.payload.candidateDigest !== digest(production)
    )
      throw conflict('VIDEO_ACCEPTED_CANDIDATE_MISMATCH')
    const payload = production.manifest.payload
    const video = production.artifacts.find((file) => file.path === payload.videoPath)
    const poster = production.artifacts.find((file) => file.path === payload.posterPath)
    if (!video || video.mimeType !== 'video/mp4' || !poster || !poster.mimeType.startsWith('image/'))
      throw conflict('VIDEO_DELIVERY_FILES_REQUIRED')
    const reviewPayload = review.manifest.payload
    const documents = [
      ...production.artifacts.filter((file) => file.path === payload.sourcePath),
      ...(review.artifacts ?? []).filter((file) => [reviewPayload.reportPath,
        reviewPayload.requirementsPath, reviewPayload.requirementsCheckPath].includes(file.path))
    ]
    return { operationId, video, poster, documents }
  }

  async card(c: ProjectPipelineContext, operationId: string): Promise<ConversationResourceCard> {
    const { video, poster, documents } = await this.read(c, operationId)
    const file = (versionId: string) => ({ viewKey: VIDEO_VIEW_KEY, targetId: operationId, fileKey: versionId })
    return {
      resource: { namespace: NAMESPACE, type: 'accepted-video', id: video.versionId, artifactId: video.artifactId },
      title: '已验收视频',
      description: '已通过独立验收，可打开播放或下载 MP4。',
      open: { target: 'workbench.file', ...file(video.versionId) },
      content: [
        {
          kind: 'image-gallery',
          images: [{ id: poster.versionId, title: '视频封面', alt: '已验收视频封面', file: file(poster.versionId) }]
        },
        {
          kind: 'file-list',
          files: [
            { id: video.versionId, title: video.fileName, description: 'MP4 · 已验收版本', file: file(video.versionId) },
            ...documents.map((document) => ({ id: document.versionId, title: document.fileName, file: file(document.versionId) }))
          ]
        }
      ]
    }
  }

  async file(c: ProjectPipelineContext, operationId: string, versionId: string, purpose: 'preview' | 'download') {
    const result = await this.read(c, operationId)
    const ref = [result.video, result.poster, ...result.documents].find((file) => file.versionId === versionId)
    if (!ref) throw conflict('VIDEO_DELIVERY_FILE_NOT_FOUND')
    const loaded = await this.evidence.load(c, ref, purpose === 'download' ? 'copy' : 'view')
    if (
      loaded.reference.sha256 !== ref.sha256 ||
      loaded.reference.size !== ref.size ||
      (loaded.mimeType !== ref.mimeType && loaded.mimeType !== 'application/octet-stream') ||
      !loaded.version.workspaceFileRef
    )
      throw conflict('VIDEO_DELIVERY_FILE_CHANGED')
    return {
      reference: loaded.version.workspaceFileRef,
      fileName: loaded.fileName,
      // Cloud export may use octet-stream. The sealed media inspection and exact byte
      // hash authorize the manifest's presentation type without changing the Artifact.
      mimeType: ref.mimeType,
      size: loaded.buffer.length
    }
  }

  async emitAfterSubmit(c: ProjectPipelineContext, operationId: string, config?: RunnableConfig) {
    // Evidence is already committed. A display failure must never roll it back or rerun production.
    try {
      const row = await this.evidence.store.operation(c, operationId)
      if (row.evidence?.manifest.stage !== 'review' || row.evidence.manifest.payload.verdict !== 'pass')
        return { status: 'not-applicable' as const }
      await emitResourceCard(await this.card(c, operationId), config)
      return { status: 'emitted' as const }
    } catch {
      new Logger('VideoDelivery').warn('Video evidence remains sealed; resource card delivery unavailable')
      return { status: 'unavailable' as const }
    }
  }
}
