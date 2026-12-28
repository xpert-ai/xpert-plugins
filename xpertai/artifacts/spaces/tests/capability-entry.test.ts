import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  AssistantMiddlewareAccessRuntimeCapability, ProjectAccessRuntimeCapability, DefaultRuntimeCapabilityRegistry,
  type AssistantMiddlewareAccessApi
} from '@xpert-ai/plugin-sdk'
import type { FileContentEditorRegistration, XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { SpaceAccess } from '../src/access.js'
import { SpacesView } from '../src/view.js'
import { SpacesMiddleware } from '../src/middleware.js'
import { VIEW } from '../src/domain.js'
import plugin from '../src/index.js'
import type { ListQuery } from '../src/list-page.js'

function fixture() {
  const actor = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(),
    assistantId: randomUUID(), projectId: randomUUID() }
  let allowed = true, member = true, businessCalls = 0
  const projectChecks: string[] = []
  const checks: Parameters<AssistantMiddlewareAccessApi['assertAccess']>[0][] = []
  const runtime = new DefaultRuntimeCapabilityRegistry().register(AssistantMiddlewareAccessRuntimeCapability, {
    async assertAccess(input) { checks.push(input); if (!allowed) throw new Error('capability revoked') }
  })
  runtime.register(ProjectAccessRuntimeCapability, {
    async listReadable(input) {
      projectChecks.push(input.projectIds![0])
      assert.equal(input.projectIds![0], actor.projectId)
      return member ? [{ projectId: actor.projectId, title: 'General project', role: 'owner', canManage: true,
        archived: false, applicationKey: 'platform', projectTypeKey: 'general' }] : []
    }
  } as never)
  const access = new SpaceAccess({} as never, {} as never, runtime)
  const space = { id: randomUUID(), projectId: actor.projectId, title: 'Space' }
  const listQueries: ListQuery[] = []
  const formatCalls: unknown[] = [], listedFormats: unknown[] = []
  const formats: FileContentEditorRegistration[] = []
  const spaces = {
    async workspace() { businessCalls++; return space },
    async listPage(_actor: unknown, _spaceId: string, query: ListQuery, available?: FileContentEditorRegistration[]) {
      businessCalls++; listQueries.push(query); listedFormats.push(available); return { root: space, items: [] }
    },
    async list() { businessCalls++; return { root: space, items: [] } }
  }
  const view = new SpacesView({} as never, {} as never, {} as never, {} as never, spaces as never, {} as never,
    {} as never, {} as never, { list: async (actor: unknown) => { formatCalls.push(actor); return formats },
      presentItems: async (_: unknown, items: unknown[]) => items } as never, {} as never, access)
  const context: XpertResolvedViewHostContext = { ...actor, hostType: 'agent', hostId: actor.assistantId,
    slots: [], capabilities: { features: ['spaces'] }, runtimeScope: { projectId: actor.projectId,
      conversationId: null, dataScopeKey: actor.projectId, workspaceFiles: { catalog: 'projects',
        projectId: actor.projectId, scopeId: actor.projectId } } }
  const middleware = new SpacesMiddleware({} as never, spaces as never, {} as never, {} as never, access)
  return { actor, space, context, view, middleware, checks, listQueries, formatCalls, listedFormats, formats, businessCalls: () => businessCalls,
    revoke: () => { allowed = false }, projectChecks, revokeMember: () => { member = false } }
}

test('View checks once per request and rechecks revocation before accessing content', async () => {
  const f = fixture()
  await f.view.getViewData(f.context, VIEW, {})
  assert.equal(f.checks.length, 1)
  assert.deepEqual(f.checks[0].scope, { type: 'project', projectId: f.actor.projectId })
  assert.equal(f.businessCalls(), 2)
  f.revoke()
  await assert.rejects(f.view.getViewData(f.context, VIEW, {}), /capability revoked/)
  assert.equal(f.businessCalls(), 2)
})

test('navigation presentation remains compatible with paginated View data', async () => {
  const f = fixture(), folderId = randomUUID()
  await f.view.getViewData(f.context, VIEW, { selectionId: folderId, pageSize: 20, parameters: { presentation: 'navigation', search: 'report' } })
  assert.deepEqual(f.listQueries, [{ parentId: folderId, page: 1, pageSize: 20, trash: false, search: 'report' }])
  assert.equal(f.formatCalls.length, 0)
})

test('document category passes the authorized codec registry into the native paginated query', async () => {
  const f = fixture()
  await f.view.getViewData(f.context, VIEW, { pageSize: 20, parameters: { typeId: 'document', search: 'Word' } })
  assert.deepEqual(f.listQueries, [{ typeId: 'document', search: 'Word', page: 1, pageSize: 20, trash: false }])
  assert.equal(f.formatCalls.length, 1)
  assert.equal(f.listedFormats[0], f.formats)
  f.revoke()
  await assert.rejects(f.view.getViewData(f.context, VIEW, { parameters: { typeId: 'document' } }), /capability revoked/)
  assert.equal(f.formatCalls.length, 1)
})

