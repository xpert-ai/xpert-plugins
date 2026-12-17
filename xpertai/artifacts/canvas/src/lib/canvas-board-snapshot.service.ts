import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import { Repository } from 'typeorm'
import { z } from 'zod/v3'
import {
  ArtifactContentRuntimeCapability, ArtifactsRuntimeCapability, CollaborationRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { CanvasDocument } from './entities/index.js'
import { requireShareManager } from './canvas-project-access.js'
import { boardSnapshotSource, BOARD_SHARE_KEY, CANVAS_COLLABORATION_PROVIDER_KEY, CANVAS_CONTENT } from './constants.js'
import { decodeCanvasYDoc, materializeCanvasYDoc } from './canvas-yjs.js'
import { LIBRARY_MODE, type LibraryMode } from './canvas-library.js'
import { flattenPng } from './canvas-board-image.js'
import type { CanvasScope } from './types.js'

const uuid = z.string().uuid()
const publication = z.object({
  documentId: uuid, contentId: uuid, collaborationSchemaVersion: z.literal(2),
  requestId: uuid, previous: uuid.nullable(), pageId: z.string().min(1).max(200), baseRevision: z.number().int().nonnegative(),
  userConfirmedPublicLink: z.literal(true), accessMode: z.literal('public_link'), targetMode: z.literal('version'),
  png: z.string().max(8 * 1024 * 1024).regex(/^[A-Za-z0-9+/]+={0,2}$/)
}).strict()

@Injectable()
export class CanvasBoardSnapshotService {
  constructor(
    @InjectRepository(CanvasDocument) private readonly documents: Repository<CanvasDocument>,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtime: RuntimeCapabilityRegistry,
    @Inject(LIBRARY_MODE) private readonly mode: LibraryMode
  ) {}

  private async managed(scope: CanvasScope, documentId: string) {
    if (!scope.projectId || this.mode === 'off') throw new NotFoundException()
    const doc = await this.documents.findOne({
      select: { id: true, title: true, tenantId: true, organizationId: true, projectId: true, status: true },
      where: { id: documentId, projectId: scope.projectId, tenantId: scope.tenantId, organizationId: scope.organizationId }
    })
    if (!doc || doc.status === 'archived') throw new NotFoundException()
    await requireShareManager(this.runtime, scope, doc)
    return doc
  }

  private async active(scope: CanvasScope, documentId: string) {
    await this.managed(scope, documentId)
    const artifacts = this.runtime.require(ArtifactsRuntimeCapability)
    const artifact = await artifacts.findArtifactBySource(boardSnapshotSource(documentId))
    if (!artifact || artifact.status !== 'active') return null
    return artifacts.getArtifactShare({ artifactId: artifact.id, shareKey: BOARD_SHARE_KEY })
  }

  async status(scope: CanvasScope, documentId: string) {
    const link = await this.active(scope, documentId)
    return {
      publicationId: link?.id ?? null,
      revision: link?.version ? Number(link.version.sourceVersionId) : null,
      shareUrl: link?.publicUrl ?? null
    }
  }

  private async checkPage(documentId: string, pageId: string, revision: number) {
    const current = await this.runtime.require(CollaborationRuntimeCapability).getDocumentState({
      providerKey: CANVAS_COLLABORATION_PROVIDER_KEY, resourceId: documentId
    })
    if (current.sequenceNumber !== revision) throw new ConflictException('canvas.version_conflict')
    const doc = decodeCanvasYDoc(current.updateBase64)
    try {
      if (materializeCanvasYDoc(doc).store[pageId]?.typeName !== 'page') throw new BadRequestException('canvas.invalid_page')
    } finally { doc.destroy() }
  }

  async publish(scope: CanvasScope, documentId: string, raw: unknown) {
    const input = publication.parse(raw)
    if (documentId !== input.documentId) throw new BadRequestException('canvas.invalid_binding')
    const board = await this.managed(scope, documentId)
    const { pageId, baseRevision, requestId, previous } = input
    await this.checkPage(documentId, pageId, baseRevision)
    const buffer = flattenPng(Buffer.from(input.png, 'base64'))
    if (buffer.length > 8 * 1024 * 1024) throw new BadRequestException('canvas.invalid_png')
    const artifacts = this.runtime.require(ArtifactsRuntimeCapability)
    const source = boardSnapshotSource(documentId)
    const existing = await artifacts.findArtifactBySource(source)
    const artifact = existing?.status === 'active' ? existing : await artifacts.createArtifact({
      source, type: { pluginName: source.pluginName, resourceType: source.resourceType },
      authorizationProviderKey: CANVAS_CONTENT, kind: 'image', title: board.title,
      scope: { projectId: board.projectId, userId: null }
    })
    const artifactId = artifact.id
    const workspaceFileRef = await this.runtime.require(ArtifactContentRuntimeCapability).write({ artifactId, buffer })
    const { version } = await artifacts.ensureArtifactVersion({
      artifactId, workspaceFileRef, mimeType: 'image/png', fileName: 'whiteboard.png',
      sha256: createHash('sha256').update(buffer).digest('hex'),
      sourceVersionId: String(baseRevision), idempotencyKey: requestId,
      setCurrent: false, metadata: { pageId, revision: baseRevision }
    })
    if (version.sourceVersionId !== String(baseRevision) || version.metadata?.pageId !== pageId)
      throw new ConflictException('canvas.version_conflict')
    await this.managed(scope, documentId)
    await this.checkPage(documentId, pageId, baseRevision)
    const { link } = await artifacts.ensureArtifactShare({
      artifactId, shareKey: BOARD_SHARE_KEY, artifactVersionId: version.id,
      versionMode: 'version', expectedActiveLinkId: previous,
      access: { mode: 'public_link', userConfirmedPublicLink: true },
      presentation: { disposition: 'inline', allowDownload: false }
    })
    return { publicationId: link.id, revision: baseRevision, shareUrl: link.publicUrl }
  }

  async revoke(scope: CanvasScope, documentId: string, previous: string) {
    const active = await this.active(scope, documentId)
    if (!active || active.id !== uuid.parse(previous)) throw new ConflictException('canvas.version_conflict')
    await this.runtime.require(ArtifactsRuntimeCapability).revokeArtifactLink(active.id)
    return { publicationId: null, revision: null }
  }
}
