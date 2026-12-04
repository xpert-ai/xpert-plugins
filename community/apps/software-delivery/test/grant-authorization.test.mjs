import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { RolesEnum, SecretTokenBindingType, UserType } from '@xpert-ai/contracts'
import { runWithRequestContext } from '@xpert-ai/plugin-sdk'
import { Destinations } from '../dist/destinations.js'
import { ConfigurationViews } from '../dist/configuration-view.js'

const actor = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
const context = { actor, projectId: randomUUID(), hostType: 'agent', hostId: randomUUID() }
const viewContext = {
  ...actor, hostType: context.hostType, hostId: context.hostId,
  runtimeScope: { projectId: context.projectId }
}
const user = { id: actor.userId, tenantId: actor.tenantId, type: UserType.USER, role: { name: RolesEnum.ADMIN } }
const delegated = {
  ...user,
  principalType: 'client_secret',
  clientSecretBindingType: SecretTokenBindingType.USER_XPERT,
  clientSecretId: randomUUID(),
  resourceScope: { kind: 'assistant', xpertId: context.hostId },
  apiKey: { id: randomUUID(), type: 'assistant', entityId: context.hostId }
}
function within(principal, run) {
  let result
  runWithRequestContext({
    user: principal,
    headers: { 'tenant-id': actor.tenantId, 'organization-id': actor.organizationId, 'x-scope-level': 'organization' }
  }, {}, () => { result = run() })
  return result
}
function fixture() {
  let reads = 0
  const destinations = new Destinations({ getRepository: () => ({ findBy: async () => { reads++; return [] } }) },
    { require: () => ({ listReadable: async () => [] }) }, async () => ({ connections: [], targets: [] }))
  return { destinations, view: new ConfigurationViews(destinations), get reads() { return reads } }
}

for (const [name, principal] of [
  ['organization administrator login', user],
  ['super administrator login', { ...user, role: { name: RolesEnum.SUPER_ADMIN } }],
  ['Bosi user session with synthetic API-key metadata', delegated]
]) {
  test(`${name} can discover and read repository grants`, async () => {
    const f = fixture()
    await within(principal, async () => {
      assert.equal(f.destinations.admin(context), true)
      assert.deepEqual(f.view.getViewManifests(viewContext, 'agent.workbench').map(v => v.key), ['grants'])
      assert.equal((await f.view.getViewData(viewContext, 'grants')).item.kind, 'grants')
      assert.equal(f.reads, 1)
    })
  })
}

const denied = [
  ['API key', { ...delegated, principalType: 'api_key' }],
  ['API-key-backed client secret', { ...delegated, clientSecretBindingType: SecretTokenBindingType.API_KEY }],
  ['public session', { ...delegated, clientSecretBindingType: SecretTokenBindingType.PUBLIC_XPERT }],
  ['enterprise session', { ...delegated, clientSecretBindingType: SecretTokenBindingType.ENTERPRISE_XPERT }],
  ['group conversation session', { ...delegated, clientSecretBindingType: SecretTokenBindingType.USER_CONVERSATION }],
  ['session without credential identity', { ...delegated, clientSecretId: null }],
  ['session without normalized audience', { ...delegated, resourceScope: undefined }],
  ['another Assistant audience', { ...delegated, resourceScope: { kind: 'assistant', xpertId: randomUUID() } }],
  ['workspace audience', { ...delegated, resourceScope: { kind: 'workspace', workspaceId: randomUUID() } }],
  ['conversation audience', { ...delegated, resourceScope: { kind: 'conversation', conversationId: randomUUID() } }],
  ['non-administrator', { ...delegated, role: { name: 'VIEWER' } }],
  ['non-human principal', { ...delegated, type: 'technical' }],
  ['another user', { ...delegated, id: randomUUID() }]
]
for (const [name, principal] of denied) {
  test(`${name} cannot discover, read, render or mutate repository grants`, async () => {
    const f = fixture()
    await within(principal, async () => {
      assert.equal(f.destinations.admin(context), false)
      assert.deepEqual(f.view.getViewManifests(viewContext, 'agent.workbench'), [])
      await assert.rejects(f.view.getViewData(viewContext, 'grants'), /organization_admin_required/)
      await assert.rejects(f.view.executeViewAction(viewContext, 'grants', 'save', { input: {
        revision: 0, connection: 'local', repository: 'team/service', base: 'main',
        environment: 'test', enabled: true, projectIds: [context.projectId]
      } }), /organization_admin_required/)
      await assert.rejects(f.view.getRemoteComponentEntry(viewContext, 'grants', { entry: 'grants' }), /Forbidden/)
      assert.equal(f.reads, 0)
    })
  })
}

test('trusted View context must match the current tenant and organization', () => {
  const f = fixture()
  within(delegated, () => {
    for (const key of ['tenantId', 'organizationId', 'userId'])
      assert.equal(f.destinations.admin({ ...context, actor: { ...actor, [key]: randomUUID() } }), false)
    assert.equal(f.destinations.admin({ ...context, hostType: 'project', hostId: context.projectId }), false)
  })
})
