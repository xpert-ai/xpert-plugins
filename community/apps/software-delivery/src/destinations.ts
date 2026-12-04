import { randomUUID } from 'node:crypto'
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { RolesEnum, SecretTokenBindingType, UserType, type XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import {
  ProjectAccessRuntimeCapability,
  ProjectConfigurationRuntimeCapability,
  RequestContext,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineContext as Context,
  type RuntimeCapabilityRegistry,
} from '@xpert-ai/plugin-sdk'
import { DataSource, In } from 'typeorm'
import { z } from 'zod/v3'
import {
  BindingRequest,
  ProjectDestination,
  RepositoryGrant,
  Requirement,
} from './entities.js'
import {
  CONFIG,
  config,
  digest,
  targetSchema,
  type Target,
  type as deliveryType,
} from './domain.js'
import { Forge } from './forge.js'
import { bindingValues, hasBindingValues, selectedGrant, legacyBindingValues, sameBinding } from './binding-values.js'

const id = z.string().uuid()
const organization = (c: Context) => ({
  tenantId: id.parse(c.actor.tenantId),
  organizationId: id.parse(c.actor.organizationId),
})
export const projectScope = (c: Context) => ({
  ...organization(c),
  projectId: id.parse(c.projectId),
})
const allowed = (g: RepositoryGrant, c: Context) =>
  g.enabled && (g.projectIds === null || g.projectIds.includes(c.projectId))
export const grantInput = targetSchema
  .pick({ repository: true, base: true })
  .extend({
    id: id.optional(),
    revision: z.number().int().nonnegative(),
    connection: z.string().min(1).max(120),
    environment: z.string().min(1).max(100),
    enabled: z.boolean(),
    projectIds: z.array(id).min(1).max(400).nullable(),
  })
  .strict()
export const hintsSchema = z
  .object({
    repository: z.string().max(200).optional(),
    base: z.string().max(200).optional(),
    environment: z.string().max(100).optional(),
  })
  .strict()
export type Hints = z.infer<typeof hintsSchema>
export const publicGrant = (r: RepositoryGrant) => ({
  id: r.id,
  repository: r.repository,
  base: r.base,
  environment: r.environment,
  connection: r.connection,
  revision: r.revision,
})
export function proposal(rows: RepositoryGrant[], hints: Hints, brief = '') {
  // Prefer a single literal environment named by the requester over a model translation.
  const named = [...new Set(rows.map((g) => g.environment))].filter((name) =>
    brief.includes(name),
  )
  if (named.length > 1) return undefined
  const environment = named[0] ?? hints.environment
  const matches = rows.filter(
    (r) =>
      (!hints.repository ||
        r.repository.toLowerCase() === hints.repository.toLowerCase()) &&
      (!hints.base || r.base === hints.base) &&
      (!environment || r.environment === environment),
  )
  return matches.length === 1 ? matches[0] : undefined
}
const changed = () =>
  new ConflictException('delivery_configuration_changed_refresh')
type GrantContext = Context & Pick<XpertResolvedViewHostContext, 'hostType' | 'hostId'>
@Injectable()
export class Destinations {
  constructor(
    @InjectDataSource() readonly db: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    readonly caps: RuntimeCapabilityRegistry,
    @Inject(CONFIG) readonly readConfig: () => Promise<z.output<typeof config>>,
  ) {}

  admin(c: GrantContext) {
    const principal = RequestContext.currentApiPrincipal()
    // USER_XPERT carries synthetic API-key metadata; authorize its normalized audience instead.
    // The View host revalidates the persisted session grant and Project access on every request.
    const interactive = !principal || (
      principal.principalType === 'client_secret' &&
      principal.clientSecretBindingType === SecretTokenBindingType.USER_XPERT &&
      !!principal.clientSecretId &&
      c.hostType === 'agent' &&
      principal.resourceScope?.kind === 'assistant' &&
      principal.resourceScope.xpertId === c.hostId
    )
    return (
      interactive &&
      RequestContext.currentUser()?.type === UserType.USER &&
      RequestContext.currentUserId() === c.actor.userId &&
      RequestContext.currentTenantId() === c.actor.tenantId &&
      RequestContext.getOrganizationId() === c.actor.organizationId &&
      RequestContext.hasRoles([RolesEnum.ADMIN, RolesEnum.SUPER_ADMIN])
    )
  }
  private checkAdmin(c: GrantContext) {
    if (!this.admin(c))
      throw new ForbiddenException('organization_admin_required')
  }
  async manage(c: Context) {
    const access = await this.caps
      .require(ProjectAccessRuntimeCapability)
      .assertManage(c)
    if (
      !access.canManage ||
      access.archived ||
      access.role === 'assistant' ||
      access.applicationKey !== deliveryType.applicationKey ||
      access.projectTypeKey !== deliveryType.projectTypeKey
    )
      throw new ForbiddenException('delivery_project_manager_required')
  }
  async connections(c: Context) {
    return (await this.readConfig()).connections.filter(
      (x) => x.organizationId === c.actor.organizationId,
    )
  }
  private async resolve(c: Context, grant: RepositoryGrant): Promise<Target> {
    const conn = (await this.connections(c)).find(
      (x) => x.key === grant.connection,
    )
    const env = conn?.environments.find((e) => e.name === grant.environment)
    if (!conn || !env)
      throw new ConflictException(
        'delivery_connection_or_environment_unavailable',
      )
    const { name: _name, ...release } = env
    return targetSchema.parse({
      ...release,
      projectId: c.projectId,
      repository: grant.repository,
      base: grant.base,
      api: conn.api,
      credential: conn.credential,
      cloneUrl:
        conn.cloneRoot.replace(/\/$/, '') + '/' + grant.repository + '.git',
    })
  }
  async configuration(c: Context) {
    return (await this.caps.require(ProjectConfigurationRuntimeCapability).getRuntimeConfiguration(c)).effectiveValues
  }
  async legacyTarget(c: Context) {
    return (await this.readConfig()).targets.find(target => target.projectId === c.projectId)
  }
  async target(c: Context) {
    const values = await this.configuration(c)
    if (hasBindingValues(values)) {
      if (![values.deliveryRepository, values.deliveryBranch, values.deliveryEnvironment].some(Boolean)) return undefined
      const legacy = await this.legacyTarget(c)
      if (legacy && sameBinding(values, legacyBindingValues(legacy))) return legacy
      const grant = selectedGrant(await this.options(c), values)
      if (!grant) throw new ConflictException('delivery_repository_grant_revoked')
      return this.resolve(c, grant)
    }
    const binding = await this.db
      .getRepository(ProjectDestination)
      .findOneBy(projectScope(c))
    if (!binding)
      return (await this.readConfig()).targets.find(
        (x) => x.projectId === c.projectId,
      )
    const grant = await this.db
      .getRepository(RepositoryGrant)
      .findOneBy({ ...organization(c), id: binding.grantId })
    if (!grant || !allowed(grant, c))
      throw new ConflictException('delivery_repository_grant_revoked')
    return this.resolve(c, grant)
  }
  async options(c: Context) {
    const connections = await this.connections(c)
    return (
      await this.db.getRepository(RepositoryGrant).findBy(organization(c))
    )
      .filter(
        (g) =>
          allowed(g, c) &&
          connections.some(
            (conn) =>
              conn.key === g.connection &&
              conn.environments.some((e) => e.name === g.environment),
          ),
      )
      .sort(
        (a, b) =>
          a.repository.localeCompare(b.repository) ||
          a.base.localeCompare(b.base) ||
          a.environment.localeCompare(b.environment),
      )
  }
  async adminData(c: GrantContext) {
    this.checkAdmin(c)
    const all = await this.caps
      .require(ProjectAccessRuntimeCapability)
      .listReadable({ actor: c.actor })
    return {
      connections: (await this.connections(c)).map((x) => ({
        key: x.key,
        environments: x.environments.map((e) => e.name),
      })),
      grants: (
        await this.db.getRepository(RepositoryGrant).findBy(organization(c))
      ).map((g) => ({
        ...publicGrant(g),
        enabled: g.enabled,
        projectIds: g.projectIds,
      })),
      projects: all
        .filter(
          (p) =>
            p.applicationKey === deliveryType.applicationKey &&
            p.projectTypeKey === deliveryType.projectTypeKey &&
            !p.archived,
        )
        .map((p) => ({ id: p.projectId, name: p.name })),
    }
  }
  async saveGrant(c: GrantContext, input: z.infer<typeof grantInput>) {
    this.checkAdmin(c)
    const repo = this.db.getRepository(RepositoryGrant)
    const { id: grantId, revision, ...values } = grantInput.parse(input)
    const row = grantId
      ? await repo.findOneByOrFail({ ...organization(c), id: grantId })
      : null
    if ((row?.revision ?? 0) !== revision) throw changed()
    if (values.projectIds && values.enabled) {
      const available = (await this.adminData(c)).projects
      if (!values.projectIds.every((id) => available.some((p) => p.id === id)))
        throw new ForbiddenException('invalid_project_scope')
    }
    if (
      row &&
      (row.connection !== values.connection ||
        row.repository !== values.repository ||
        row.base !== values.base ||
        row.environment !== values.environment)
    )
      throw new ConflictException('create_new_grant_for_different_destination')
    const next = repo.create({
      ...organization(c),
      ...values,
      id: row?.id ?? randomUUID(),
      updatedBy: id.parse(c.actor.userId),
      revision: revision + 1,
    })
    if (next.enabled)
      await (await Forge.open(await this.resolve(c, next))).protectedBranch()
    if (row) {
      const updated = await repo.update(
        { ...organization(c), id: row.id, revision },
        {
          enabled: next.enabled,
          projectIds: next.projectIds,
          revision: next.revision,
          updatedBy: next.updatedBy,
        },
      )
      if (!updated.affected) throw changed()
    } else await repo.insert(next)
    return publicGrant(next)
  }
  async pending(c: Context, key: string) {
    return this.db.getRepository(BindingRequest).findOneBy({
      ...projectScope(c),
      requestKey: key,
      requester: id.parse(c.actor.userId),
    })
  }
  async assertConfirmed(c: Context, pending: BindingRequest) {
    const values = await this.configuration(c)
    if (!hasBindingValues(values)) {
      await this.select(c, id.parse(pending.chosen), pending.bindingRevision, pending.id, true)
      return
    }
    const grant = selectedGrant(await this.options(c), values)
    if (!grant || grant.id !== pending.chosen ||
        pending.proposedDigest !== digest([grant.id, grant.revision, bindingValues(grant)])) throw changed()
  }
  async prepare(
    c: Context,
    key: string,
    coordinator: string,
    brief: string,
    hints: Hints,
  ) {
    const existing = await this.pending(c, key)
    if (existing) return existing
    const selected = proposal(await this.options(c), hints, brief)
    const binding = await this.db
      .getRepository(ProjectDestination)
      .findOneBy(projectScope(c))
    const repo = this.db.getRepository(BindingRequest)
    await repo
      .createQueryBuilder()
      .insert()
      .values({
        ...projectScope(c),
        id: randomUUID(),
        requester: id.parse(c.actor.userId),
        coordinator,
        requestKey: key,
        brief,
        proposed: selected?.id ?? null,
        proposedDigest: selected
          ? digest([publicGrant(selected), await this.resolve(c, selected)])
          : null,
        bindingRevision: binding?.revision ?? 0,
        state: 'pending',
      })
      .orIgnore()
      .execute()
    return repo.findOneByOrFail({
      ...projectScope(c),
      requestKey: key,
      requester: id.parse(c.actor.userId),
    })
  }
  private explicitChoice(rows: RepositoryGrant[], brief: string) {
    // Refresh proposals saved before a destination was authorized, without assuming an unrelated target.
    const repos = [...new Set(rows.map((r) => r.repository))].filter((repo) =>
      brief.includes(repo),
    )
    if (repos.length !== 1) return undefined
    const matching = rows.filter(
      (r) =>
        r.repository === repos[0] &&
        brief.includes(r.base) &&
        brief.includes(r.environment),
    )
    return matching.length === 1 ? matching[0] : undefined
  }
  async projection(c: Context) {
    await this.manage(c)
    const binding = await this.db
      .getRepository(ProjectDestination)
      .findOneBy(projectScope(c))
    const owner = { ...projectScope(c), requester: id.parse(c.actor.userId) }
    const drafts = await this.db
      .getRepository(BindingRequest)
      .findBy({ ...owner, state: In(['pending', 'confirmed']) })
    const confirmed = drafts
      .filter((r) => r.state === 'confirmed')
      .map((r) => r.requestKey)
    const launched = confirmed.length
      ? await this.db
          .getRepository(Requirement)
          .findBy({ ...owner, requestKey: In(confirmed) })
      : []
    const completed = new Set(
      launched.filter((r) => r.instance).map((r) => r.requestKey),
    )
    const requests = drafts.filter((r) => !completed.has(r.requestKey))
    const options = await this.options(c)
    return {
      revision: binding?.revision ?? 0,
      binding: binding?.grantId ?? null,
      options: options.map(publicGrant),
      pending: requests.map((r) => ({
        id: r.id,
        brief: r.brief,
        proposed:
          r.chosen ??
          r.proposed ??
          this.explicitChoice(options, r.brief)?.id ??
          null,
      })),
      legacy:
        !binding &&
        (await this.readConfig()).targets.find(
          (x) => x.projectId === c.projectId,
        )?.repository,
    }
  }
  async select(
    c: Context,
    grantId: string,
    revision: number,
    requestId?: string,
    expectedProposal = false,
    grantRevision?: number,
  ) {
    await this.manage(c)
    return this.db.transaction(async (manager) => {
      // Serialize the first binding as well as later edits when there is no row to lock yet.
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [JSON.stringify(projectScope(c))],
      )
      const pending = requestId
        ? await manager.findOneByOrFail(BindingRequest, {
            ...projectScope(c),
            id: requestId,
            requester: id.parse(c.actor.userId),
          })
        : null
      if (pending?.state === 'rejected')
        throw new ConflictException('binding_request_cancelled')
      const binding = await manager.findOneBy(
        ProjectDestination,
        projectScope(c),
      )
      const grant = await manager.findOne(RepositoryGrant, {
        where: { ...organization(c), id: grantId },
        lock: { mode: 'pessimistic_read' },
      })
      if (!grant || !allowed(grant, c))
        throw new ForbiddenException('repository_grant_unavailable')
      const stamp = digest([publicGrant(grant), await this.resolve(c, grant)])
      if (pending?.state === 'confirmed') {
        if (
          pending.chosen !== grant.id ||
          binding?.grantId !== grant.id ||
          pending.proposedDigest !== stamp
        )
          throw changed()
        return pending
      }
      if (
        (binding?.revision ?? 0) !== revision ||
        (grantRevision !== undefined && grantRevision !== grant.revision) ||
        (expectedProposal &&
          (pending?.proposed !== grant.id || pending.proposedDigest !== stamp))
      )
        throw changed()
      if (binding?.grantId !== grant.id)
        await manager.save(ProjectDestination, {
          ...projectScope(c),
          id: binding?.id ?? randomUUID(),
          grantId,
          revision: revision + 1,
          updatedBy: id.parse(c.actor.userId),
        })
      if (pending) {
        pending.state = 'confirmed'
        pending.chosen = grant.id
        pending.proposedDigest = stamp
        await manager.save(pending)
      }
      return pending
    })
  }
  async cancel(c: Context, requestId: string) {
    await this.manage(c)
    const update = await this.db.getRepository(BindingRequest).update(
      {
        ...projectScope(c),
        id: requestId,
        requester: id.parse(c.actor.userId),
        state: 'pending',
      },
      { state: 'rejected' },
    )
    if (!update.affected) throw changed()
  }
}
