import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, IsNull } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { z } from 'zod/v3'
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineContext as C,
  type ProjectPipelineOperationContext as O,
  type ProjectPipelineAssistantContext as A,
  type RuntimeCapabilityRegistry,
  type XpertBusinessToolContext as Tool,
} from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineEvidenceRef } from '@xpert-ai/contracts'
import { Requirement, Work, AcceptanceReturn } from './entities.js'
import {
  digest,
  type as projectType,
  evidence,
  ref,
  review,
  type Evidence,
  type Step,
} from './domain.js'
import { Destinations, type Hints } from './destinations.js'
import { configuration } from './pipeline.js'
import { startFailure } from './start-failure.js'
export const uuid = z.string().uuid()
export const bindings = (v: unknown) =>
  z
    .object({
      applicationBindings: z.object({
        coordinatorId: uuid,
        roles: z.object({ developer: uuid, reviewer: uuid }),
      }),
    })
    .parse(v).applicationBindings
export const scope = (c: C) => ({
  projectId: uuid.parse(c.projectId),
  organizationId: uuid.parse(c.actor.organizationId),
  tenantId: uuid.parse(c.actor.tenantId),
})
export const toolContext = (c: Tool): C => ({
  projectId: uuid.parse(c.projectId),
  actor: {
    tenantId: c.tenantId,
    organizationId: uuid.parse(c.organizationId),
    userId: uuid.parse(c.principal.userId ?? c.principal.id),
  },
})
export const conflict = (s: string) => new ConflictException(s)
@Injectable()
export class Store {
  constructor(
    @InjectDataSource() readonly db: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    readonly caps: RuntimeCapabilityRegistry,
    readonly destinations: Destinations,
  ) {}
  get cases() {
    return this.db.getRepository(Requirement)
  }
  get work() {
    return this.db.getRepository(Work)
  }
  async readable(c: C) {
    const hits = await this.caps
      .require(ProjectAccessRuntimeCapability)
      .listReadable({ actor: c.actor, projectIds: [c.projectId] })
    if (!hits.some((x) => x.projectId === c.projectId))
      throw new ForbiddenException()
  }
  async target(c: C) {
    const target = await this.destinations.target(c)
    if (!target) throw conflict('delivery_project_binding_required')
    return target
  }
  async start(
    c: C,
    coordinator: string,
    requestKey: string,
    brief?: string,
    hints: Hints = {},
  ) {
    const request = { ...c, includeApplicationBindings: true }
    const access = await this.caps
      .require(ProjectAccessRuntimeCapability)
      .assertManage(request)
    const b = bindings(access)
    if (
      access.role === 'assistant' ||
      access.applicationKey !== projectType.applicationKey ||
      access.projectTypeKey !== projectType.projectTypeKey ||
      b?.coordinatorId !== coordinator
    )
      throw new ForbiddenException('delivery_project_installation_required')
    const developer = uuid.parse(b.roles.developer),
      reviewer = uuid.parse(b.roles.reviewer)
    if (
      new Set([coordinator, developer, reviewer]).size !== 3 ||
      ![developer, reviewer].every((id) => access.assistantIds?.includes(id))
    )
      throw conflict('independent_project_roles_required')
    requestKey = uuid.parse(requestKey)
    const saved = await this.cases.findOneBy({ ...scope(c), requestKey })
    if (saved && (saved.requester !== c.actor.userId || saved.coordinator !== coordinator))
      throw new ForbiddenException()
    const pending = await this.destinations.pending(c, requestKey)
    // Business identity survives Agent executions. Omitted content means continue the saved request.
    brief ??= saved?.brief ?? pending?.brief
    if (brief === undefined)
      throw conflict('No saved delivery matches this requestId. A new request requires its original requirement text.')
    if (saved && saved.brief !== brief) throw conflict('request_key_conflict')
    if (
      pending &&
      (pending.brief !== brief || pending.coordinator !== coordinator)
    )
      throw conflict('request_key_conflict')
    if (pending?.state === 'rejected') return { requestId: requestKey, cancelled: true as const }
    const target = await this.destinations.target(c)
    if (
      !pending &&
      target &&
      ((hints.repository &&
        hints.repository.toLowerCase() !== target.repository.toLowerCase()) ||
        (hints.base && hints.base !== target.base))
    )
      throw conflict(
        'The requested repository or branch does not match the current binding. Check the project delivery target first.',
      )
    if (pending?.state === 'pending' || !target) {
      const draft =
        pending ??
        (await this.destinations.prepare(
          c,
          requestKey,
          coordinator,
          brief,
          hints,
        ))
      return { requestId: requestKey, waitingForBinding: true as const, draft }
    }
    if (pending?.state === 'confirmed') {
      await this.destinations.assertConfirmed(c, pending)
    }
    await this.cases
      .createQueryBuilder()
      .insert()
      .values({
        ...scope(c),
        id: randomUUID(),
        requestKey,
        brief,
        requester: c.actor.userId,
        coordinator,
        developer,
        reviewer,
        target,
      })
      .orIgnore()
      .execute()
    const row = await this.cases.findOneByOrFail({ ...scope(c), requestKey })
    if (
      row.brief !== brief ||
      row.requester !== c.actor.userId ||
      row.coordinator !== coordinator ||
      row.developer !== developer ||
      row.reviewer !== reviewer ||
      digest(row.target) !== digest(target)
    )
      throw conflict('request_key_conflict')
    if (row.instance) return { requestId: requestKey, instanceId: row.instance, caseId: row.id }
    const api = this.caps.require(ProjectPipelineCommandsRuntimeCapability)
    let phase: 'configuration' | 'start' | 'link' = 'configuration'
    try {
      const binding = await api.configure(c, {
        configuration: configuration(developer, reviewer, c.actor.userId),
        requestId: row.id,
      })
      phase = 'start'
      const result = await api.start(c, {
        bindingId: binding.bindingId,
        objectKey: row.id,
        triggerKey: row.id,
        title: brief.slice(0, 120),
      })
      phase = 'link'
      await this.cases.update(
        { ...scope(c), id: row.id, instance: IsNull() },
        { instance: result.instanceId },
      )
      return { requestId: requestKey, caseId: row.id, instanceId: result.instanceId }
    } catch (error) {
      return startFailure(error, requestKey, row.id, phase)
    }
  }
  async get(c: C, id: string) {
    await this.readable(c)
    return this.cases.findOneByOrFail({ ...scope(c), id: uuid.parse(id) })
  }
  version(r: Requirement) {
    return {
      resolverRef: ref('requirement'),
      objectKey: r.id,
      version: String(1 + r.feedback.length),
      digest: digest([
        r.id,
        r.brief,
        r.target,
        r.requester,
        r.developer,
        r.reviewer,
        ...r.feedback,
      ]),
    }
  }
  async current(c: O) {
    if (c.subjects.length !== 1) throw conflict('one_requirement_required')
    const s = c.subjects[0]!,
      r = await this.get(c, s.objectKey)
    if (
      digest(s) !== digest(this.version(r)) ||
      digest(await this.target(c)) !== digest(r.target)
    )
      throw conflict('delivery_target_or_subject_changed')
    return r
  }
  async begin(c: O, r: Requirement, s: Step, actor?: A['executor']) {
    await this.work
      .createQueryBuilder()
      .insert()
      .values({
        ...scope(c),
        id: c.work.operationId,
        caseId: r.id,
        roundId: c.work.roundId,
        nodeId: c.work.nodeInstanceId,
        step: s,
        executor: actor?.xpertId ?? null,
        conversation: actor?.conversationId ?? null,
      })
      .orIgnore()
      .execute()
    const w = await this.work.findOneByOrFail({
      ...scope(c),
      id: c.work.operationId,
      caseId: r.id,
      step: s,
      roundId: c.work.roundId,
      nodeId: c.work.nodeInstanceId,
    })
    if (
      w.executor !== (actor?.xpertId ?? null) ||
      w.conversation !== (actor?.conversationId ?? null)
    )
      throw conflict('operation_identity_changed')
    return w
  }
  async previous(c: C, w: Work, s: Step) {
    const rows = await this.work.findBy({
      ...scope(c),
      caseId: w.caseId,
      roundId: w.roundId,
      step: s,
    })
    const results = rows.filter((r) => r.result)
    if (!results.length || new Set(results.map((r) => r.hash)).size !== 1)
      throw conflict('missing_or_ambiguous_' + s)
    return evidence.parse(results[0]!.result)
  }
  async feedback(c: C, r: Requirement) {
    return Promise.all(
      r.feedback.map(async (id) => {
        const correction = await this.db.getRepository(AcceptanceReturn).findOneBy({ ...scope(c), id, caseId: r.id })
        const row = await this.work.findOneByOrFail({
          ...scope(c),
          id: correction?.reviewId ?? id,
          caseId: r.id,
          step: 'review',
        })
        this.reference(row)
        const result = review.parse(row.result)
        if (correction) {
          if (row.hash !== correction.reviewHash || row.roundId !== correction.roundId || result.verdict !== 'pass')
            throw conflict('acceptance_return_evidence_changed')
          return { ...result, verdict: 'revise' as const, summary: correction.reason, origin: 'acceptance' as const }
        }
        if (result.verdict !== 'revise')
          throw conflict('rework_requires_rejection')
        return { ...result, origin: 'review' as const }
      }),
    )
  }
  async tool(c: Tool) {
    const ctx = toolContext(c),
      w = await this.work.findOneByOrFail({
        ...scope(ctx),
        conversation: uuid.parse(c.conversationId),
        executor: uuid.parse(c.xpertId),
      })
    const r = await this.get(ctx, w.caseId)
    if (!r.instance || digest(await this.target(ctx)) !== digest(r.target))
      throw conflict('inactive_delivery')
    const g = await this.caps
      .require(ProjectPipelinesRuntimeCapability)
      .graph(ctx, r.instance)
    const n = g.nodes.find((n) => n.id === w.nodeId)
    if (
      g.roundId !== w.roundId ||
      g.round.state !== 'active' ||
      n?.projection.state.lifecycle !== 'active' ||
      n.projection.state.freshness !== 'current'
    )
      throw conflict('inactive_node')
    return { ctx, r, w }
  }
  async sealOpinion(c: C, w: Work, result: ReturnType<typeof review.parse>) {
    return this.db.transaction(async (manager) => {
      await manager.findOneOrFail(Requirement, {
        where: { ...scope(c), id: w.caseId },
        lock: { mode: 'pessimistic_write' },
      })
      const rows = await manager.findBy(Work, {
        ...scope(c),
        caseId: w.caseId,
        roundId: w.roundId,
        step: w.step,
      })
      const previous = rows.find((row) => row.result)
      if (previous) {
        this.reference(previous)
        const recorded = review.parse(previous.result)
        if (
          recorded.head !== result.head ||
          recorded.base !== result.base ||
          recorded.number !== result.number
        )
          throw conflict('recorded_review_candidate_changed')
        result = recorded
      }
      const hash = digest(result)
      await manager.update(
        Work,
        { ...scope(c), id: w.id, hash: IsNull() },
        { result, hash },
      )
      return this.reference(
        await manager.findOneByOrFail(Work, { ...scope(c), id: w.id }),
      )
    })
  }
  async advance(c: O) {
    const proposal = c.inputs.proposal
    if (proposal?.kind !== 'evidence' || c.subjects.length !== 1)
      throw conflict('rejected_review_required')
    const subject = c.subjects[0]!
    const round = Number(subject.version)
    if (![1, 2].includes(round)) throw conflict('review_round_limit')
    const previous = await this.work.findOneByOrFail({
      ...scope(c),
      id: uuid.parse(proposal.value.objectKey),
      caseId: subject.objectKey,
      roundId: c.work.roundId,
      step: 'review',
    })
    if (
      digest(this.reference(previous)) !== digest(proposal.value) ||
      review.parse(previous.result).verdict !== 'revise'
    )
      throw conflict('rejected_review_required')
    const r = await this.get(c, subject.objectKey)
    if (!r.instance || digest(r.target) !== digest(await this.target(c)))
      throw conflict('inactive_delivery')
    const graph = await this.caps
      .require(ProjectPipelinesRuntimeCapability)
      .graph(c, r.instance)
    const w = await this.begin(c, r, 'advance')
    if (graph.roundId === c.work.roundId) {
      if (
        graph.round.state !== 'active' ||
        !['active', 'waiting'].includes(graph.runState)
      )
        throw conflict('inactive_round')
      await this.db.transaction(async (manager) => {
        const row = await manager.findOneOrFail(Requirement, {
          where: { ...scope(c), id: r.id },
          lock: { mode: 'pessimistic_write' },
        })
        if (row.feedback[round - 1] === previous.id) return
        if (digest(subject) !== digest(this.version(row)))
          throw conflict('stale_review_round')
        row.feedback = [...row.feedback, previous.id]
        await manager.save(row)
      })
      await this.caps
        .require(ProjectPipelineCommandsRuntimeCapability)
        .nextRound(c, {
          instanceId: r.instance,
          requestId: previous.id,
          expectedRevision: graph.instance.revision,
        })
    } else if (r.feedback[round - 1] !== previous.id) {
      throw conflict('stale_review_round')
    }
    return {
      status: 'succeeded' as const,
      receiptKey: w.id,
      outputs: { result: await this.seal(c, w, review.parse(previous.result)) },
    }
  }
  async seal(c: C, w: Work, data: Evidence) {
    const result = evidence.parse(data),
      hash = digest(result)
    await this.work.update(
      { ...scope(c), id: w.id, hash: IsNull() },
      { result, hash },
    )
    const saved = await this.work.findOneByOrFail({ ...scope(c), id: w.id })
    if (saved.hash !== hash) throw conflict('immutable_result_conflict')
    return this.reference(saved)
  }
  reference(w: Work): ProjectPipelineEvidenceRef {
    if (!w.hash || !w.result || digest(w.result) !== w.hash)
      throw conflict('incomplete_evidence')
    return {
      resolverRef: ref('evidence'),
      schemaRef: ref('result'),
      objectKey: w.id,
      version: w.hash,
      digest: w.hash,
      producerOperationId: w.id,
    }
  }
  async read(c: C, v: ProjectPipelineEvidenceRef) {
    await this.readable(c)
    const w = await this.work.findOneByOrFail({
      ...scope(c),
      id: uuid.parse(v.objectKey),
    })
    if (digest(v) !== digest(this.reference(w)))
      throw conflict('evidence_identity_changed')
    return evidence.parse(w.result)
  }
}
