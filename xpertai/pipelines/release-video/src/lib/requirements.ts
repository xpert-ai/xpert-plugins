import { Injectable, BadRequestException } from '@nestjs/common'
import { ContentDocumentsRuntimeCapability, ProjectFilesRuntimeCapability, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { VideoStore, conflict } from './store.js'
import { bytesDigest } from './constants.js'
import { pinnedWrite } from './pinned-files.js'
import { MAX_REQUIREMENTS_BYTES, parseRequirements } from './requirements-parser.js'
import { filePath, sha256, requirementsSourceSchema, requirementsReferenceSchema, requirementsSnapshotSchema,
  type RequirementsSource, type RequirementsReference } from './requirements-schema.js'

export const saveRequirementsSchema = z.object({
  path: filePath.refine((value) => value.startsWith('video-briefs/') && value.endsWith('.md'), 'Save requirements under video-briefs/*.md'),
  markdown: z.string().min(1).max(MAX_REQUIREMENTS_BYTES), expectedHash: sha256.nullable()
}).strict()

@Injectable()
export class VideoRequirements {
  constructor(readonly store: VideoStore) {}
  async read(c: ProjectPipelineContext, source: RequirementsSource) {
    await this.store.access(c, 'read')
    const parsed = requirementsSourceSchema.parse(source)
    let buffer: Buffer
    if (parsed.kind === 'file') {
      buffer = (await this.store.capabilities.require(ProjectFilesRuntimeCapability).read({ ...c, path: parsed.path })).buffer
    } else {
      if (!c.actor.organizationId) throw new BadRequestException('VIDEO_REQUIREMENTS_DOCUMENT_ORGANIZATION_REQUIRED')
      const result = await this.store.capabilities.require(ContentDocumentsRuntimeCapability).preview({
        ...c, actor: { ...c.actor, organizationId: c.actor.organizationId }, resourceId: parsed.documentId, revisionId: parsed.revisionId
      })
      if (result.revision.resourceId !== parsed.documentId || result.revision.id !== parsed.revisionId)
        throw conflict('VIDEO_REQUIREMENTS_REVISION_MISMATCH')
      buffer = Buffer.from(result.markdown, 'utf8')
    }
    if (buffer.length > MAX_REQUIREMENTS_BYTES) throw new BadRequestException('VIDEO_REQUIREMENTS_TOO_LARGE')
    let markdown: string
    try { markdown = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer) }
    catch { throw new BadRequestException('VIDEO_REQUIREMENTS_UTF8_REQUIRED') }
    return { source: parsed, sha256: bytesDigest(buffer), markdown }
  }
  async save(c: ProjectPipelineContext, input: z.input<typeof saveRequirementsSchema>) {
    await this.store.access(c)
    const parsed = saveRequirementsSchema.parse(input), buffer = Buffer.from(parsed.markdown, 'utf8')
    if (buffer.length > MAX_REQUIREMENTS_BYTES) throw new BadRequestException('VIDEO_REQUIREMENTS_TOO_LARGE')
    const files = this.store.capabilities.require(ProjectFilesRuntimeCapability)
    await files.mkdir({ ...c, path: parsed.path.split('/').slice(0, -1).join('/') })
    await files.write({ ...c, path: parsed.path, buffer, expectedHash: parsed.expectedHash })
    const receipt = { source: { kind: 'file' as const, path: parsed.path }, sha256: bytesDigest(buffer), saved: true }
    // Validate the exact persisted bytes in this call, avoiding a read/write loop in the Agent turn.
    return { ...receipt, ...this.validate(parsed.markdown) }
  }
  async inspect(c: ProjectPipelineContext, source: RequirementsSource) {
    const document = await this.read(c, source)
    return { ...document, ...this.validate(document.markdown) }
  }
  private validate(markdown: string) {
    try { return { ready: true as const, ...parseRequirements(markdown) } }
    catch (error) { return { ready: false as const, issues: [error instanceof Error ? error.message : 'VIDEO_REQUIREMENTS_INVALID'] } }
  }
  async freeze(c: ProjectPipelineContext, id: string, reference: RequirementsReference) {
    const input = requirementsReferenceSchema.parse(reference), document = await this.read(c, input.source)
    if (document.sha256 !== input.sha256) throw conflict('VIDEO_REQUIREMENTS_CHANGED:read the document and review its changes before starting')
    let parsed: ReturnType<typeof parseRequirements>
    try { parsed = parseRequirements(document.markdown) }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'VIDEO_REQUIREMENTS_INVALID') }
    const files = this.store.capabilities.require(ProjectFilesRuntimeCapability)
    const root = `.release-video/briefs/${z.string().uuid().parse(id)}`
    // Load and bound all materials before pinning any input. All reads use current Project authorization.
    const loaded = []
    let total = 0
    for (const [index, material] of parsed.materials.entries()) {
      const file = await files.read({ ...c, path: material.path })
      total += file.buffer.length
      if (!file.buffer.length || file.buffer.length > 10 * 1024 * 1024 || total > 25 * 1024 * 1024)
        throw new BadRequestException('VIDEO_REQUIREMENTS_MATERIAL_SIZE_LIMIT')
      loaded.push({ ...material, buffer: file.buffer, destination: `${root}/materials/${index}/${material.path.split('/').at(-1)}` })
    }
    const materials = []
    for (const material of loaded) materials.push({
      ...(await pinnedWrite(files, c, material.destination, material.buffer)), originalPath: material.path,
      size: material.buffer.length, purpose: material.purpose
    })
    const snapshot = await pinnedWrite(files, c, `${root}/requirements.md`, Buffer.from(document.markdown))
    const requirements = requirementsSnapshotSchema.parse({ ...snapshot, source: input.source, checks: parsed.checks, materials })
    return { ...parsed.brief, requirements }
  }
}
