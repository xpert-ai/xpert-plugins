import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull, Repository } from 'typeorm'
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineContext,
  type ProjectPipelineAssistantContext,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineSubjectVersion } from '@xpert-ai/contracts'
import { VideoBrief, VideoWork } from './entities.js'
import { briefSchema, evidenceSchema, storedContextSchema, type Stage } from './schemas.js'
import { canonical, digest, refs } from './constants.js'
export const conflict = (code: string) => new ConflictException(code)
export const scopeWhere = (c: ProjectPipelineContext) => ({
  tenantId: c.actor.tenantId,
  organizationId: c.actor.organizationId ?? IsNull(),
  projectId: c.projectId
})
export const audit = (c: ProjectPipelineContext) => ({
  tenantId: c.actor.tenantId,
  organizationId: c.actor.organizationId ?? null,
  projectId: c.projectId
})
@Injectable()
export class VideoStore {
  constructor(
    @InjectRepository(VideoBrief) readonly briefs: Repository<VideoBrief>,
    @InjectRepository(VideoWork) readonly works: Repository<VideoWork>,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) readonly capabilities: RuntimeCapabilityRegistry
  ) {}
  async access(c: ProjectPipelineContext, mode: 'read' | 'edit' = 'edit') {
    const api = this.capabilities.require(ProjectAccessRuntimeCapability)
    if (mode === 'edit') return api.assertEdit(c)
    const projects = await api.listReadable({ actor: c.actor, projectIds: [c.projectId] })
    const project = projects.find((item) => item.projectId === c.projectId)
    if (!project) throw new NotFoundException('VIDEO_PROJECT_NOT_FOUND')
    return project
  }
  async get(c: ProjectPipelineContext, id: string) {
    await this.access(c)
    const row = await this.briefs.findOneBy({ ...scopeWhere(c), id })
    if (!row) throw new NotFoundException('VIDEO_BRIEF_NOT_FOUND')
    row.brief = briefSchema.parse(row.brief)
    return row
  }
  version(row: VideoBrief): ProjectPipelineSubjectVersion {
    return {
      resolverRef: refs.subject,
      objectKey: row.id,
      version: String(row.revision),
      digest: digest({ projectId: row.projectId, id: row.id, revision: row.revision, brief: row.brief })
    }
  }
  async current(c: ProjectPipelineContext, subject: ProjectPipelineSubjectVersion) {
    const row = await this.get(c, subject.objectKey)
    if (canonical(this.version(row)) !== canonical(subject)) throw conflict('VIDEO_BRIEF_SUPERSEDED')
    return row
  }
  async operation(c: ProjectPipelineContext, id: string, access: 'read' | 'edit' = 'edit') {
    await this.access(c, access)
    const row = await this.works.findOneBy({ ...scopeWhere(c), id })
    if (!row) throw new NotFoundException('VIDEO_OPERATION_NOT_FOUND')
    return {
      ...row,
      context: storedContextSchema.parse(row.context),
      evidence: row.evidence ? evidenceSchema.parse(row.evidence) : null
    }
  }
  async begin(c: ProjectPipelineAssistantContext, stage: Stage) {
    const context = storedContextSchema.parse(c)
    const brief = await this.current(c, context.subjects[0])
    const check = (row: VideoWork) => {
      const saved = storedContextSchema.parse(row.context)
      if (
        row.stage !== stage ||
        row.briefId !== brief.id ||
        canonical(saved.work) !== canonical(c.work) ||
        saved.executor.conversationId !== c.executor.conversationId
      )
        throw conflict('VIDEO_OPERATION_IDENTITY_CONFLICT')
      return row
    }
    const existing = await this.works.findOneBy({ ...scopeWhere(c), id: c.work.operationId })
    if (existing) return check(existing)
    const row = this.works.create({
      ...audit(c),
      id: c.work.operationId,
      briefId: brief.id,
      stage,
      context,
      evidence: null,
      createdAt: new Date()
    })
    try {
      await this.works.insert(row)
    } catch (error) {
      const replay = await this.works.findOneBy({ ...scopeWhere(c), id: row.id })
      if (!replay) throw error
      return check(replay)
    }
    return row
  }
  async assertActive(row: Awaited<ReturnType<VideoStore['operation']>>, caller: ProjectPipelineContext) {
    const c = { ...row.context, actor: caller.actor }
    await this.current(c, c.subjects[0])
    const graph = await this.capabilities.require(ProjectPipelinesRuntimeCapability).graph(c, c.work.instanceId)
    const node = graph.nodes.find((item) => item.id === c.work.nodeInstanceId)
    if (
      graph.roundId !== c.work.roundId ||
      graph.round.inputDigest !== c.work.inputDigest ||
      graph.round.generation !== c.work.generation ||
      !['active', 'waiting'].includes(graph.runState) ||
      node?.projection.state.freshness !== 'current' ||
      ['completed', 'failed', 'cancelled'].includes(node.projection.state.lifecycle)
    )
      throw conflict('VIDEO_OPERATION_NOT_ACTIVE')
  }
}
