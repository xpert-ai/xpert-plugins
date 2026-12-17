import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SpaceCatalog } from '../src/catalog.js'
import { Space, SpaceResourcePlacement } from '../src/entities.js'
import { ContentResourcesRuntimeCapability } from '@xpert-ai/plugin-sdk'

function fixture() {
  const actor = { tenantId: 'tenant', organizationId: 'org', userId: 'member', projectId: 'project' }
  let current: SpaceResourcePlacement | null = null, locked = false, canWrite = true
  const calls: object[] = []
  const catalog = {
    types: async () => [],
    get: async () => ({ canWrite }),
    list: async (input: object) => { calls.push(input); return { items: [{ contentId: 'resource', canWrite }], hasMore: false } }
  }
  const repo = {
    findOneBy: async () => current,
    findBy: async () => current ? [current] : [],
    save: async (value: SpaceResourcePlacement) => { assert(locked); current = value; return value },
    manager: { transaction: async (work: (manager: object) => Promise<unknown>) => {
      try { return await work({ getRepository: (entity: object) => entity === Space ? {
        findOneOrFail: async () => { locked = true; return { id: 'space' } }
      } : repo }) } finally { locked = false }
    } }
  }
  const access = { resource: async (_actor: object, id: string, op: string) => {
    if (id === 'foreign') return { space: { id: 'other-space' }, item: { kind: 'folder' } }
    if (op === 'write') assert(locked)
    return { space: { id: 'space' }, item: id === 'space' ? null : { kind: 'folder' } }
  } }
  const service = new SpaceCatalog({ require: (key: unknown) => key === ContentResourcesRuntimeCapability ? { catalog } : { list: async () => [] } } as never,
    repo as never, { workspace: async () => ({ id: 'space' }) } as never, access as never)
  return { actor, service, calls, reader: () => { canWrite = false } }
}

test('placement moves use independent CAS without changing native content; folder filtering precedes paging', async () => {
  const f = fixture()
  const moved = await f.service.move(f.actor, { contentId: 'resource', parentId: 'folder', expectedVersion: 0 })
  assert.equal(moved.version, 1)
  await assert.rejects(f.service.move(f.actor, { contentId: 'resource', parentId: null, expectedVersion: 0 }), /version_conflict/)
  await f.service.list(f.actor, { parentId: 'folder', offset: 50 })
  assert.deepEqual(f.calls[0], { actor: f.actor, projectId: 'project', assistantId: undefined, parentId: 'folder', offset: 50, discovery: 'indexed', limit: 50, excludedProviderKeys: ['spaces'], contentIds: ['resource'] })
  const restored = await f.service.move(f.actor, { contentId: 'resource', parentId: null, expectedVersion: 1 })
  assert.equal(restored.version, 2)
})

test('placement rejects read-only resources and destinations belonging to another space', async () => {
  const f = fixture()
  await assert.rejects(f.service.move(f.actor, { contentId: 'resource', parentId: 'foreign', expectedVersion: 0 }), /access_denied/)
  f.reader()
  await assert.rejects(f.service.move(f.actor, { contentId: 'resource', parentId: null, expectedVersion: 0 }), /access_denied/)
})

test('native file categories remain discoverable without catalog creation or Office installed', async () => {
  const actor = { tenantId: 'tenant', organizationId: 'org', userId: 'member', projectId: 'project' }
  const word = { typeId: 'document', modelId: 'docx_editor.ooxml', creatable: false }
  const office = { typeId: 'document', modelId: 'office-editor.document' }
  const pdf = { typeId: 'xpert.pdf', modelId: 'pdf.native', creatable: false }
  const unrelated = { typeId: 'document', modelId: 'unavailable.document', creatable: false }
  const generic = { typeId: 'xpert.file', modelId: 'spaces.file', creatable: false }
  const board = { typeId: 'xpert.canvas', modelId: 'canvas.tldraw', creatable: false }
  let types = [word, office, pdf, unrelated, generic, board]
  const scope = { actor, projectId: 'project', assistantId: undefined }
  const service = new SpaceCatalog({ require: (key: unknown) => key === ContentResourcesRuntimeCapability
    ? { catalog: { types: async (input: object) => { assert.deepEqual(input, scope); return types } } }
    : { list: async (input: object) => { assert.deepEqual(input, scope); return [
      { kind: 'file', resourceType: word }, { kind: 'file', resourceType: pdf },
      { kind: 'resource', supports: [board] }
    ] } } } as never, {} as never, {} as never, {} as never)
  assert.deepEqual(await service.types(actor), [word, office, pdf, board])
  types = [word, pdf, unrelated, generic]
  assert.deepEqual(await service.types(actor), [word, pdf])
})

test('identical in-flight native creates return one receipt, retain it on folder failure and reauthorize waiters', async () => {
  const actor = { tenantId: 't', organizationId: 'o', projectId: 'project', userId: 'user' }
  const request = { requestId: 'r', title: 'Board', providerKey: 'canvas.documents', implementationKey: 'canvas.tldraw', parentId: 'folder' }
  let created = 0, checked = 0, revoked = false
  const catalog = {
    create: async () => { created++; return { contentId: 'content' } },
    get: async () => { checked++; if (revoked) throw new Error('revoked'); return { contentId: 'content' } }
  }
  const placements = { manager: { transaction: async () => { throw new Error('folder disappeared') } } }
  const access = { resource: async () => ({ space: { id: 'space' }, item: { id: 'folder', kind: 'folder' } }) }
  const service = new SpaceCatalog({ require: () => ({ catalog }) } as never, placements as never,
    { workspace: async () => ({ id: 'space' }) } as never, access as never)
  const receipts = await Promise.all(Array.from({ length: 10 }, () => service.create(actor, request)))
  assert.equal(created, 1)
  assert.equal(checked, 10)
  for (const receipt of receipts) assert.deepEqual(receipt, { contentId: 'content', placementPending: true })
  revoked = true
  await assert.rejects(service.create(actor, request), /revoked/)
  assert.equal(created, 2)
})
