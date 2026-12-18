import { Injectable } from '@nestjs/common'
import { readFile } from 'node:fs/promises'
import type {
  XpertExtensionViewManifest,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewQuery,
  XpertRemoteComponentViewSchema,
  XpertRemoteComponentEntry
} from '@xpert-ai/contracts'
import { ViewExtensionProvider, type IXpertViewExtensionProvider } from '@xpert-ai/plugin-sdk'
import { ACTION_KEYS, FEATURE, PLUGIN_NAME, PROVIDER_KEY, REMOTE_ENTRY, VIEW_KEY } from './constants.js'
import { OpenTvService, type OpenTvScopeValue } from './opentv.service.js'

@Injectable()
@ViewExtensionProvider(PROVIDER_KEY)
export class OpenTvViewProvider implements IXpertViewExtensionProvider {
  constructor(private readonly service: OpenTvService) {}

  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (!this.supports(context) || !['agent.workbench.main', 'agent.workbench.fixed'].includes(slot)) return []
    return [{
      key: VIEW_KEY,
      title: { en_US: 'OpenTV Studio', zh_Hans: 'OpenTV Studio' },
      description: { en_US: 'OpenTV graph canvas and project workbench.', zh_Hans: 'OpenTV 图画布与项目工作台。' },
      icon: { type: 'font', value: 'ri-movie-2-line' },
      hostType: 'agent',
      slot,
      order: 35,
      refreshable: true,
      activation: { requiredFeatures: [FEATURE] },
      ...(slot === 'agent.workbench.fixed' ? { workbench: { fixed: true, menu: {
        enabled: true, label: { en_US: 'OpenTV', zh_Hans: 'OpenTV' }, order: 35
      } } } : {}),
      source: { provider: PROVIDER_KEY, plugin: PLUGIN_NAME },
      view: {
        type: 'remote_component',
        runtime: 'esm',
        protocolVersion: 1,
        component: { isolation: 'iframe', entry: REMOTE_ENTRY },
        dataSource: { mode: 'platform' }
      },
      dataSource: { mode: 'platform', querySchema: { supportsParameters: true }, cache: { enabled: false } },
      actions: ACTION_KEYS.map((key) => ({
        key,
        label: { en_US: key === 'refresh' ? 'Refresh' : 'New project', zh_Hans: key === 'refresh' ? '刷新' : '新建项目' },
        actionType: 'invoke',
        placement: 'toolbar'
      }))
    }]
  }

  async getViewData(context: XpertResolvedViewHostContext, viewKey: string, _query: XpertViewQuery): Promise<XpertViewDataResult> {
    this.assertView(viewKey)
    return { item: await this.service.getWorkbench(this.scope(context)) }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    this.assertView(viewKey)
    const scope = this.scope(context)
    if (actionKey === 'refresh') return { success: true, data: await this.service.getWorkbench(scope) }
    if (actionKey === 'create_project') {
      const input = request.input as { name?: string; description?: string }
      const project = await this.service.createProject(scope, {
        name: input?.name || 'Untitled OpenTV Project',
        description: input?.description || null
      })
      return { success: true, data: project }
    }
    return { success: false, data: { code: 'not_found' } }
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    this.assertView(viewKey)
    if (component.entry !== REMOTE_ENTRY || component.isolation !== 'iframe') {
      return { html: '', contentType: 'text/html; charset=utf-8' }
    }
    return {
      html: await readFile(new URL('../remote/opentv.html', import.meta.url), 'utf8'),
      contentType: 'text/html; charset=utf-8'
    }
  }

  private assertView(viewKey: string) {
    if (viewKey !== VIEW_KEY) throw new Error('OpenTV view not found')
  }

  private scope(context: XpertResolvedViewHostContext): OpenTvScopeValue {
    const value = context as unknown as Record<string, unknown>
    return {
      tenantId: String(value.tenantId || 'unknown'),
      organizationId: String(value.organizationId || 'default'),
      workspaceId: String(value.workspaceId || 'default'),
      xpertId: String(value.xpertId || 'default')
    }
  }
}
