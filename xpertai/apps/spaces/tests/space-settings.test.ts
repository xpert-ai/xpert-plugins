import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { z } from 'zod/v3'
import { Space, SpaceItem } from '../src/entities.js'
import { SpacesService, initializeSpaceSchema, updateSpaceSchema } from '../src/spaces.js'
import { SpaceDocuments } from '../src/documents.js'
import { scoped, type SpaceActor } from '../src/domain.js'

const actor = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), projectId: randomUUID() }
const space = Object.assign(new Space(), { ...scoped(actor), id: randomUUID(), projectId: actor.projectId, title: 'Design' })
const initial = initializeSpaceSchema.parse({ spaceId: space.id })
const update = { spaceId: space.id, title: 'Design notes', expectedVersion: 1, appearance: { icon: 'rocket', color: 'blue' } } as const

test('space settings reject untrusted presentation values and initialization cannot supply body or identity', () => {
  assert.deepEqual(updateSpaceSchema.parse({ ...update, title: '  Design notes  ' }), update)
  for (const change of [{ title: ' ' }, { title: 'a\nb' }, { title: 'A'.repeat(201) }, { expectedVersion: 0 },
    { projectId: actor.projectId }, { appearance: { icon: 'rocket', color: 'url(test)' } },
    { appearance: { icon: 'https://example.invalid/', color: 'red' } }, { appearance: { ...update.appearance, html: '<img>' } }])
    assert.equal(updateSpaceSchema.safeParse({ ...update, ...change }).success, false)
  assert.equal(initializeSpaceSchema.safeParse({ ...initial, content: 'custom body' }).success, false)
  assert.equal(initializeSpaceSchema.safeParse({ ...initial, projectId: actor.projectId }).success, false)
})

function fixture() {
  const rows: SpaceItem[] = []
  const settings = { canWrite: true, canManage: true, discovered: false, covered: false, catalog: false }
  const operations: string[] = []
  const pages: string[] = []
  const items = {
    existsBy: async (where: object) => {
      assert.deepEqual(where, { ...scoped(actor), spaceId: space.id })
      return rows.length > 0
    },
    create: (value: SpaceItem) => value,
    save: async (item: SpaceItem) => { rows.push(item); return item }
  }
  const access = {
    items,
    resource: async (user: SpaceActor, id: string, operation: string) => {
      operations.push(operation)
      assert.equal(id, space.id)
      if (user.projectId !== space.projectId) throw new Error('cross-project')
      return { ...settings, space }
    },
    project: async () => ({ projectId: space.projectId, name: 'Project name' })
  }
  let queue = Promise.resolve()
  const spaces = {
    createQueryBuilder: () => ({ insert: () => ({ values: () => ({ orIgnore: () => ({ execute: async () => {} }) }) }) }),
    findOneByOrFail: async () => space,
    manager: { transaction: (work: (manager: object) => Promise<void>) => {
      const next = queue.then(() => work({ getRepository: () => ({
        findOneOrFail: async ({ lock }: { lock: { mode: string } }) => { assert.equal(lock.mode, 'pessimistic_write'); return space }
      }) }))
      queue = next.catch(() => {})
      return next
    } }
  }
  const documents = {
    refreshResources: async () => {},
    resourceCoverage: async () => settings.covered ? [{ recursive: true, path: 'bundle' }] : [],
    discover: async () => { if (settings.discovered) rows.push(new SpaceItem()) },
    hasCatalogContent: async () => settings.catalog,
    initialize: async (_actor: SpaceActor, _space: Space, _item: SpaceItem, data: Buffer) => { pages.push(data.toString()) }
  }
  const service = () => new SpacesService(access as never, { initializePage: async () => randomUUID() } as never,
    documents as never, {} as never, spaces as never)
  return { service, settings, pages, rows, operations }
}

test('concurrent entries across actors create just one standard page, and a deleted page stays deleted', async () => {
  const { service, pages, rows, operations } = fixture()
  await Promise.all([service().synchronize(actor, initial), service().synchronize({ ...actor, userId: randomUUID() }, initial)])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, space.title)
  assert.equal(rows[0].kind, 'page')
  assert.equal(rows[0].parentId, null)
  assert.ok(rows[0].artifactId)
  assert.match(pages[0], /^## About this space/)
  assert.ok(operations.every(operation => operation === 'write'))
  rows[0].deleted = true
  await service().synchronize(actor, initial)
  assert.equal(pages.length, 1)
})

