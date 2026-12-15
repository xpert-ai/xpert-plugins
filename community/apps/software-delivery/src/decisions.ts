import { localizedText } from './i18n.js'
import { Injectable, ForbiddenException } from '@nestjs/common'
import { IsNull, LessThanOrEqual, Not } from 'typeorm'
import { randomUUID } from 'node:crypto'
import {
  AgentEventSourceStrategy,
  ProjectAccessRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  type AgentEventContext as Event,
  type AgentOutputSource,
  type PluginAgentEventSource,
} from '@xpert-ai/plugin-sdk'
import { decisionKind, limitChoices } from './domain.js'
import { Store, scope, uuid, bindings } from './store.js'
import { Notice } from './entities.js'
const ctx = (e: Event) => ({
  actor: {
    userId: e.userId,
    tenantId: e.tenantId,
    organizationId: e.organizationId,
  },
  projectId: uuid.parse(e.projectId),
})
const key = 'software_delivery.decisions'
const choices: Record<string, ReturnType<typeof localizedText>> = {
  approve: localizedText('decisions.approve'),
  stop: localizedText('decisions.stop'),
  rescope: limitChoices.rescope,
}
@Injectable()
@AgentEventSourceStrategy(key)
export class Decisions implements PluginAgentEventSource {
  readonly key = key
  readonly protocolVersion = 1
  readonly eventTypes = []
  constructor(readonly store: Store) {}
  get notices() {
    return this.store.db.getRepository(Notice)
  }
  private async access(e: Event) {
    const c = ctx(e)
    if (e.sourceBindingRef !== c.projectId) throw new ForbiddenException()
    const request = { ...c, includeApplicationBindings: true }
    const a = await this.store.caps
      .require(ProjectAccessRuntimeCapability)
      .assertManage(request)
    if (bindings(a).coordinatorId !== e.xpertId) throw new ForbiddenException()
    return c
  }
  async configure(e: Event, enabled: boolean) {
    if (enabled) await this.access(e)
  }
  async handle() {
    return { status: 'ignored' as const, reasonCode: 'manual_requests_only' }
  }
  async drain() {
    return { more: false }
  }
  private where(e: Event) {
    return {
      ...scope(ctx(e)),
      binding: e.bindingId,
      revision: e.bindingRevision,
      userId: e.userId,
    }
  }
  private async current(e: Event, n: Notice) {
    const c = await this.access(e),
      r = await this.store.get(c, n.caseId)
    if (r.requester !== e.userId || r.coordinator !== e.xpertId || !r.instance)
      throw new ForbiddenException()
    const g = await this.store.caps
      .require(ProjectPipelinesRuntimeCapability)
      .graph(c, r.instance)
    const a = g.attentions.find(
      (a) =>
        a.id === n.attention &&
        a.kind === 'human' &&
        a.inputDigest === n.inputDigest &&
        a.generation === n.generation,
    )
    return { c, r, a }
  }
  readonly outputs: AgentOutputSource = {
    kinds: [
      {
        key: decisionKind,
        label: localizedText('decisions.kind'),
      },
    ],
    listPending: async (e, limit) => {
      const c = await this.access(e),
        where = this.where(e)
      const gapi = this.store.caps.require(ProjectPipelinesRuntimeCapability)
      for (const r of await this.store.cases.findBy({
        ...scope(c),
        requester: e.userId,
        coordinator: e.xpertId,
        instance: Not(IsNull()),
      })) {
        const g = await gapi.graph(c, r.instance!)
        for (const a of g.attentions.filter(
          (a) => a.kind === 'human' && a.state === 'open',
        )) {
          if (!a.outcomes.every((k) => Object.hasOwn(choices, k))) continue
          const now = new Date()
          await this.notices
            .createQueryBuilder()
            .insert()
            .values({
              ...where,
              id: randomUUID(),
              caseId: r.id,
              attention: a.id,
              version: a.revision,
              generation: a.generation,
              inputDigest: a.inputDigest,
              created: now,
              due: now,
            })
            .orIgnore()
            .execute()
        }
      }
      const rows = await this.notices.find({
        where: {
          ...where,
          message: IsNull(),
          choice: IsNull(),
          due: LessThanOrEqual(new Date()),
        },
        take: limit,
        order: { created: 'ASC' },
      })
      return rows.map((n) => ({
        schemaVersion: 1,
        kind: decisionKind,
        key: n.id,
        revision: String(n.version),
        recipientId: e.userId,
        publishedAt: n.created.toISOString(),
      }))
    },
    acknowledge: async (e, ref, id) => {
      if (ref.kind !== decisionKind || ref.recipientId !== e.userId)
        return 'conflict'
      const where = {
        ...this.where(e),
        id: ref.key,
        version: Number(ref.revision),
      }
      const result = await this.notices.update(
        { ...where, message: IsNull() },
        { message: id },
      )
      if (
        !result.affected &&
        !(await this.notices.existsBy({ ...where, message: id }))
      )
        return 'conflict'
    },
    defer: async (e, ref, date) => {
      if (ref.kind === decisionKind && ref.recipientId === e.userId)
        await this.notices.update(
          {
            ...this.where(e),
            id: ref.key,
            version: Number(ref.revision),
            message: IsNull(),
          },
          { due: date ? new Date(date) : null },
        )
    },
    resolveForRecipient: async (e, ref) => {
      if (ref.kind !== decisionKind || ref.recipientId !== e.userId)
        return { status: 'forbidden' }
      const n = await this.notices.findOneBy({
        ...this.where(e),
        id: ref.key,
        version: Number(ref.revision),
      })
      if (!n) return { status: 'superseded' }
      const { a, r, c } = await this.current(e, n)
      if (!a || a.state !== 'open' || a.revision !== n.version)
        return { status: 'superseded' }
      const fields = [
        { label: localizedText('decisions.requirement'), value: r.brief.slice(0, 500) },
      ]
      for (const v of a.inputEvidence) {
        const proposal = await this.store.read(c, v)
        fields.push({
          label: localizedText('decisions.assessment'),
          value: proposal.summary.slice(0, 500),
        })
      }
      return {
        status: 'visible',
        title: 'Software delivery needs your decision',
        fields,
        decision: {
          type: 'human_decision',
          schemaVersion: 1,
          requestVersion: n.version,
          choices: a.outcomes.map((k) => ({
            key: k,
            label: k === 'stop' && a.outcomes.includes('rescope') ? limitChoices.stop : choices[k]!,
          })),
        },
      }
    },
    submitDecision: async (e, input) => {
      const n = await this.notices.findOneBy({
        ...this.where(e),
        id: input.requestId,
      })
      if (!n) return { status: 'forbidden' }
      if (
        n.version !== input.requestVersion ||
        String(n.version) !== input.sourceRevision
      )
        return { status: 'stale' }
      const { a, c } = await this.current(e, n)
      if (n.choice)
        return {
          status:
            n.choice === input.choice
              ? 'already_recorded'
              : 'conflicting_choice',
        }
      if (!a || a.state === 'superseded' || !a.outcomes.includes(input.choice))
        return { status: 'stale' }
      try {
        // The stable command identity reconciles a committed decision after a lost card reply.
        const out = await this.store.caps
          .require(ProjectPipelineCommandsRuntimeCapability)
          .decide(c, {
            requestId: n.id,
            attentionId: n.attention,
            expectedRevision: n.version,
            inputDigest: n.inputDigest,
            generation: n.generation,
            outcome: input.choice,
            evidence: a.inputEvidence,
          })
        await this.notices.update(
          { ...this.where(e), id: n.id, choice: IsNull() },
          { choice: input.choice },
        )
        return { status: 'recorded', decisionId: out.decisionId }
      } catch (error) {
        if (a.state === 'resolved') return { status: 'closed' }
        throw error
      }
    },
  }
}
