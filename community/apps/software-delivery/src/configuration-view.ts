import { localizedText } from './i18n.js'
import { ForbiddenException, Injectable } from '@nestjs/common'
import { readFile } from 'node:fs/promises'
import {
  type XpertExtensionViewManifest,
  type XpertResolvedViewHostContext as View,
  type XpertViewActionRequest,
} from '@xpert-ai/contracts'
import {
  ViewExtensionProvider,
  type IXpertViewExtensionProvider,
} from '@xpert-ai/plugin-sdk'
import { Destinations, grantInput } from './destinations.js'
import { uuid } from './store.js'
import { pkg } from './domain.js'

const provider = 'software_delivery.configuration'
const repositoryIcon = {
  type: 'svg' as const,
  value: '<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M13 21V23.5L10 21.5L7 23.5V21H6.5C4.567 21 3 19.433 3 17.5V5C3 3.34315 4.34315 2 6 2H20C20.5523 2 21 2.44772 21 3V20C21 20.5523 20.5523 21 20 21H13ZM13 19H19V16H6.5C5.67157 16 5 16.6716 5 17.5C5 18.3284 5.67157 19 6.5 19H7V17H13V19ZM19 14V4H6V14.0354C6.1633 14.0121 6.33024 14 6.5 14H19ZM7 5H9V7H7V5ZM7 8H9V10H7V8ZM7 11H9V13H7V11Z"/></svg>',
}
function context(c: View) {
  if (!c.organizationId || !c.userId) throw new ForbiddenException()
  return {
    hostType: c.hostType,
    hostId: c.hostId,
    projectId: uuid.parse(
      c.hostType === 'project' ? c.hostId : c.runtimeScope?.projectId,
    ),
    actor: {
      tenantId: uuid.parse(c.tenantId),
      organizationId: uuid.parse(c.organizationId),
      userId: uuid.parse(c.userId),
    },
  }
}
@Injectable()
@ViewExtensionProvider(provider)
export class ConfigurationViews implements IXpertViewExtensionProvider {
  readonly provider = provider
  constructor(readonly destinations: Destinations) {}
  supports(c: View) {
    return c.hostType === 'project' || c.hostType === 'agent'
  }
  getViewManifests(c: View, slot: string): XpertExtensionViewManifest[] {
    if (
      !this.supports(c) ||
      slot !==
        (c.hostType === 'project'
          ? 'project.configuration'
          : 'agent.workbench') ||
      (c.hostType === 'agent' && !c.runtimeScope?.projectId)
    )
      return []
    const keys = this.destinations.admin(context(c)) ? ['grants'] : []
    return keys.map((key, index) => ({
      key,
      slot,
      hostType: c.hostType,
      order: 2 + index,
      refreshable: true,
      title: localizedText('configuration.grants'),
      icon: repositoryIcon,
      source: { provider, plugin: pkg.name },
      activation: { requiredFeatures: ['software_delivery.coordinator'] },
      ...(c.hostType === 'agent'
        ? {
            workbench: {
              openMode: 'on-demand' as const,
              menu: { enabled: true, order: 2 + index, icon: repositoryIcon },
            },
          }
        : {}),
      view: {
        type: 'remote_component',
        runtime: 'react',
        protocolVersion: 1,
        component: { isolation: 'iframe', entry: key },
        dataSource: { mode: 'platform' },
      },
      dataSource: { mode: 'platform', cache: { enabled: false } },
      actions: [{ key: 'save', label: localizedText('common.save'), actionType: 'invoke' }],
    }))
  }
  async getViewData(c: View, key: string) {
    const ctx = context(c)
    if (key === 'grants')
      return {
        item: { kind: 'grants', ...(await this.destinations.adminData(ctx)) },
      }
    throw new ForbiddenException()
  }
  async executeViewAction(
    c: View,
    key: string,
    action: string,
    request: XpertViewActionRequest,
  ) {
    const ctx = context(c)
    if (action !== 'save') throw new ForbiddenException()
    if (key === 'grants')
      return {
        success: true,
        data: await this.destinations.saveGrant(
          ctx,
          grantInput.parse(request.input),
        ),
        refresh: true,
      }
    throw new ForbiddenException()
  }
  async getRemoteComponentEntry(
    c: View,
    key: string,
    component: { entry: string },
  ) {
    if (key !== 'grants' || component.entry !== key)
      throw new ForbiddenException()
    if (key === 'grants' && !this.destinations.admin(context(c)))
      throw new ForbiddenException()
    const [script, style] = await Promise.all(
      ['js', 'css'].map((ext) =>
        readFile(new URL('./remote/settings.' + ext, import.meta.url), 'utf8'),
      ),
    )
    return {
      html:
        '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
        style +
        '</style></head><body><div id="root"></div><script>' +
        script!.replace(/<\/script/gi, '<\\/script') +
        '</script></body></html>',
      contentType: 'text/html; charset=utf-8' as const,
    }
  }
}
