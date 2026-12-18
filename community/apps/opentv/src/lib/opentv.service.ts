import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import { Repository } from 'typeorm'
import type { XpertBusinessToolContext } from '@xpert-ai/plugin-sdk'
import { UPSTREAM_REF } from './constants.js'
import { OpenTvActionLog } from './entities/opentv-action-log.entity.js'
import { OpenTvAsset } from './entities/opentv-asset.entity.js'
import { OpenTvCanvas } from './entities/opentv-canvas.entity.js'
import { OpenTvJob } from './entities/opentv-job.entity.js'
import { OpenTvProject } from './entities/opentv-project.entity.js'

export interface OpenTvScopeValue {
  tenantId: string
  organizationId: string
  workspaceId: string
  xpertId: string
}

export interface OpenTvProjectInput {
  name: string
  description?: string | null
}

export interface OpenTvCanvasInput {
  projectId: string
  expectedRevision: number
  graph: unknown
}

const now = () => new Date().toISOString()

@Injectable()
export class OpenTvService {
  constructor(
    @InjectRepository(OpenTvProject) private readonly projects: Repository<OpenTvProject>,
    @InjectRepository(OpenTvCanvas) private readonly canvases: Repository<OpenTvCanvas>,
    @InjectRepository(OpenTvAsset) private readonly assets: Repository<OpenTvAsset>,
    @InjectRepository(OpenTvJob) private readonly jobs: Repository<OpenTvJob>,
    @InjectRepository(OpenTvActionLog) private readonly logs: Repository<OpenTvActionLog>
  ) {}

  scope(context: Pick<XpertBusinessToolContext, 'tenantId' | 'organizationId' | 'workspaceId' | 'xpertId'>): OpenTvScopeValue {
    return {
      tenantId: context.tenantId,
      organizationId: context.organizationId || 'default',
      workspaceId: context.workspaceId || 'default',
      xpertId: context.xpertId || 'default'
    }
  }

  async listProjects(scope: OpenTvScopeValue) {
    const rows = await this.projects.find({ where: scope, order: { updatedAt: 'DESC' } })
    return rows.map((row) => this.projectView(row))
  }

  async createProject(scope: OpenTvScopeValue, input: OpenTvProjectInput, createdBy?: string | null) {
    const timestamp = now()
    const project = this.projects.create({
      ...scope,
      id: `opentv_${randomUUID()}`,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      status: 'draft',
      upstreamProjectId: null,
      createdBy: createdBy || null,
      createdAt: timestamp,
      updatedAt: timestamp
    })
    await this.projects.save(project)
    await this.canvases.save(this.canvases.create({
      ...scope,
      id: `opentv_canvas_${randomUUID()}`,
      projectId: project.id,
      revision: 1,
      graphJson: JSON.stringify({ nodes: [], edges: [] }),
      createdAt: timestamp,
      updatedAt: timestamp
    }))
    return this.projectView(project)
  }

  async getProject(scope: OpenTvScopeValue, projectId: string) {
    const project = await this.projects.findOne({ where: { ...scope, id: projectId } })
    if (!project) throw new Error(`OpenTV project not found: ${projectId}`)
    return this.projectView(project)
  }

  async getCanvas(scope: OpenTvScopeValue, projectId: string) {
    await this.getProject(scope, projectId)
    const canvas = await this.canvases.findOne({ where: { ...scope, projectId }, order: { revision: 'DESC' } })
    if (!canvas) return { projectId, revision: 0, graph: { nodes: [], edges: [] } }
    return { projectId, revision: canvas.revision, graph: this.parseJson(canvas.graphJson, { nodes: [], edges: [] }) }
  }

  async saveCanvas(scope: OpenTvScopeValue, input: OpenTvCanvasInput) {
    await this.getProject(scope, input.projectId)
    const current = await this.canvases.findOne({ where: { ...scope, projectId: input.projectId }, order: { revision: 'DESC' } })
    if (!current) {
      if (input.expectedRevision !== 0) throw new Error('OpenTV canvas revision conflict')
      const timestamp = now()
      const canvas = await this.canvases.save(this.canvases.create({
        ...scope,
        id: `opentv_canvas_${randomUUID()}`,
        projectId: input.projectId,
        revision: 1,
        graphJson: JSON.stringify(input.graph),
        createdAt: timestamp,
        updatedAt: timestamp
      }))
      return { projectId: input.projectId, revision: canvas.revision, graph: input.graph }
    }
    if (current.revision !== input.expectedRevision) throw new Error('OpenTV canvas revision conflict')
    const next = await this.canvases.save({
      ...current,
      id: `opentv_canvas_${randomUUID()}`,
      revision: current.revision + 1,
      graphJson: JSON.stringify(input.graph),
      createdAt: current.createdAt,
      updatedAt: now()
    })
    return { projectId: input.projectId, revision: next.revision, graph: input.graph }
  }

  async listAssets(scope: OpenTvScopeValue, projectId: string) {
    await this.getProject(scope, projectId)
    return this.assets.find({ where: { ...scope, projectId }, order: { createdAt: 'DESC' } })
  }

  async getWorkbench(scope: OpenTvScopeValue) {
    const projects = await this.listProjects(scope)
    const selected = projects[0]
    const canvas = selected ? await this.getCanvas(scope, selected.id) : null
    const jobs = selected ? await this.jobs.find({ where: { ...scope, projectId: selected.id }, order: { updatedAt: 'DESC' }, take: 5 }) : []
    return {
      upstream: { repository: 'nexu-io/opentv', ref: UPSTREAM_REF },
      projects,
      selectedProjectId: selected?.id || null,
      canvas,
      jobs: jobs.map((job) => ({ id: job.id, kind: job.kind, status: job.status, updatedAt: job.updatedAt }))
    }
  }

  async logTool(scope: OpenTvScopeValue, toolName: string, input: unknown, result: unknown) {
    await this.logs.save(this.logs.create({
      ...scope,
      id: `opentv_log_${randomUUID()}`,
      projectId: typeof input === 'object' && input && 'projectId' in input ? String((input as { projectId?: unknown }).projectId || '') || null : null,
      toolName,
      inputJson: JSON.stringify(input),
      resultJson: JSON.stringify(result),
      createdAt: now()
    }))
  }

  private projectView(project: OpenTvProject) {
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      status: project.status,
      upstreamProjectId: project.upstreamProjectId,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt
    }
  }

  private parseJson(text: string, fallback: unknown) {
    try { return JSON.parse(text) } catch { return fallback }
  }
}
