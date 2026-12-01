import { readDashboardArtifact } from './dashboard-artifact'
import { validateControls } from './dashboard-queries'
import { DashboardService } from './dashboard.service'
import type { ArtifactDraftRecord } from '@xpert-ai/plugin-sdk'
import * as hostSdk from '@xpert-ai/plugin-sdk'
import { ForbiddenException, Inject, Injectable } from '@nestjs/common'
import { ArtifactTypeProvider, ProjectAccessRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry, type ArtifactTypeDefinition, type ArtifactTypeSource, type ArtifactTypeActor, type ContentOperation, type IArtifactTypeProvider } from '@xpert-ai/plugin-sdk'
import { decodeDashboardPackage, MAX_DASHBOARD_PACKAGE_BYTES } from './document-package'
import { DASHBOARD_SHARE_KEY } from './dashboard-sharing'
import { DASHBOARD_CONTENT_TYPE } from './content-type'
import { dashboardIcon } from './dashboard-icon'
import { DASHBOARD_DOWNLOAD_POLICY } from './dashboard-download-policy'

// The host supplies the SDK. Older hosts reject unknown presentation fields at registration.
const sdk: typeof hostSdk & {
  authenticatedArtifactPresentation?(policy: typeof DASHBOARD_DOWNLOAD_POLICY): Extract<ArtifactTypeDefinition['presentation'], { mode: 'authenticated' }>
} = hostSdk

/** Drafts require Project edit access; explicit authenticated shares may expand formal-version readership. */
@Injectable()
@ArtifactTypeProvider('live-dashboard')
export class DashboardArtifactType implements IArtifactTypeProvider {
  constructor(@Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtime: RuntimeCapabilityRegistry, private readonly dashboards: DashboardService) {}
  readonly definition: ArtifactTypeDefinition = {
    icon: dashboardIcon,
    contentTypeId: DASHBOARD_CONTENT_TYPE,
    versioning: { mode: 'draft-only' },
    title: { en_US: 'Live dashboard', zh_Hans: '实时看板' },
    kinds: ['file'], content: { mimeTypes: ['application/json'], maxBytes: MAX_DASHBOARD_PACKAGE_BYTES },
    collection: { allowCopy: false },
    useGrants: { audience: 'group', permission: 'read', queryOperations: ['query', 'query-binding'] },
    tokenSharing: { queryOperations: ['query', 'query-binding'] },
    sharing: { projectAccess: 'link-audience', accessModes: ['organization_all', 'custom_principals'], versionModes: ['latest', 'version'],
      allowDownload: false, mutableLinks: true, descriptor: true, shareKey: DASHBOARD_SHARE_KEY },
    presentation: sdk.authenticatedArtifactPresentation?.(DASHBOARD_DOWNLOAD_POLICY) ?? { mode: 'authenticated' }
  }
  readonly analytics: NonNullable<IArtifactTypeProvider['analytics']> = {
    resolveBindings: context => readDashboardArtifact(context).manifest.bindings.map(binding => ({ binding })),
    normalizeControls: (context, datasetKey, input) => {
      const manifest = readDashboardArtifact(context).manifest
      const binding = manifest.bindings.find(item => item.id === datasetKey)
      if (!binding) throw new ForbiddenException('DASHBOARD_ANALYSIS_DATASET_UNAVAILABLE')
      const values = validateControls(manifest, input)
      return Object.fromEntries(Object.entries(values).filter(([key]) => binding.parameters.some(parameter => parameter.controlId === key)))
    }
  }
  async authorize(source: ArtifactTypeSource, actor: ArtifactTypeActor, _operation: ContentOperation) {
    if (!actor.userId || !actor.tenantId || source.tenantId !== actor.tenantId ||
      source.pluginName !== '@xpert-ai/plugin-live-dashboard' || source.resourceType !== 'live-dashboard')
      throw new ForbiddenException('DASHBOARD_ACCESS_DENIED')
  }
  validateContent(content: Buffer, mimeType: string) {
    if (mimeType !== 'application/json' || content.length > MAX_DASHBOARD_PACKAGE_BYTES)
      throw new ForbiddenException('DASHBOARD_VERSION_UNAVAILABLE')
    decodeDashboardPackage(content)
  }
  async authorizeDraft(source: ArtifactTypeSource, actor: ArtifactTypeActor, operation: ContentOperation) {
    await this.authorize(source, actor, operation)
    if (source.userId || !source.projectId) return
    const access = (await this.runtime.require(ProjectAccessRuntimeCapability).listReadable({
      actor: { tenantId: actor.tenantId!, userId: actor.userId!, organizationId: source.organizationId }, projectIds: [source.projectId]
    }))[0]
    if (!access || access.role === 'member') throw new ForbiddenException('DASHBOARD_DRAFT_ACCESS_DENIED')
  }
  async assertDraftPublication(source: ArtifactTypeSource, actor: ArtifactTypeActor, draft: ArtifactDraftRecord) {
    await this.authorizeDraft(source, actor, 'manage')
    if (!actor.tenantId || !actor.userId || !source.organizationId) throw new ForbiddenException('DASHBOARD_ACCESS_DENIED')
    const currentActor = { tenantId: actor.tenantId, userId: actor.userId, organizationId: source.organizationId }
    await this.dashboards.validatePublication({ ...currentActor, hostType: source.projectId ? 'project' : 'agent',
      hostId: source.projectId ?? source.xpertId!, slots: [] }, draft.artifactId, draft.revision, draft.baseVersionId)
  }
  validateLegacyContent(source: ArtifactTypeSource, content: Buffer, mimeType: string) {
    this.validateContent(content, mimeType)
    const { manifest } = decodeDashboardPackage(content)
    const prefix = source.projectId ? `project/${source.projectId}/` : source.xpertId ? `agent/${source.xpertId}/` : null
    if (!prefix || source.resourceId !== `${prefix}${manifest.id}`) throw new ForbiddenException('DASHBOARD_IDENTITY_MISMATCH')
  }
}
