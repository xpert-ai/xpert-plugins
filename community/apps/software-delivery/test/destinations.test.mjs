import assert from 'node:assert/strict'
import test from 'node:test'
import { proposal, grantInput } from '../dist/destinations.js'
import { Forge } from '../dist/forge.js'
const repo = 'delivery-maintainer/version-service'
const target = {
  id: 'f440e0ad-9890-4f4b-a5c1-0ce0338e0490',
  repository: repo,
  base: 'main',
  environment: '本地验收',
  connection: 'local',
  revision: 1,
}
test('prefill honors the original environment name even if the model translates it', () => {
  assert.equal(
    proposal(
      [target],
      { repository: repo, base: 'main', environment: 'local' },
      '部署到本地验收环境',
    ),
    target,
  )
  assert.equal(proposal([target], { repository: 'other/repo' }), undefined)
  assert.equal(proposal([target], { base: 'develop' }), undefined)
  assert.equal(
    proposal([target, { ...target, environment: '生产' }], {
      repository: repo,
    }),
    undefined,
  )
  assert.equal(
    proposal(
      [target, { ...target, environment: '生产' }],
      {},
      '在本地验收及生产发布',
    ),
    undefined,
  )
  assert.equal(proposal([], { repository: repo }), undefined)
})
test('an authorization form cannot change machine endpoints or credentials', () => {
  const form = { ...target, revision: 0, enabled: true, projectIds: null }
  assert.equal(grantInput.safeParse(form).success, true)
  assert.equal(
    grantInput.safeParse({ ...form, credential: 'other' }).success,
    false,
  )
  assert.equal(
    grantInput.safeParse({ ...form, api: 'https://another.host' }).success,
    false,
  )
  assert.equal(grantInput.safeParse({ ...form, projectIds: [] }).success, false)
})
test('runtime short SHA and version must both identify the verified merge', async () => {
  const commit = '0123456789abcdef0123456789abcdef01234567'
  let short = { version: '1.0', commit: commit.slice(0, 8) }
  const forge = new Forge(
    {
      versionUrl: 'https://service/version',
      shortVersionUrl: 'https://service/version/short',
    },
    '',
    async (url) =>
      Response.json(
        url.endsWith('/short') ? short : { version: '1.0', commit },
      ),
  )
  assert.equal((await forge.running(commit)).shortCommit, commit.slice(0, 8))
  short = { ...short, version: '0.9' }
  await assert.rejects(forge.running(commit), /mismatch/)
  short = { version: '1.0', commit: 'deadbeef' }
  await assert.rejects(forge.running(commit), /mismatch/)
})

test('a denied or revoked binding cannot fall back to an older installation target', async () => {
  const { Destinations } = await import('../dist/destinations.js')
  const { ProjectDestination, RepositoryGrant } = await import(
    '../dist/entities.js'
  )
  const uuid = (await import('node:crypto')).randomUUID
  const c = {
    projectId: uuid(),
    actor: { tenantId: uuid(), organizationId: uuid(), userId: uuid() },
  }
  let permitted = true,
    enabled = true
  const db = {
    getRepository(entity) {
      return {
        async findOneBy(filter) {
          assert.equal(filter.tenantId, c.actor.tenantId)
          assert.equal(filter.organizationId, c.actor.organizationId)
          if (entity === ProjectDestination) {
            assert.equal(filter.projectId, c.projectId)
            return { grantId: target.id }
          }
          assert.equal(entity, RepositoryGrant)
          return {
            ...target,
            enabled,
            projectIds: permitted ? [c.projectId] : [uuid()],
          }
        },
      }
    },
  }
  const service = new Destinations(db, {require: () => ({getRuntimeConfiguration: async () => ({effectiveValues:{}})})}, async () => ({
    targets: [{ projectId: c.projectId }],
    connections: [],
  }))
  enabled = false
  await assert.rejects(service.target(c), /grant_revoked/)
  enabled = true
  permitted = false
  await assert.rejects(service.target(c), /grant_revoked/)
})

test('an unbound project never inherits the repository of a different project', async () => {
  const { Destinations } = await import('../dist/destinations.js')
  const uuid = (await import('node:crypto')).randomUUID
  const c = {
    projectId: uuid(),
    actor: { tenantId: uuid(), organizationId: uuid(), userId: uuid() },
  }
  const db = { getRepository: () => ({ findOneBy: async () => null }) }
  const service = new Destinations(db, {require: () => ({getRuntimeConfiguration: async () => ({effectiveValues:{}})})}, async () => ({
    targets: [{ projectId: uuid(), repository: repo }],
    connections: [],
  }))
  assert.equal(await service.target(c), undefined)
})

test('a project administrator cannot promote a grant through the binding action', async () => {
  const { Destinations } = await import('../dist/destinations.js')
  const uuid = (await import('node:crypto')).randomUUID
  const c = {
    projectId: uuid(),
    actor: { tenantId: uuid(), organizationId: uuid(), userId: uuid() },
  }
  const service = new Destinations({}, {}, async () => ({
    targets: [],
    connections: [],
  }))
  await assert.rejects(
    service.saveGrant(c, {
      ...target,
      enabled: true,
      projectIds: [c.projectId],
    }),
    /organization_admin_required/,
  )
})