test('invalid list parameters return a client error before reading content', async () => {
  const f = fixture()
  await assert.rejects(f.view.getViewData(f.context, VIEW, { parameters: { unknownFilter: true } }), { status: 400 })
  assert.equal(f.listQueries.length, 0)
})

test('empty state is authorized in standalone scope, including null Project context', async () => {
  const f = fixture(), context = { ...f.context, runtimeScope: { ...f.context.runtimeScope!, projectId: null } }
  assert.deepEqual(await f.view.getViewData(context, VIEW, {}), { items: [], meta: { requiresProject: true } })
  assert.deepEqual(f.checks[0].scope, { type: 'assistant' })
  assert.equal(f.businessCalls(), 0)
  f.revoke()
  await assert.rejects(f.view.getViewData(context, VIEW, {}), /capability revoked/)
})

test('all View entry transports stop before business operations when capability is revoked', async () => {
  const f = fixture()
  f.revoke()
  const calls = [
    () => f.view.getRemoteComponentEntry(f.context, VIEW, { isolation: 'iframe', entry: 'spaces' }),
    () => f.view.executeViewAction(f.context, VIEW, 'item.create', { input: {} }),
    () => f.view.executeViewFileAction(f.context, VIEW, 'file.upload', { input: {} }, { buffer: Buffer.from('test') } as never),
    () => f.view.resolveViewFile(f.context, VIEW, { fileKey: `item:${randomUUID()}`, purpose: 'download' })
  ]
  for (const call of calls) await assert.rejects(call(), /capability revoked/)
  assert.equal(f.checks.length, calls.length)
  assert.equal(f.businessCalls(), 0)
})

test('tool instances recheck every invocation, using server context rather than tool inputs', async () => {
  const f = fixture()
  const middleware = f.middleware.createMiddleware({}, { ...f.actor, xpertId: f.actor.assistantId } as never)
  const tools = middleware.tools!
  const list = tools.find(tool => tool.name === 'spaces_list')!
  await list.invoke({})
  assert.equal(f.checks.length, 1)
  assert.deepEqual(f.checks[0].scope, { type: 'project', projectId: f.actor.projectId })
  f.revoke()
  const inputs = {
    spaces_create_page: { title: 'Test', content: '' }, spaces_list: {},
    spaces_read_page: { itemId: randomUUID() }, spaces_search: { resourceId: randomUUID(), query: 'test' },
    spaces_propose_patch: { itemId: randomUUID(), blockId: randomUUID(), mutationId: 'proposal', expectedSequence: 0, before: '', after: 'test' }
  }
  for (const tool of tools) await assert.rejects(tool.invoke(inputs[tool.name as keyof typeof inputs]), /capability revoked/)
  assert.equal(f.businessCalls(), 1)
  assert.equal(f.checks.length, 6)
})

test('Agent View retains capability activation without forcing a Project type', () => {
  const f = fixture()
  const [manifest] = f.view.getViewManifests(f.context, 'agent.workbench.main')
  assert.equal(manifest.workbench?.projectType, undefined)
  assert.deepEqual(manifest.activation, { requiredFeatures: ['spaces'] })
  assert.equal(f.businessCalls(), 0)
})

test('Project View works without an Assistant and rechecks Project membership', async () => {
  const f = fixture()
  f.revoke()
  const context = { ...f.context, hostType: 'project', hostId: f.actor.projectId, capabilities: { features: [] } }
  const [manifest] = f.view.getViewManifests(context, 'project.content')
  assert.equal(manifest.activation, undefined)
  assert.equal(f.view.getViewManifests(context, 'agent.workbench.main').length, 0)
  const result = await f.view.getViewData(context, VIEW, {})
  assert.equal('assistantAvailable' in result.meta && result.meta.assistantAvailable, false)
  assert.equal(f.checks.length, 0)
  assert.deepEqual(f.projectChecks, [f.actor.projectId])
  f.revokeMember()
  await assert.rejects(f.view.getViewData(context, VIEW, {}), /spaces.access_denied/)
  assert.equal(f.businessCalls(), 2)
  await assert.rejects(f.view.getViewData({ ...context, runtimeScope: { projectId: randomUUID() } }, VIEW, {}), /spaces.access_denied/)
})

test('Spaces declares extension-only host types for Project access filtering', () => {
  const types = plugin.meta.targetAppMeta?.xpert?.types ?? []
  assert.deepEqual(types, ['workbench-view', 'assistant-tool'])
  assert.equal(types.includes('business-app'), false)
})
