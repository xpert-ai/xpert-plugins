import { Injectable, ForbiddenException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ProjectAccessRuntimeCapability, ProjectPipelineCommandsRuntimeCapability, ProjectPipelinesRuntimeCapability, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { AcceptanceReturn, Requirement } from './entities.js'
import { Store, scope, conflict } from './store.js'
import { Forge } from './forge.js'
import { digest, review, maxReviewRounds } from './domain.js'

/** Recovery for a reviewed, empty PR that cannot be merged; independent opinions remain immutable. */
@Injectable()
export class AcceptanceReturns {
  constructor(readonly store: Store) {}

  async request(c: ProjectPipelineContext, coordinator: string, reviewId: string, reason: string) {
    const access = await this.store.caps.require(ProjectAccessRuntimeCapability).assertManage(c)
    if (access.role === 'assistant') throw new ForbiddenException()
    const w = await this.store.work.findOneByOrFail({ ...scope(c), id: reviewId, step: 'review' })
    const r = await this.store.get(c, w.caseId)
    if (r.requester !== c.actor.userId || r.coordinator !== coordinator || !r.instance)
      throw new ForbiddenException()
    this.store.reference(w)
    const opinion = review.parse(w.result)
    if (opinion.verdict !== 'pass' || digest(r.target) !== digest(await this.store.target(c)))
      throw conflict('acceptance_return_not_available')
    const commands = this.store.caps.require(ProjectPipelineCommandsRuntimeCapability)
    const graph = await this.store.caps.require(ProjectPipelinesRuntimeCapability).graph(c, r.instance)
    const repository = this.store.db.getRepository(AcceptanceReturn)
    let saved = await repository.findOneBy({ ...scope(c), caseId: r.id, roundId: w.roundId })
    if (saved) {
      if (saved.reviewId !== reviewId || saved.reviewHash !== w.hash || saved.requestedBy !== c.actor.userId || saved.reason !== reason || !r.feedback.includes(saved.id))
        throw conflict('acceptance_return_conflict')
      if (graph.roundId !== w.roundId) return { continued: true }
    } else {
      const reviewed = graph.nodes.find((n) => n.id === w.nodeId)
      const merge = graph.nodes.find((n) => n.projection.nodeKey === 'merge')
      if (graph.roundId !== w.roundId || graph.round.state !== 'active' || !['active', 'waiting'].includes(graph.runState) ||
        reviewed?.projection.state.lifecycle !== 'completed' || !['unknown', 'failed'].includes(merge?.projection.state.runtime ?? '') ||
        graph.round.sequence >= maxReviewRounds || r.feedback.length + 1 !== graph.round.sequence)
        throw conflict('acceptance_return_not_available')
      // An unmerged PR with identical head/base explains this rejected merge without replaying it.
      const forge = await Forge.open(r.target)
      const pr = await forge.getPR(r.id, opinion.number)
      if (pr.merged || pr.head.sha !== opinion.head || pr.base.sha !== opinion.base || opinion.head !== opinion.base)
        throw conflict('acceptance_return_candidate_changed')
      saved = await this.store.db.transaction(async (manager) => {
        const current = await manager.findOneOrFail(Requirement, {
          where: { ...scope(c), id: r.id }, lock: { mode: 'pessimistic_write' },
        })
        if (digest(this.store.version(current)) !== digest(this.store.version(r)))
          throw conflict('acceptance_return_conflict')
        const correction = manager.create(AcceptanceReturn, {
          ...scope(c), id: randomUUID(), caseId: r.id, roundId: w.roundId,
          reviewId, reviewHash: w.hash!, requestedBy: c.actor.userId, reason, createdAt: new Date(),
        })
        await manager.save(correction)
        current.feedback = [...current.feedback, correction.id]
        await manager.save(current)
        return correction
      })
    }
    await commands.nextRound(c, {
      instanceId: r.instance, requestId: saved.id, expectedRevision: graph.instance.revision,
    })
    return { continued: true }
  }
}
