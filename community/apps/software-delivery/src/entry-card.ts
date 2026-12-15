import { Injectable, Logger } from '@nestjs/common'
import type { ConversationResourceCard } from '@xpert-ai/contracts'
import {
  emitResourceCard,
  ResourceCardProvider,
  type IResourceCardProvider,
  type ResourceCardContext,
  type ResourceCardReadRequest,
  type ResourceCardResolution,
} from '@xpert-ai/plugin-sdk'
import { BindingRequest } from './entities.js'
import { ns } from './domain.js'
import { Store, scope, uuid } from './store.js'

export function pipelineEntryCard(
  projectId: string,
  instanceId: string,
  brief: string,
  resource: ConversationResourceCard['resource'],
): ConversationResourceCard {
  return {
    resource,
    title: 'View this delivery pipeline',
    description: brief.slice(0, 240),
    open: {
      target: 'assistant.project',
      projectId,
      viewKey: 'platform.project-tasks__timeline',
      parameters: { initialTab: 'pipeline', pipelineInstanceId: instanceId },
    },
  }
}

@Injectable()
@ResourceCardProvider(
  { namespace: ns, type: 'pipeline-run' },
  { namespace: ns, type: 'binding-request' },
)
export class DeliveryEntryCards implements IResourceCardProvider {
  private readonly logger = new Logger(DeliveryEntryCards.name)
  constructor(readonly store: Store) {}

  async emitStarted(projectId: string, result: { caseId: string; instanceId: string }, brief: string) {
    // The instance has already committed. A display failure must never replay its creation.
    try {
      await emitResourceCard(pipelineEntryCard(projectId, result.instanceId, brief, {
        namespace: ns, type: 'pipeline-run', id: result.caseId,
      }))
      return true
    } catch {
      this.logger.warn('Delivery started; entry card emission unavailable')
      return false
    }
  }

  async resolveMany(c: ResourceCardContext, requests: readonly ResourceCardReadRequest[]): Promise<ResourceCardResolution[]> {
    const project = uuid.safeParse(c.projectId)
    if (!project.success || !c.organizationId)
      return requests.map(({ key }) => ({ key, status: 'unavailable', reason: 'forbidden' }))
    const ctx = {
      projectId: project.data,
      actor: { tenantId: c.tenantId, organizationId: c.organizationId, userId: c.userId },
    }
    await this.store.readable(ctx)
    const owner = { ...scope(ctx), requester: c.userId }
    return Promise.all(requests.map(async ({ key, card }): Promise<ResourceCardResolution> => {
      c.signal.throwIfAborted()
      const missing: ResourceCardResolution = { key, status: 'unavailable', reason: 'not_found' }
      if (card.resource.namespace !== ns || !uuid.safeParse(card.resource.id).success)
        return missing
      let requirement
      if (card.resource.type === 'pipeline-run') {
        // The host supplies a persisted card; access is scoped to its project and requester.
        // A recovery execution may legitimately display the same business request again.
        requirement = await this.store.cases.findOneBy({ ...owner, id: card.resource.id })
      } else if (card.resource.type === 'binding-request') {
        const pending = await this.store.db.getRepository(BindingRequest).findOneBy({
          ...owner, id: card.resource.id,
        })
        if (!pending || pending.state === 'rejected') return missing
        // Refresh the original card without creating messages, executions or additional instances.
        requirement = pending.state === 'confirmed'
          ? await this.store.cases.findOneBy({ ...owner, requestKey: pending.requestKey })
          : null
        if (!requirement?.instance) return { key, status: 'resolved', card }
      } else return missing
      if (!requirement?.instance) return missing
      return {
        key,
        status: 'resolved',
        card: pipelineEntryCard(ctx.projectId, requirement.instance, requirement.brief, card.resource),
      }
    }))
  }
}