test('refresh, discovered files, native resources and covered content never trigger an automatic page', async () => {
  const empty = fixture()
  await empty.service().synchronize(actor)
  assert.deepEqual(empty.pages, [])
  for (const key of ['discovered', 'covered', 'catalog'] as const) {
    const { settings, service, pages } = fixture()
    settings[key] = true
    await service().synchronize(actor, initial)
    assert.deepEqual(pages, [])
  }
})

test('space updates require management and write access. Initialization requires a writable scoped space', async () => {
  const { service, settings, operations, pages } = fixture()
  settings.canManage = false
  await assert.rejects(service().updateSpace(actor, update), /access_denied/)
  assert.deepEqual(operations, ['manage'])
  settings.canManage = true
  settings.canWrite = false
  await assert.rejects(service().updateSpace(actor, update), /access_denied/)
  await assert.rejects(service().synchronize(actor, initial), /access_denied/)
  await assert.rejects(service().synchronize(actor, { ...initial, spaceId: randomUUID() }), /access_denied/)
  await assert.rejects(service().updateSpace({ ...actor, projectId: randomUUID() }, update), /cross-project/)
  assert.deepEqual(pages, [])
})

// Temporary tables belong to this connection. Nothing is written to a user's project or files.
test('Postgres persists identity independently of the project and registers the localized starter once', { skip: !process.env.SPACES_TEST_POSTGRES }, async () => {
  const config = z.object({ host: z.string(), port: z.number(), username: z.string(), password: z.string(), database: z.string() })
    .parse(JSON.parse(process.env.SPACES_TEST_POSTGRES!))
  const db = await new DataSource({ ...config, type: 'postgres', entities: [Space, SpaceItem], synchronize: false }).initialize()
  const runner = db.createQueryRunner()
  await runner.startTransaction()
  try {
    await runner.query('CREATE TEMP TABLE plugin_spaces_space (LIKE public.plugin_spaces_space INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP')
    await runner.query('ALTER TABLE pg_temp.plugin_spaces_space ADD COLUMN IF NOT EXISTS appearance jsonb')
    await runner.query('CREATE TEMP TABLE plugin_spaces_item (LIKE public.plugin_spaces_item INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP')
    const spaces = runner.manager.getRepository(Space)
    const items = runner.manager.getRepository(SpaceItem)
    const access = {
      items, project: async () => ({ projectId: actor.projectId, name: 'Project name' }),
      resource: async (_: SpaceActor, id: string) => ({ space: await spaces.findOneByOrFail({ id }), canWrite: true, canManage: true })
    }
    const files = new Map<string, string>()
    const registrations: string[] = []
    const documents = new SpaceDocuments(access as never, {} as never)
    Object.assign(documents, {
      refreshResources: async () => {}, resourceCoverage: async () => [], hasCatalogContent: async () => false,
      api: () => ({
        list: async () => [],
        write: async ({ path, buffer, expectedHash }: { path: string; buffer: Buffer; expectedHash: null }) => {
          assert.equal(expectedHash, null)
          assert.ok(!files.has(path))
          files.set(path, buffer.toString())
          return { sha256: 'test' }
        }
      }),
      content: () => ({ validateImport: async () => {}, register: async ({ resourceId }: { resourceId: string }) => registrations.push(resourceId) })
    })
    const service = new SpacesService(access as never, { initializePage: async () => randomUUID() } as never, documents, {} as never, spaces)
    const root = await service.workspace(actor)
    const change = { ...update, spaceId: root.id }
    await service.updateSpace(actor, change)
    await assert.rejects(service.updateSpace(actor, change), /version_conflict/)
    const saved = await service.workspace(actor)
    assert.equal(saved.title, change.title)
    assert.equal(saved.projectTitle, 'Project name')
    assert.deepEqual(saved.appearance, change.appearance)
    for (let i = 0; i < 2; i++) await service.synchronize(actor, { spaceId: root.id, locale: 'zh-Hans' })
    const page = await items.findOneByOrFail({ spaceId: root.id })
    assert.deepEqual(registrations, [page.id])
    assert.equal(page.editorKey, 'markdown.tiptap')
    assert.equal(page.title, saved.title)
    assert.match(files.get('Design notes.md')!, /^## /)
    await service.updateSpace(actor, { ...change, title: 'Renamed space', expectedVersion: saved.version })
    assert.equal((await items.findOneByOrFail({ id: page.id })).title, saved.title)
  } finally {
    await runner.rollbackTransaction()
    await runner.release()
    await db.destroy()
  }
})
