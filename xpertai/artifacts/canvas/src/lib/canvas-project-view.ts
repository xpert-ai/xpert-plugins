import { ForbiddenException } from '@nestjs/common'
import type { ContentDocumentScope } from '@xpert-ai/plugin-sdk'
import type { XpertResolvedViewHostContext, XpertExtensionViewManifest, XpertViewActionRequest, XpertViewQuery } from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import type { CanvasBoardSnapshotService } from './canvas-board-snapshot.service.js'
import type { CanvasService } from './canvas.service.js'
import type { CanvasContentProvider } from './canvas-content.provider.js'
import { CANVAS_BOARD_VIEW_KEY, CANVAS_ICON, CANVAS_PLUGIN_NAME, CANVAS_PROVIDER_KEY, CANVAS_REMOTE_ENTRY_KEY } from './constants.js'

import { boardTitle as label } from './canvas-labels.js'
const actions = ['open_document', 'board.publish', 'board.revoke', 'board.publication']
// Project resource access is independent of the Assistant's Canvas tools.
export function isLibraryHost(host: XpertResolvedViewHostContext) {
  return host.hostType === 'project' || (host.hostType === 'agent' &&
    Boolean(host.runtimeScope?.projectId))
}

export function libraryManifest(hostType: 'project' | 'agent' = 'project'): XpertExtensionViewManifest {
  return { key: CANVAS_BOARD_VIEW_KEY, title: label, hostType,
    slot: hostType === 'agent' ? 'agent.workbench' : 'project.content',
    ...(hostType === 'agent' ? { activation: { projectResource: true } } : {}),
    icon: { type: 'svg', value: CANVAS_ICON, color: '#0f766e' },
    source: { provider: CANVAS_PROVIDER_KEY, plugin: CANVAS_PLUGIN_NAME }, refreshable: false,
    workbench: { openMode: 'on-demand', menu: { enabled: false } },
    view: { type: 'remote_component', runtime: 'react', protocolVersion: 1,
      component: { isolation: 'iframe', entry: CANVAS_REMOTE_ENTRY_KEY }, dataSource: { mode: 'platform' } },
    dataSource: { mode: 'platform', cache: { enabled: false }, querySchema: { supportsSelection: true, supportsParameters: true } },
    actions: actions.map(key => ({ key, label, actionType: 'invoke', requiredHostAccess: key === 'open_document' ? 'read' : 'manage' })),
    clientCommands: ['workbench.content.status', 'workbench.content.close', 'workbench.content.copyLink', 'workbench.clipboard.write']
      .map(key => ({ key, label, required: key === 'workbench.content.status' })) }
}

const id = z.string().uuid()
const target = z.object({ documentId: id, contentId: id, collaborationSchemaVersion: z.literal(2) })

export function libraryScope(host: XpertResolvedViewHostContext): ContentDocumentScope {
  const runtime = host.runtimeScope
  const projectId = host.hostType === 'project' ? host.hostId : runtime?.projectId
  if (!isLibraryHost(host) || host.hostState?.restricted === true ||
      (runtime?.projectId && runtime.projectId !== projectId) ||
      (runtime?.project && runtime.project.id !== projectId) ||
      (host.hostType === 'agent' && !runtime?.projectAccess?.canRead))
    throw new ForbiddenException('canvas.project_mismatch')
  return {
    actor: { tenantId: id.parse(host.tenantId), organizationId: id.parse(host.organizationId), userId: id.parse(host.userId) },
    projectId: id.parse(projectId),
    ...(host.hostType === 'agent' ? { assistantId: id.parse(host.hostId) } : {})
  }
}

export class CanvasProjectView {
  constructor(private readonly content: CanvasContentProvider, private readonly service: CanvasService,
    private readonly publications?: CanvasBoardSnapshotService) {}

  async read(host: XpertResolvedViewHostContext, query: XpertViewQuery) {
    const scope = libraryScope(host)
    const documentId = id.parse(query.selectionId)
    const contentId = id.optional().parse(query.parameters?.contentId)
    const board = await this.content.resolveBoard(scope, documentId, contentId)
    return { items: [], meta: { documentId, ...board } }
  }

  async action(host: XpertResolvedViewHostContext, key: string, request: XpertViewActionRequest) {
    if (!actions.includes(key)) throw new ForbiddenException('canvas.action_denied')
    const scope = libraryScope(host)
    const { documentId, contentId } = target.parse(request.input)
    if (request.targetId && request.targetId !== documentId) throw new ForbiddenException('canvas.invalid_binding')
    const board = await this.content.resolveBoard(scope, documentId, contentId)
    const actor = { ...scope.actor, projectId: scope.projectId, assistantId: scope.assistantId }
    if (key === 'open_document') {
      const collab = await this.service.createCollaborationSession(actor, documentId, board.canWrite ? 'write' : 'read')
      return { collab, canManage: board.canManage, revision: board.revision }
    }
    if (!board.canManage || !this.publications) throw new ForbiddenException('canvas.share_denied')
    if (key === 'board.publication') return this.publications.status(actor, documentId)
    if (key === 'board.revoke') {
      const { previous } = target.extend({ previous: id }).strict().parse(request.input)
      return this.publications.revoke(actor, documentId, previous)
    }
    return this.publications.publish(actor, documentId, request.input)
  }
}
