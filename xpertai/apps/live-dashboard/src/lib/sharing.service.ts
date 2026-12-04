import { BadRequestException, Inject, Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { ArtifactsRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DashboardService } from './dashboard.service'
import { DASHBOARD_SHARE_KEY, dashboardSharingIssues } from './dashboard-sharing'
import { executeGroupGrant, groupGrantAction } from './group-sharing'

export const shareRecipientsInput = z.object({ artifactId: z.string().uuid(), search: z.string().trim().max(100).optional(),
  userIds: z.array(z.string().uuid()).min(1).max(50).optional(), offset: z.number().int().min(0).max(100000).optional(), limit: z.number().int().min(1).max(50).optional() }).strict()
export const shareInput = z.object({ artifactId: z.string().uuid(), versionMode: z.enum(['latest', 'version']), versionId: z.string().uuid().optional(),
  accessMode: z.enum(['organization_all', 'custom_principals']).default('organization_all'),
  userIds: z.array(z.string().uuid()).max(50).default([]), expiresAt: z.string().datetime().nullable().optional() }).strict()
  .refine(value => value.versionMode !== 'version' || !!value.versionId, 'A fixed share requires a published version')
  .refine(value => value.accessMode !== 'custom_principals' || value.userIds.length > 0, 'Select at least one recipient')
  .refine(value => value.accessMode !== 'organization_all' || value.userIds.length === 0, 'Organization sharing does not take recipients')
  .refine(value => !value.expiresAt || Date.parse(value.expiresAt) > Date.now(), 'Sharing expiry must be in the future')

@Injectable()
export class DashboardSharingService {
  constructor(private readonly dashboards: DashboardService, @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtime: RuntimeCapabilityRegistry) {}
  group(context: XpertResolvedViewHostContext, action: z.infer<typeof groupGrantAction>, input: unknown) {
    return executeGroupGrant(this.runtime, this.dashboards, context, action, input)
  }
  async recipients(context: XpertResolvedViewHostContext, input: z.infer<typeof shareRecipientsInput>) {
    await this.dashboards.authorizeProject(context, 'manage')
    await this.dashboards.history(context, input.artifactId)
    return this.runtime.require(ArtifactsRuntimeCapability).listArtifactShareRecipients(input)
  }
  async inspect(context: XpertResolvedViewHostContext, artifactId: string, versionId?: string) {
    await this.dashboards.authorizeProject(context, 'manage')
    const versions = await this.dashboards.history(context, artifactId)
    const selected = versionId ? versions.find(version => version.versionId === versionId) : versions.find(version => version.current)
    const link = await this.runtime.require(ArtifactsRuntimeCapability).getArtifactShare({ artifactId, shareKey: DASHBOARD_SHARE_KEY })
    const issues: Array<{ code: string; bindingId?: string }> = []
    if (!selected?.versionId) issues.push({ code: 'DASHBOARD_PUBLISH_BEFORE_SHARING' })
    else {
      const saved = await this.dashboards.open(context, artifactId, selected.versionId)
      const sources = await this.dashboards.sources(context)
      issues.push(...dashboardSharingIssues(saved.manifest, sources))
    }
    return { published: selected ?? null, issues, link: link ? { status: link.status, versionMode: link.versionMode,
      versionId: link.artifactVersionId, url: link.presentationUrl, expiresAt: link.expiresAt,
      accessMode: link.accessMode, userIds: (link.customPrincipals ?? []).filter(id => id.startsWith('user:')).map(id => id.slice(5)) } : null }
  }
  async share(context: XpertResolvedViewHostContext, input: z.infer<typeof shareInput>) {
    await this.dashboards.authorizeProject(context, 'manage')
    const state = await this.inspect(context, input.artifactId, input.versionMode === 'version' ? input.versionId : undefined)
    if (state.issues.length || !state.published?.versionId) throw new BadRequestException({ code: 'DASHBOARD_SHARE_BLOCKED', issues: state.issues })
    const userIds = [...new Set(input.userIds ?? [])]
    if (input.accessMode === 'custom_principals') {
      const recipients = await this.recipients(context, { artifactId: input.artifactId, userIds, limit: 50 })
      if (!userIds.length || recipients.items.length !== userIds.length || recipients.items.some(item => !userIds.includes(item.userId)))
        throw new BadRequestException('DASHBOARD_SHARE_RECIPIENT_UNAVAILABLE')
    }
    const result = await this.runtime.require(ArtifactsRuntimeCapability).ensureArtifactShare({ artifactId: input.artifactId, shareKey: DASHBOARD_SHARE_KEY,
      versionMode: input.versionMode, ...(input.versionMode === 'version' ? { artifactVersionId: state.published.versionId } : {}),
      access: { mode: input.accessMode ?? 'organization_all', ...(input.accessMode === 'custom_principals' ? { customPrincipals: userIds.map(id => `user:${id}`) } : {}),
        expiresAt: input.expiresAt ?? null }, presentation: { allowDownload: false, disposition: 'inline', safeHtmlProfile: 'strict' } })
    if (!result.link.presentationUrl) throw new BadRequestException('DASHBOARD_PRESENTATION_HOST_REQUIRED')
    return this.inspect(context, input.artifactId, input.versionMode === 'version' ? input.versionId : undefined)
  }
  async revoke(context: XpertResolvedViewHostContext, artifactId: string) {
    await this.dashboards.authorizeProject(context, 'manage')
    await this.dashboards.history(context, artifactId)
    await this.runtime.require(ArtifactsRuntimeCapability).revokeArtifactShare({ artifactId, shareKey: DASHBOARD_SHARE_KEY })
    return this.inspect(context, artifactId)
  }
}
