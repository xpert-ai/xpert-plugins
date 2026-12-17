import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { ArtifactTypeProvider, type ArtifactTypeDefinition, type ArtifactTypeSource, type IArtifactTypeProvider } from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { CANVAS_ARTIFACT_MAX_HTML_BYTES } from './canvas-artifact-viewer.service.js'
import { CANVAS_ARTIFACT_SHARE_KEY, PROJECT_VIEWER_TYPE } from './constants.js'
import { CanvasDocument } from './entities/index.js'

/** Project HTML exports must retain their authenticated audience even through generic Artifact APIs. */
@Injectable()
@ArtifactTypeProvider(PROJECT_VIEWER_TYPE)
export class CanvasProjectViewerType implements IArtifactTypeProvider {
  constructor(@InjectRepository(CanvasDocument) private readonly documents: Repository<CanvasDocument>) {}

  readonly definition: ArtifactTypeDefinition = {
    kinds: ['html'],
    content: { mimeTypes: ['text/html'], maxBytes: CANVAS_ARTIFACT_MAX_HTML_BYTES },
    collection: { allowCopy: false },
    sharing: {
      accessModes: ['organization_all', 'workspace_all'],
      versionModes: ['version', 'latest'],
      shareKey: CANVAS_ARTIFACT_SHARE_KEY,
      allowDownload: false,
      mutableLinks: false,
      descriptor: false
    },
    presentation: { mode: 'file' }
  }

  async authorize(source: ArtifactTypeSource) {
    if (!source.projectId || !source.tenantId || !source.organizationId || !source.userId) throw new ForbiddenException()
  }

  async assertLink(source: ArtifactTypeSource) {
    await this.authorize(source)
    const { projectId, tenantId, organizationId, resourceId: id } = source
    const doc = await this.documents.findOne({
      where: { id, projectId, tenantId, organizationId },
      select: { id: true, status: true }
    })
    if (!doc || doc.status === 'archived') throw new NotFoundException()
  }

  validateContent(content: Buffer, mime: string) {
    if (!content.length || mime !== 'text/html') throw new BadRequestException('canvas.invalid_viewer')
  }
}
