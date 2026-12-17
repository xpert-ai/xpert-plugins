import { contentBackup } from './content-backup.js'
import { ConflictException, Inject, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { Space, SpaceItem, SpaceResourcePlacement } from './entities.js'
import { SpaceAccess } from './access.js'
import { SpacesService } from './spaces.js'
import { scoped } from './domain.js'
import { z } from 'zod/v3'
import { ContentResourcesRuntimeCapability, ContentEditorsRuntimeCapability, supportsContentModel, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { denied, type SpaceActor } from './domain.js'

export const catalogQuery = z.object({ parentId: z.string().uuid().optional(), typeId: z.string().min(1).max(200).optional(), search: z.string().max(200).optional(), deleted: z.boolean().optional(), offset: z.number().int().min(0).default(0), cursor: z.string().max(1000).optional() }).strict()
export const catalogCreate = z.object({ parentId: z.string().uuid().nullable().optional(), providerKey: z.string().min(1).max(200), implementationKey: z.string().min(1).max(200), templateId: z.string().min(1).max(200).optional(), requestId: z.string().uuid(), title: z.string().trim().min(1).max(200) }).strict()

export const catalogLifecycle = z.object({ contentId: z.string().uuid(), expectedRevision: z.string().min(1), action: z.enum(['trash', 'restore']) }).strict()

export const catalogMove = z.object({ contentId: z.string().uuid(), parentId: z.string().uuid().nullable(), expectedVersion: z.number().int().nonnegative() }).strict()

export const catalogRename = z.object({ contentId: z.string().uuid(), expectedRevision: z.string().min(1), title: z.string().trim().min(1).max(200) }).strict()
export const catalogDuplicate = catalogRename.extend({ requestId: z.string().uuid(), parentId: z.string().uuid().nullable().optional() })

/** Spaces owns discovery UI only. Resource creation, state and permissions belong to providers. */
@Injectable()
export class SpaceCatalog {
  constructor(@Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly runtime: RuntimeCapabilityRegistry,
    @InjectRepository(SpaceResourcePlacement) private readonly placements: Repository<SpaceResourcePlacement>,
    private readonly spaces: SpacesService, private readonly access: SpaceAccess) {}
  private scope(actor: SpaceActor) {
    if (!actor.projectId) throw denied()
    return { actor, projectId: actor.projectId, assistantId: actor.assistantId }
  }
  private get api() { return this.runtime.require(ContentResourcesRuntimeCapability).catalog }
  backup(actor: SpaceActor, contentId: string) { return contentBackup(this.runtime, this.scope(actor), contentId) }
  preferences(actor: SpaceActor, contentId: string) { return this.runtime.require(ContentEditorsRuntimeCapability).preferences({ ...this.scope(actor), contentId }) }
  setPreference(actor: SpaceActor, input: { contentId: string; scope: 'resource' | 'project' | 'organization'; editorKey: string | null; expectedRevision: number }) {
    return this.runtime.require(ContentEditorsRuntimeCapability).setPreference({ ...this.scope(actor), ...input })
  }
  async types(actor: SpaceActor) {
    const scope = this.scope(actor)
    const [types, editors] = await Promise.all([this.api.types(scope), this.runtime.require(ContentEditorsRuntimeCapability).list(scope)])
    // A file type can be browsable without supporting catalog.create. Keep creation
    // eligibility separate from navigation, using registered models rather than labels.
    return types.filter(type => type.creatable !== false || editors.some(editor => editor.kind === 'resource'
      ? editor.supports.some(model => model.typeId === type.typeId && model.modelId === type.modelId)
      : editor.kind === 'file'
      && editor.resourceType?.typeId === type.typeId && editor.resourceType.modelId === type.modelId))
  }
  async attach(actor: SpaceActor, contentId: string, parentId: string | null) {
    const space = await this.spaces.workspace(actor)
    await this.api.get({ ...this.scope(actor), contentId })
    await this.parent(actor, space.id, parentId, true)
    await this.place(actor, space.id, contentId, parentId)
  }
  async list(actor: SpaceActor, input: z.infer<typeof catalogQuery>) {
    const scope = this.scope(actor)
    const space = await this.spaces.workspace(actor)
    if (input.parentId) await this.parent(actor, space.id, input.parentId)
    const placements = await this.placements.findBy({ ...scoped(actor), spaceId: space.id })
    const page = await this.api.list({ ...scope, ...input, discovery: 'indexed', limit: 50, excludedProviderKeys: ['spaces'],
      ...(input.parentId ? { contentIds: placements.filter(p => p.parentId === input.parentId).map(p => p.contentId) } : {}) })
    const [editors, types] = await Promise.all([this.runtime.require(ContentEditorsRuntimeCapability).list(scope), this.api.types(scope)])
    // Choices are derived from the same compatibility predicate as the platform resolver.
    // Opening still reauthorizes and resolves; this list is not an access grant.
    return { ...page, items: page.items.map(item => ({ ...item,
      icon: item.presentation?.type?.icon ?? types.find(type => type.typeId === item.typeId && type.modelId === item.modelId)?.icon,
      parentId: placements.find(p => p.contentId === item.contentId)?.parentId ?? null,
      placementVersion: placements.find(p => p.contentId === item.contentId)?.version ?? 0,
      compatibleEditors: editors.filter(editor => editor.kind === 'resource' && supportsContentModel(editor, item, 'view'))
        .map(editor => ({ key: editor.key, title: editor.title })).sort((a, b) => a.key.localeCompare(b.key))
    })) }
  }
  lifecycle(actor: SpaceActor, input: z.infer<typeof catalogLifecycle>) {
    return this.api.mutate({ ...this.scope(actor), contentId: input.contentId, expectedRevision: input.expectedRevision, change: { action: input.action } })
  }
  rename(actor: SpaceActor, input: z.infer<typeof catalogRename>) {
    return this.api.mutate({ ...this.scope(actor), contentId: input.contentId, expectedRevision: input.expectedRevision, change: { action: 'rename', title: input.title } })
  }
  async duplicate(actor: SpaceActor, input: z.infer<typeof catalogDuplicate>) {
    const space = await this.spaces.workspace(actor)
    await this.parent(actor, space.id, input.parentId ?? null, true)
    const item = await this.api.mutate({ ...this.scope(actor), contentId: input.contentId, expectedRevision: input.expectedRevision,
      change: { action: 'duplicate', requestId: input.requestId, title: input.title } })
    await this.place(actor, space.id, item.contentId, input.parentId ?? null)
    return item
  }
  private readonly creating = new Map<string, ReturnType<SpaceCatalog['createOnce']>>()

  async create(actor: SpaceActor, input: z.infer<typeof catalogCreate>) {
    // A burst of identical submissions should not allocate a connection per waiter.
    // Persistent deduplication and conflict checks still belong to the catalog/provider.
    const key = JSON.stringify([actor.tenantId, actor.organizationId, actor.userId, actor.projectId, actor.assistantId,
      input.requestId, input.providerKey, input.implementationKey, input.title, input.templateId, input.parentId])
    const pending = this.creating.get(key)
    if (pending) {
      const receipt = await pending
      const current = await this.api.get({ ...this.scope(actor), contentId: receipt.contentId })
      return 'placementPending' in receipt ? { ...current, placementPending: true } : current
    }
    const request = this.createOnce(actor, input)
    this.creating.set(key, request)
    try { return await request } finally { this.creating.delete(key) }
  }

  private async createOnce(actor: SpaceActor, input: z.infer<typeof catalogCreate>) {
    const space = await this.spaces.workspace(actor)
    await this.parent(actor, space.id, input.parentId ?? null, true)
    const item = await this.api.create({ ...this.scope(actor), ...input })
    try {
      await this.place(actor, space.id, item.contentId, input.parentId ?? null)
    } catch {
      // Creation already committed. Revalidate read access before returning the receipt.
      const current = await this.api.get({ ...this.scope(actor), contentId: item.contentId })
      return { ...current, placementPending: true }
    }
    return item
  }
  private async place(actor: SpaceActor, spaceId: string, contentId: string, parentId: string | null) {
    // Recheck permissions after creation, before taking a connection for the row lock.
    // Inside this transaction all folder checks must use that same connection.
    await this.parent(actor, spaceId, parentId, true)
    await this.placements.manager.transaction(async manager => {
      await manager.getRepository(Space).findOneOrFail({ where: { ...scoped(actor), id: spaceId,
        projectId: actor.projectId, deleted: false }, lock: { mode: 'pessimistic_write' } })
      const seen = new Set<string>()
      let cursor = parentId
      while (cursor) {
        if (seen.has(cursor)) throw new ConflictException('spaces.version_conflict')
        seen.add(cursor)
        const folder = await manager.getRepository(SpaceItem).findOneByOrFail({ ...scoped(actor),
          id: cursor, spaceId, kind: 'folder', deleted: false })
        if (folder.syncStatus === 'pending') throw new ConflictException('spaces.version_conflict')
        cursor = folder.parentId
      }
      // An idempotent retry must not reset an item that someone has already moved.
      await manager.getRepository(SpaceResourcePlacement).createQueryBuilder().insert().values({ ...scoped(actor), spaceId,
        contentId, parentId }).orIgnore().execute()
    })
  }
  private async parent(actor: SpaceActor, spaceId: string, parentId: string | null, write = false) {
    const parent = await this.access.resource(actor, parentId ?? spaceId, write ? 'write' : 'read')
    if (parent.space.id !== spaceId || (parent.item && parent.item.kind !== 'folder')) throw denied()
    if (write) {
      let cursor = parent.item
      const seen = new Set<string>()
      while (cursor) {
        if (cursor.syncStatus === 'pending' || cursor.deleted || seen.has(cursor.id)) throw new ConflictException('spaces.version_conflict')
        seen.add(cursor.id)
        cursor = cursor.parentId ? await this.access.items.findOneByOrFail({ ...scoped(actor), id: cursor.parentId, spaceId }) : null
      }
    }
  }
  async move(actor: SpaceActor, input: z.infer<typeof catalogMove>) {
    const space = await this.spaces.workspace(actor)
    const item = await this.api.get({ ...this.scope(actor), contentId: input.contentId })
    if (!item.canWrite) throw denied()
    return this.placements.manager.transaction(async manager => {
      await manager.getRepository(Space).findOneOrFail({ where: { ...scoped(actor), id: space.id }, lock: { mode: 'pessimistic_write' } })
      await this.parent(actor, space.id, input.parentId, true)
      const repo = manager.getRepository(SpaceResourcePlacement), where = { ...scoped(actor), spaceId: space.id, contentId: input.contentId }
      const current = await repo.findOneBy(where)
      if ((current?.version ?? 0) !== input.expectedVersion) throw new ConflictException('spaces.version_conflict')
      return repo.save({ ...current, ...where, parentId: input.parentId, version: (current?.version ?? 0) + 1 })
    })
  }
}
