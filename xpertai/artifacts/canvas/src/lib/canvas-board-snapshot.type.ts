import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ArtifactTypeProvider, type ArtifactTypeDefinition, type ArtifactTypeSource, type IArtifactTypeProvider } from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { CanvasDocument } from './entities/index.js'
import { BOARD_SNAPSHOT_TYPE, BOARD_SHARE_KEY } from './constants.js'
import { LIBRARY_MODE, type LibraryMode } from './canvas-library.js'
import { flattenPng } from './canvas-board-image.js'

@Injectable()
@ArtifactTypeProvider(BOARD_SNAPSHOT_TYPE)
export class CanvasBoardSnapshotType implements IArtifactTypeProvider {
  constructor(
    @InjectRepository(CanvasDocument) private readonly documents: Repository<CanvasDocument>,
    @Inject(LIBRARY_MODE) private readonly mode: LibraryMode
  ) {}

  readonly definition: ArtifactTypeDefinition = {
    kinds: ['image'],
    content: { mimeTypes: ['image/png'], maxBytes: 8 * 1024 * 1024 },
    collection: { allowCopy: false },
    sharing: {
      projectAccess: 'public-snapshot',
      shareKey: BOARD_SHARE_KEY,
      accessModes: ['public_link'],
      versionModes: ['version'],
      allowDownload: false,
      mutableLinks: false,
      descriptor: false
    },
    presentation: { mode: 'file' }
  }

  private async source(source: ArtifactTypeSource) {
    const { tenantId, organizationId, projectId, resourceId: id } = source
    if (!tenantId || !organizationId || !projectId || !id || source.userId) throw new ForbiddenException()
    const doc = await this.documents.findOne({
      where: { tenantId, organizationId, projectId, id },
      select: { id: true, status: true }
    })
    if (!doc) throw new NotFoundException()
    return doc
  }

  async authorize(source: ArtifactTypeSource) {
    // The host separately enforces project management and the native resource ACL.
    await this.source(source)
  }

  async assertLink(source: ArtifactTypeSource) {
    if (this.mode === 'off' || (await this.source(source)).status === 'archived') throw new NotFoundException()
  }

  validateContent(content: Buffer, mime: string) {
    if (mime !== 'image/png' || !flattenPng(content).equals(content)) throw new BadRequestException('canvas.invalid_png')
  }
}
