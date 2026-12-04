import { Injectable } from '@nestjs/common'
import {
  AGENT_WORKBENCH_SLOT,
  type XpertExtensionViewManifest,
  type XpertResolvedViewHostContext,
  type XpertViewFileAccessRequest,
  type XpertViewQuery
} from '@xpert-ai/contracts'
import {
  ViewExtensionProvider,
  type IXpertViewExtensionProvider,
  type ProjectPipelineContext
} from '@xpert-ai/plugin-sdk'
import { FEATURE, PLUGIN_NAME, label } from './constants.js'
import { conflict } from './store.js'
import { VideoDelivery, VIDEO_VIEW, VIDEO_VIEW_PROVIDER } from './delivery.js'

@Injectable()
@ViewExtensionProvider(VIDEO_VIEW_PROVIDER)
export class VideoDeliveryView implements IXpertViewExtensionProvider {
  constructor(readonly delivery: VideoDelivery) {}
  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent' || context.hostType === 'project'
  }
  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!this.supports(context) || slot !== (context.hostType === 'agent' ? AGENT_WORKBENCH_SLOT : 'task.management'))
      return []
    return [
      {
        key: VIDEO_VIEW,
        hostType: context.hostType,
        slot,
        title: label('Accepted video', '已验收视频'),
        source: { provider: VIDEO_VIEW_PROVIDER, plugin: PLUGIN_NAME },
        ...(context.hostType === 'agent' ? { activation: { requiredFeatures: [FEATURE], projectResource: true } } : {}),
        workbench: { openMode: 'on-demand', menu: { enabled: false } },
        view: {
          type: 'detail',
          fields: [
            { key: 'fileName', label: label('Video', '视频') },
            { key: 'sha256', label: label('SHA-256', 'SHA-256') }
          ]
        },
        dataSource: { mode: 'platform', cache: { enabled: false }, querySchema: { supportsSelection: true } },
        fileAccess: { purposes: ['preview', 'download'] }
      }
    ]
  }
  private scope(context: XpertResolvedViewHostContext, key: string): ProjectPipelineContext {
    if (!this.supports(context) || key !== VIDEO_VIEW) throw conflict('VIDEO_DELIVERY_VIEW_NOT_FOUND')
    const projectId = context.runtimeScope?.projectId ?? (context.hostType === 'project' ? context.hostId : null)
    if (!projectId) throw conflict('VIDEO_PROJECT_REQUIRED')
    return {
      projectId,
      actor: { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }
    }
  }
  async getViewData(context: XpertResolvedViewHostContext, key: string, query: XpertViewQuery) {
    const c = this.scope(context, key)
    if (!query.selectionId) return { item: null }
    const { video } = await this.delivery.read(c, query.selectionId)
    return { item: { fileName: video.fileName, sha256: video.sha256 } }
  }
  async resolveViewFile(context: XpertResolvedViewHostContext, key: string, request: XpertViewFileAccessRequest) {
    const c = this.scope(context, key)
    if (!request.targetId || !['preview', 'download'].includes(request.purpose))
      throw conflict('VIDEO_DELIVERY_REQUEST_INVALID')
    return this.delivery.file(c, request.targetId, request.fileKey, request.purpose)
  }
}
