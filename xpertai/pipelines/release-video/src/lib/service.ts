import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import {
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  type ProjectPipelineContext
} from '@xpert-ai/plugin-sdk'
import { VideoStore, audit, scopeWhere, conflict } from './store.js'
import { VideoEvidence } from './evidence.js'
import { briefSchema } from './schemas.js'
import { TEMPLATE_REF, TYPE, canonical, requestIdentity } from './constants.js'
import { prepareFiles } from './files.js'
import { VideoRequirements } from './requirements.js'
import { requirementsReferenceSchema } from './requirements-schema.js'
export const documentStartSchema = z.object({ requestId: z.string().uuid(), bindingId: z.string().uuid(), requirements: requirementsReferenceSchema }).strict()
// Existing API clients may replay legacy requests; the Assistant exposes only document-based starts.
export const startSchema = z.union([documentStartSchema, z.object({ requestId: z.string().uuid(), bindingId: z.string().uuid(), brief: briefSchema.omit({ requirements: true }) }).strict()])
@Injectable()
export class VideoService {
  constructor(readonly store: VideoStore, readonly evidence: VideoEvidence, readonly requirements: VideoRequirements) {}
  get(c: ProjectPipelineContext, briefId: string) {
    return this.store.get(c, briefId)
  }
  async start(c: ProjectPipelineContext, input: z.input<typeof startSchema>) {
    const parsed = startSchema.parse(input)
    const access = await this.store.access(c)
    if (access.applicationKey !== TYPE.applicationKey || access.projectTypeKey !== TYPE.projectTypeKey)
      throw conflict('VIDEO_PROJECT_TYPE_REQUIRED')
    const binding = await this.store.capabilities
      .require(ProjectPipelineCatalogRuntimeCapability)
      .binding(c, parsed.bindingId, { protocol: 3 })
    if (binding.configuration.binding.templateRef !== TEMPLATE_REF) throw conflict('VIDEO_PIPELINE_BINDING_REQUIRED')
    const id = requestIdentity(c.actor.tenantId, c.actor.organizationId, c.projectId, parsed.requestId)
    let row = await this.store.briefs.findOneBy({ ...scopeWhere(c), id })
    if (!row) {
      const brief = 'requirements' in parsed ? await this.requirements.freeze(c, id, parsed.requirements) : parsed.brief
      row = this.store.briefs.create({
        ...audit(c),
        id,
        createdById: c.actor.userId,
        bindingId: parsed.bindingId,
        revision: 1,
        brief,
        instanceId: null,
        createdAt: new Date()
      })
      try {
        await this.store.briefs.insert(row)
      } catch (error) {
        const replay = await this.store.briefs.findOneBy({ ...scopeWhere(c), id })
        if (!replay) throw error
        row = replay
      }
    }
    const sameInput = 'requirements' in parsed
      ? row.brief.requirements && canonical({ source: row.brief.requirements.source, sha256: row.brief.requirements.sha256 }) === canonical(parsed.requirements)
      : canonical(row.brief) === canonical(parsed.brief)
    if (row.bindingId !== parsed.bindingId || !sameInput)
      throw conflict('VIDEO_START_REQUEST_CHANGED')
    const started = await this.store.capabilities
      .require(ProjectPipelineCommandsRuntimeCapability)
      .start(c, {
        bindingId: parsed.bindingId,
        objectKey: row.id,
        triggerKey: row.id,
        title: row.brief.topic.slice(0, 240)
      })
    await this.store.briefs.update({ ...scopeWhere(c), id: row.id }, { instanceId: started.instanceId })
    return { briefId: row.id, ...started, nextAction: 'finish_coordination_turn' }
  }
  async context(c: ProjectPipelineContext, conversationId: string, operationId: string) {
    const row = await this.store.operation(c, operationId)
    if (row.context.executor.conversationId !== conversationId) throw conflict('VIDEO_EXECUTOR_SCOPE_MISMATCH')
    return {
      ...(await prepareFiles(this.evidence, { ...row.context, actor: c.actor }, row.stage)),
      submitted: !!row.evidence
    }
  }
}
