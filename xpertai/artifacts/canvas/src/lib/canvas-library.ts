import { createHash, randomUUID } from 'node:crypto'
import { BadRequestException, ConflictException } from '@nestjs/common'
import { Column, Entity, Index, PrimaryColumn, type Repository } from 'typeorm'
import type { ContentCatalogProvider } from '@xpert-ai/plugin-sdk'
import { canvasTable } from './canvas-artifact-namespace.js'
import { CanvasActionLog, CanvasDocument } from './entities/index.js'
import { createEmptyCanvasSnapshot } from './canvas-snapshot.validation.js'
import type { CanvasService } from './canvas.service.js'

export const LIBRARY_MODE = 'canvas.projectLibraryMode'
export type LibraryMode = 'off' | 'view' | 'create'

/** Retained after deletion so a late catalog retry can never recreate the original. */
@Entity(canvasTable('create_receipt'))
@Index(['tenantId', 'organizationId', 'projectId', 'requestId'], { unique: true })
export class CanvasCreateReceipt {
  @PrimaryColumn('uuid') documentId!: string
  @Column('varchar') tenantId!: string
  @Column('varchar') organizationId!: string
  @Column('varchar') projectId!: string
  @Column('varchar') requestId!: string
  @Column('varchar') fingerprint!: string
  @Column({ type: 'boolean', default: false }) ready!: boolean
}

export async function createLibraryBoard(documents: Repository<CanvasDocument>, service: CanvasService,
  input: Parameters<ContentCatalogProvider['create']>[0]) {
  const title = input.title.trim()
  if (!title || title.length > 160 || !input.requestId || input.requestId.length > 200 ||
      input.implementationKey !== 'canvas.tldraw' || input.templateId !== undefined || input.initialContent !== undefined)
    throw new BadRequestException('canvas.invalid_creation')
  const { tenantId, organizationId, userId } = input.actor
  const scope = { tenantId, organizationId, projectId: input.projectId }
  const key = { ...scope, requestId: input.requestId }
  const fingerprint = createHash('sha256').update(JSON.stringify([userId, input.assistantId, title])).digest('hex')
  const receipt = await documents.manager.transaction(async manager => {
    const documentId = randomUUID()
    const receipts = manager.getRepository(CanvasCreateReceipt)
    await receipts.createQueryBuilder().insert().values({ ...key, documentId, fingerprint }).orIgnore().execute()
    const saved = await receipts.findOneByOrFail(key)
    if (saved.fingerprint !== fingerprint) throw new ConflictException('canvas.request_conflict')
    if (saved.documentId === documentId) {
      const document = manager.create(CanvasDocument, { ...scope, id: documentId, createdById: userId,
        assistantId: input.assistantId, title, kind: 'whiteboard', status: 'draft', source: 'library',
        currentVersionNumber: 0, workingCopyRevision: 0, lastEditedById: userId, lastEditedAt: new Date() })
      document.autosaveSnapshot = createEmptyCanvasSnapshot()
      await manager.save(document)
      await manager.save(manager.create(CanvasActionLog, { ...scope, documentId, action: 'document_created',
        actorId: userId, actorType: 'user', message: 'Created a library whiteboard.' }))
    } else if (!await manager.existsBy(CanvasDocument, { ...scope, id: saved.documentId })) {
      throw new ConflictException('canvas.original_deleted')
    }
    return saved
  })
  // Collaboration uses another connection. Commit the seed first and resume the same
  // document after a crash. ensureDocument never overwrites a collaborator's changes.
  if (!receipt.ready) {
    await service.ensureCollaborationDocument(receipt.documentId)
    await documents.manager.update(CanvasCreateReceipt, { documentId: receipt.documentId }, { ready: true })
  }
  return receipt.documentId
}
