import { z } from 'zod/v3'
import { Injectable } from '@nestjs/common'
import {
  projectPipelineSubjectVersionSchema,
  type ProjectPipelineEvidenceRef,
  type ProjectPipelineJsonValue,
  type ProjectPipelinePolicyReceipt,
  type ProjectPipelineSubjectVersion,
} from '@xpert-ai/contracts'
import {
  ProjectPipelineRuntimeAdapterProvider as Adapter,
  type ProjectPipelineContext as C,
  type ProjectPipelineOperationContext as O,
  type ProjectPipelineAssistantContext as A,
} from '@xpert-ai/plugin-sdk'
import { Runtime } from './runtime.js'
import { Store, conflict } from './store.js'
import {
  ref,
  maxReviewRounds,
  digest,
  assessment,
  evidence,
  review,
  steps,
  lane,
  type Step,
} from './domain.js'
@Injectable()
@Adapter('subject', ref('requirement'))
class Subject {
  readonly kind = 'subject'
  readonly ref = ref('requirement')
  constructor(readonly store: Store) {}
  async resolve(c: C, id: ProjectPipelineJsonValue) {
    return this.store.version(await this.store.get(c, z.string().min(1).parse(id)))
  }
  async checkCurrent(c: C, s: ProjectPipelineSubjectVersion) {
    const row = await this.store.get(c, s.objectKey)
    return (
      digest(s) === digest(this.store.version(row)) &&
      digest(row.target) === digest(await this.store.target(c))
    )
  }
  async resolveEntry(c: C, id: string) {
    const r = await this.store.get(c, id)
    return {
      xpertId: r.coordinator,
      viewKey: 'platform.project-tasks__timeline',
      parameters: { initialTab: 'pipeline', instanceId: r.instance ?? '' },
    }
  }
}
@Injectable()
@Adapter('schema', ref('subject'))
class SubjectSchema {
  readonly kind = 'schema'
  readonly ref = ref('subject')
  parse(v: unknown) {
    return projectPipelineSubjectVersionSchema.parse(v)
  }
}
@Injectable()
@Adapter('schema', ref('result'))
class ResultSchema {
  readonly kind = 'schema'
  readonly ref = ref('result')
  parse(v: unknown) {
    return evidence.parse(v)
  }
}
@Injectable()
@Adapter('evidence', ref('evidence'))
class Resolver {
  readonly kind = 'evidence'
  readonly ref = ref('evidence')
  constructor(readonly store: Store) {}
  read(c: C, v: ProjectPipelineEvidenceRef) {
    return this.store.read(c, v)
  }
}
function operation(step: Step) {
  if (lane(step) === 'service') {
    @Injectable()
    @Adapter('operation', ref(step))
    class Service {
      readonly kind = 'operation'
      readonly ref = ref(step)
      constructor(readonly runtime: Runtime) {}
      execute(c: O) {
        return this.runtime.operate(c, step, true)
      }
      inspect(c: O) {
        return this.runtime.operate(c, step, false)
      }
    }
    Object.defineProperty(Service, 'name', { value: 'Delivery_' + step })
    return Service
  }
  @Injectable()
  @Adapter('assistant_operation', ref(step))
  class Assistant {
    readonly kind = 'assistant_operation'
    readonly ref = ref(step)
    constructor(readonly runtime: Runtime) {}
    prepare(c: A) {
      return this.runtime.prepare(c, step)
    }
    collect(c: A) {
      return this.runtime.collect(c, step)
    }
    reconcile(c: A) {
      return this.runtime.collect(c, step)
    }
  }
  Object.defineProperty(Assistant, 'name', { value: 'Delivery_' + step })
  return Assistant
}
function policy(
  key: 'risk' | 'verdict' | 'review_route' | 'entry' | 'approval' | 'limit',
) {
  @Injectable()
  @Adapter('policy', ref(key))
  class Policy {
    readonly kind = 'policy'
    readonly ref = ref(key)
    constructor(readonly store: Store) {}
    async evaluate(c: O): Promise<ProjectPipelinePolicyReceipt> {
      if (key === 'approval' || key === 'limit')
        return { status: 'blocked' as const, code: 'decision_required' }
      if (key === 'entry') {
        const r = await this.store.current(c)
        return {
          status: 'decided' as const,
          outcome: r.feedback.length ? 'repair' : 'initial',
          evidence: [],
        }
      }
      const i = c.inputs.proposal
      if (i?.kind !== 'evidence') throw conflict('missing_proposal')
      const result = await this.store.read(c, i.value)
      const outcome =
        key === 'risk'
          ? assessment.parse(result).risk === 'routine'
            ? 'routine'
            : 'decision'
          : key === 'review_route' &&
            review.parse(result).verdict === 'revise' &&
            (await this.store.current(c)).feedback.length + 1 ===
              maxReviewRounds
          ? 'limit'
          : review.parse(result).verdict
      return { status: 'decided' as const, outcome, evidence: [i.value] }
    }
    async authorizeDecision(
      c: O,
      i: { candidateSelectionKey: string; outcome: string },
    ) {
      const r = await this.store.current(c)
      return (
        r.requester === c.actor.userId &&
        i.candidateSelectionKey === 'requester' &&
        (key === 'approval'
          ? ['approve', 'stop']
          : key === 'limit'
          ? ['rescope', 'stop']
          : []
        ).includes(i.outcome)
      )
    }
  }
  Object.defineProperty(Policy, 'name', { value: 'Delivery_' + key })
  return Policy
}
export const adapters = [
  Subject,
  SubjectSchema,
  ResultSchema,
  Resolver,
  ...steps.map(operation),
  ...(
    ['entry', 'risk', 'verdict', 'review_route', 'approval', 'limit'] as const
  ).map(policy),
]
