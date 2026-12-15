import { localizedText, text, type MessageKey } from './i18n.js'
import { nodeTitle } from './presentation.js'
import { Injectable, ForbiddenException } from '@nestjs/common'
import { readFile } from 'node:fs/promises'
import { z } from 'zod/v3'
import { AcceptanceReturns } from './acceptance-return.js'
import {
  ViewExtensionProvider,
  ProjectPipelinesRuntimeCapability,
  type IXpertViewExtensionProvider,
} from '@xpert-ai/plugin-sdk'
import {
  type XpertResolvedViewHostContext as View,
  type XpertExtensionViewManifest,
  type XpertViewActionRequest,
} from '@xpert-ai/contracts'
import { Store, scope, uuid } from './store.js'
import { pkg } from './domain.js'
const provider = 'software_delivery.views'
@Injectable()
@ViewExtensionProvider(provider)
export class Results implements IXpertViewExtensionProvider {
  readonly provider = provider
  constructor(readonly store: Store, readonly returns: AcceptanceReturns) {}
  supports(c: View) {
    return c.hostType === 'agent'
  }
  getViewManifests(c: View, slot: string): XpertExtensionViewManifest[] {
    if (c.hostType !== 'agent' || slot !== 'agent.workbench') return []
    return [
      {
        key: 'results',
        slot,
        hostType: 'agent',
        title: localizedText('results.title'),
        order: 1,
        refreshable: true,
        activation: { requiredFeatures: ['software_delivery.coordinator'] },
        workbench: { openMode: 'on-demand', menu: { enabled: true, order: 1 } },
        source: { provider, plugin: pkg.name },
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: { isolation: 'iframe', entry: 'results' },
          dataSource: { mode: 'platform' },
        },
        dataSource: { mode: 'platform', cache: { enabled: false } },
        actions: [{
          key: 'return-empty-pr', placement: 'row', actionType: 'invoke',
          label: localizedText('results.return'),
          inputSchema: { type: 'object', properties: { reason: { type: 'string', title: localizedText('results.reason'), minLength: 10, maxLength: 3000 } }, required: ['reason'] },
          confirm: { message: localizedText('results.confirmReturn') },
        }],
      },
    ]
  }
  async getViewData(c: View, key: string) {
    if (key !== 'results' || c.hostType !== 'agent' || !c.userId)
      throw new ForbiddenException()
    const t = (key: MessageKey, values?: Record<string, string | number>) => text(key, c.locale, values)
    const ctx = {
      actor: {
        userId: c.userId,
        tenantId: uuid.parse(c.tenantId),
        organizationId: uuid.parse(c.organizationId),
      },
      projectId: uuid.parse(c.runtimeScope?.projectId),
    }
    await this.store.readable(ctx)
    const items = []
    for (const r of await this.store.cases.findBy({
      ...scope(ctx),
      coordinator: c.hostId,
    })) {
      if (!r.instance) {
        items.push({
          caseKey: r.id,
          title: r.brief,
          stage: t('results.initiated'),
          candidate: '',
          summary: t('results.scheduled'),
        })
        continue
      }
      const graph = await this.store.caps
        .require(ProjectPipelinesRuntimeCapability)
        .graph(ctx, r.instance)
      const rows = await this.store.work.findBy({
        ...scope(ctx),
        caseId: r.id,
        roundId: graph.roundId,
      })
      // The subject CAS can precede the host round change during recovery.
      const history = (await this.store.feedback(ctx, r)).slice(
        0,
        graph.round.sequence - 1,
      )
      for (const [index, opinion] of history.entries()) {
        items.push({
          caseKey: r.id,
          title: r.brief,
          stage: t(opinion.origin === 'acceptance' ? 'results.acceptanceReturn' : 'results.reviewReturn', { round: index + 1 }),
          candidate: '#' + opinion.number + ' · ' + opinion.head,
          summary: opinion.summary,
        })
      }
      for (const node of graph.nodes) {
        const { state, title: originalTitle, kind } = node.projection
        const title = nodeTitle(node.projection.nodeKey, originalTitle, c.locale)
        if (
          state.applicability !== 'selected' ||
          (state.lifecycle === 'pending' && state.readiness !== 'blocked')
        )
          continue
        const works = rows.filter((row) => row.nodeId === node.id)
        const result = works.find((row) => row.result)?.result
        const attention = graph.attentions.find(
          (a) => a.nodeInstanceId === node.id && a.state === 'open',
        )
        const detail =
          attention?.kind === 'human'
            ? t('results.awaitingDecision')
            : state.lifecycle === 'failed'
            ? t('results.failed')
            : state.lifecycle === 'cancelled'
            ? t('results.cancelled')
            : attention
            ? t('results.blocked', { reason: attention.reasonCode })
            : state.lifecycle === 'completed'
            ? kind === 'terminal'
              ? title
              : t('results.completed')
            : state.runtime === 'waiting'
            ? t('results.awaitingReceipt')
            : t('results.running')
        items.push({
          caseKey: r.id,
          ...(node.projection.nodeKey === 'review' && result?.kind === 'review' && result.verdict === 'pass'
            ? { id: works.find((row) => row.result)?.id, actions: ['return-empty-pr'] } : {}),
          title: r.brief,
          stage:
            node.projection.nodeKey === 'review' && result?.kind === 'review'
              ? t(result.verdict === 'pass' ? 'results.reviewPass' : 'results.reviewRevise', { title, round: graph.round.sequence })
              : title,
          candidate:
            result && 'number' in result
              ? '#' +
                result.number +
                ' · ' +
                ('commit' in result ? result.commit : result.head)
              : '',
          summary: result?.summary ?? detail,
        })
      }
    }
    return {
      items: items.map(item => ({ ...item, pluginVersion: pkg.version })),
      total: items.length,
      meta: { runningPluginVersion: pkg.version },
    }
  }
  async getRemoteComponentEntry(c: View, key: string, component: { entry: string }) {
    if (key !== 'results' || component.entry !== 'results' || c.hostType !== 'agent' || !c.userId)
      throw new ForbiddenException()
    await this.store.readable({
      actor: { userId: c.userId, tenantId: uuid.parse(c.tenantId), organizationId: uuid.parse(c.organizationId) },
      projectId: uuid.parse(c.runtimeScope?.projectId),
    })
    const [script, style] = await Promise.all(['js', 'css'].map(ext =>
      readFile(new URL('./remote/results.' + ext, import.meta.url), 'utf8')))
    return {
      html: '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
        style + '</style></head><body><div id="root"></div><script>' + script!.replace(/<\/script/gi, '<\\/script') +
        '</script></body></html>',
      contentType: 'text/html; charset=utf-8' as const,
    }
  }
  async executeViewAction(c: View, key: string, action: string, request: XpertViewActionRequest) {
    if (c.hostType !== 'agent' || key !== 'results' || action !== 'return-empty-pr' || !c.userId)
      throw new ForbiddenException()
    const input = z.object({ reason: z.string().trim().min(10).max(3000) }).strict().parse(request.input)
    const ctx = {
      actor: { userId: c.userId, tenantId: uuid.parse(c.tenantId), organizationId: uuid.parse(c.organizationId) },
      projectId: uuid.parse(c.runtimeScope?.projectId),
    }
    return { success: true, refresh: true, data: await this.returns.request(ctx, c.hostId, uuid.parse(request.targetId), input.reason) }
  }
}
