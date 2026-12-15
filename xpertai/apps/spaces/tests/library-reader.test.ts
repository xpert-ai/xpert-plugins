import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { VIEW } from '../src/domain.js'
import { SpacesView } from '../src/view.js'

function fixture() {
  const context: XpertResolvedViewHostContext = {
    hostType: 'project', hostId: randomUUID(), tenantId: randomUUID(), organizationId: randomUUID(),
    userId: randomUUID(), slots: [], hostState: { restricted: true }
  }
  const space = { id: randomUUID(), title: 'Project', appearance: { icon: 'rocket', color: 'blue' }, ownerId: randomUUID() }
  const page = { id: randomUUID(), title: 'Page', kind: 'page', updatedAt: new Date(), version: 1,
    parentId: null, filePath: 'private', importOrigin: { url: 'private' }, file: 'private' }
  const calls: string[] = []
  const tenant = { tenantId: context.tenantId, organizationId: context.organizationId }
  const query = {
    where(scope: object) { assert.deepEqual(scope, { ...tenant, spaceId: space.id, deleted: false }); return this },
    select() { return this }, orderBy() { return this }, addOrderBy() { return this }, take() { return this }, skip() { return this },
    andWhere(_sql: string, args: { itemId?: string }) { if (args?.itemId) calls.push(args.itemId); return this },
    getMany: async () => [page]
  }
  const access = {
    spaces: { findOneBy: async (scope: object) => {
      assert.deepEqual(scope, { ...tenant, projectId: context.hostId, deleted: false })
      return space
    } },
    items: { createQueryBuilder: () => query }
  }
  const content = {
    scope(actor: object, itemId: string) {
      assert.deepEqual(actor, { ...tenant, userId: context.userId, assistantId: undefined, projectId: context.hostId })
      return itemId
    },
    api: () => ({ get: async (id: string) => {
      calls.push('document')
      return { document: { id, projectId: context.hostId }, canWrite: false, markdown: 'Published', stateBase64: 'private' }
    } })
  }
  const view = new SpacesView({} as never, {} as never, {} as never, content as never, {} as never, {} as never,
    {} as never, {} as never, {} as never, {} as never, access as never)
  const action = (key: string, input: object) => view.executeViewAction(context, VIEW, key, { input })
  return { view, context, action, page, calls }
}

test('the project manifest opts in only the two restricted reads and binds preview to one document', () => {
  const { view, context } = fixture()
  const [manifest] = view.getViewManifests(context, 'project.content')
  assert.deepEqual(manifest.access, { publicVisitor: 'allow' })
  const reads = manifest.actions?.filter(a => a.access?.publicVisitor === 'allow') ?? []
  assert.deepEqual(reads.map(({ key, access }) => ({ key, access })), [
    { key: 'folder.list', access: { publicVisitor: 'allow' } },
    { key: 'page.read', access: { publicVisitor: 'allow', resource: {
      kind: 'publishedDocument', idField: 'itemId', sourceProvider: 'spaces', modelKey: 'markdown.tiptap' } } }
  ])
  for (const action of reads) {
    assert.equal(action.requiredHostAccess, 'read')
    assert.equal(action.actionType, 'invoke')
    assert.equal(action.transport ?? 'json', 'json')
  }
})

test('project actions declare host levels and preserve the independent Assistant host', () => {
  const { view, context } = fixture()
  const [manifest] = view.getViewManifests(context, 'project.content')
  const actions = new Map(manifest.actions?.map(a => [a.key, a.requiredHostAccess]))
  assert.equal(actions.get('page.read'), 'read')
  assert.equal(actions.get('folder.list'), 'read')
  for (const key of ['item.edit', 'item.create', 'file.upload', 'library.sync', 'page.export', 'artifact.reference.version']) assert.equal(actions.get(key), 'edit')
  assert.equal(actions.get('knowledge.enable'), 'manage')
  assert.equal(actions.get('space.update'), 'manage')
  assert.equal(actions.get('space.initialize'), 'edit')
  const [agent] = view.getViewManifests({ ...context, hostState: undefined, hostType: 'agent',
    capabilities: { features: ['spaces'] } }, 'agent.workbench.main')
  assert.equal(agent.access, undefined)
  assert.ok(agent.actions?.every(a => !a.requiredHostAccess && !a.access))
})

test('restricted list and preview require the project scope and never open an editor or initialize storage', async () => {
  const { view, context, action, page, calls } = fixture()
  const { meta } = await view.getViewData(context, VIEW, { parameters: { search: 'Page' } })
  assert.equal(meta.canWrite, false)
  assert.equal(meta.canManage, false)
  assert.deepEqual(meta.root.appearance, { icon: 'rocket', color: 'blue' })
  assert.equal(JSON.stringify(meta).includes('private'), false)
  assert.equal(JSON.stringify(meta).includes('ownerId'), false)
  assert.deepEqual((await action('page.read', { itemId: page.id })).data, { markdown: 'Published' })
  assert.deepEqual(calls, [page.id, 'document'])
})

test('restricted scopes reject alternate projects, selectors, history, trash, writes and foreign pages', async () => {
  const { view, context, action, page, calls } = fixture()
  for (const key of ['space.update', 'space.initialize', 'document.open', 'item.edit', 'item.create', 'library.sync', 'page.export', 'document.session', 'knowledge.search'])
    await assert.rejects(action(key, {}), /access_denied/)
  for (const query of [{ selectionId: randomUUID() }, { parameters: { trash: true } }, { parameters: { projectId: randomUUID() } }])
    await assert.rejects(view.getViewData(context, VIEW, query), /invalid_input/)
  await assert.rejects(action('page.read', { itemId: page.id, revisionId: randomUUID() }), /invalid_input/)
  await assert.rejects(action('page.read', { itemId: randomUUID() }), /access_denied/)
  await assert.rejects(view.getViewData({ ...context, runtimeScope: { projectId: randomUUID() } }, VIEW, {}), /access_denied/)
  assert.equal(calls.includes('document'), false)
})
