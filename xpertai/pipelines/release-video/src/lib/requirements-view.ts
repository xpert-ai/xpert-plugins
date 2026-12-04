import { Injectable } from '@nestjs/common'
import { AGENT_WORKBENCH_SLOT, type ConversationResourceCard, type XpertExtensionViewManifest,
  type XpertResolvedViewHostContext, type XpertViewQuery, type XpertViewFileAccessRequest } from '@xpert-ai/contracts'
import { ViewExtensionProvider, type IXpertViewExtensionProvider, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { VideoRequirements } from './requirements.js'
import { filePath } from './requirements-schema.js'
import { conflict } from './store.js'
import { FEATURE, PLUGIN_NAME, NAMESPACE, digest, label } from './constants.js'
export const REQUIREMENTS_VIEW_PROVIDER = 'release_video.requirements'
const viewKey = `${REQUIREMENTS_VIEW_PROVIDER}__document`
export function requirementsCard(projectId: string, path: string): ConversationResourceCard {
  const file = { viewKey, targetId: path, fileKey: 'current' }
  return { resource: { namespace: NAMESPACE, type: 'requirements-draft', id: digest({ projectId, path }) },
    title: '视频需求文档', description: '打开当前草稿；已启动的制作继续使用其固定副本。',
    open: { target: 'workbench.file', ...file },
    content: [{ kind: 'file-list', files: [{ id: path, title: path.split('/').at(-1)!, file }] }] }
}
@Injectable()
@ViewExtensionProvider(REQUIREMENTS_VIEW_PROVIDER)
export class VideoRequirementsView implements IXpertViewExtensionProvider {
  constructor(readonly requirements: VideoRequirements) {}
  supports(context: XpertResolvedViewHostContext) { return context.hostType === 'agent' || context.hostType === 'project' }
  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!this.supports(context) || slot !== (context.hostType === 'agent' ? AGENT_WORKBENCH_SLOT : 'task.management')) return []
    return [{ key: 'document', hostType: context.hostType, slot, title: label('Video requirements', '视频需求'),
      source: { provider: REQUIREMENTS_VIEW_PROVIDER, plugin: PLUGIN_NAME },
      ...(context.hostType === 'agent' ? { activation: { requiredFeatures: [FEATURE], projectResource: true } } : {}),
      workbench: { openMode: 'on-demand', menu: { enabled: false } },
      view: { type: 'detail', fields: [{ key: 'path', label: label('File', '文件') }] },
      dataSource: { mode: 'platform', cache: { enabled: false }, querySchema: { supportsSelection: true } },
      fileAccess: { purposes: ['preview', 'download'] } }]
  }
  private scope(context: XpertResolvedViewHostContext, key: string): ProjectPipelineContext {
    const projectId = context.runtimeScope?.projectId ?? (context.hostType === 'project' ? context.hostId : undefined)
    if (!this.supports(context) || key !== 'document' || !projectId) throw conflict('VIDEO_PROJECT_REQUIRED')
    return { projectId, actor: { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId } }
  }
  private path(value: string) {
    const path = filePath.parse(value)
    if (!path.startsWith('video-briefs/') || !path.endsWith('.md')) throw conflict('VIDEO_REQUIREMENTS_PATH_INVALID')
    return path
  }
  async getViewData(context: XpertResolvedViewHostContext, key: string, query: XpertViewQuery) {
    const c = this.scope(context, key)
    if (!query.selectionId) return { item: null }
    const path = this.path(query.selectionId)
    await this.requirements.read(c, { kind: 'file', path })
    return { item: { path } }
  }
  async resolveViewFile(context: XpertResolvedViewHostContext, key: string, request: XpertViewFileAccessRequest) {
    const c = this.scope(context, key)
    if (!request.targetId || request.fileKey !== 'current' || !['preview', 'download'].includes(request.purpose))
      throw conflict('VIDEO_DELIVERY_REQUEST_INVALID')
    const path = this.path(request.targetId), document = await this.requirements.read(c, { kind: 'file', path })
    return { reference: { ...c.actor, projectId: c.projectId, catalog: 'projects' as const, scopeId: c.projectId,
      source: 'platform.workspace.files' as const, filePath: path, workspacePath: path },
      fileName: path.split('/').at(-1)!, mimeType: 'text/markdown', size: Buffer.byteLength(document.markdown) }
  }
}
