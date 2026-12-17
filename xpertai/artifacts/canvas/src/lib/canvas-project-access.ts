import { ForbiddenException } from '@nestjs/common'
import { ProjectAccessRuntimeCapability, type RuntimeCapabilityResolver } from '@xpert-ai/plugin-sdk'
import type { CanvasDocument } from './entities/index.js'
import type { CanvasScope } from './types.js'

/** Authorize the original requester again in queued jobs, even if the worker has system privileges. */
export async function requireShareManager(runtime: RuntimeCapabilityResolver | undefined, scope: CanvasScope, doc: CanvasDocument) {
  const { tenantId, organizationId, userId, projectId, assistantId } = scope
  if (!userId || !tenantId || !organizationId || tenantId !== doc.tenantId || organizationId !== doc.organizationId ||
      (projectId ?? null) !== (doc.projectId ?? null)) throw new ForbiddenException('canvas.share_denied')
  if (!projectId) {
    if (doc.createdById !== userId) throw new ForbiddenException('canvas.share_denied')
    return
  }
  const api = runtime?.get(ProjectAccessRuntimeCapability)
  if (!api) throw new ForbiddenException('canvas.share_denied')
  const input = { actor: { tenantId, organizationId, userId }, projectId }
  if (assistantId) await api.assertAssistant({ ...input, assistantId })
  const access = await api.assertManage(input)
  if (access.projectId !== projectId || access.archived || !access.canManage ||
      (access.role !== 'owner' && access.role !== 'manager')) throw new ForbiddenException('canvas.share_denied')
}
