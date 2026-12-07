import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Tools } from '../dist/tools.js'
import { Store } from '../dist/store.js'
import { configuration, definitionVersion } from '../dist/pipeline.js'
import { digest, type } from '../dist/domain.js'
import { startFailure } from '../dist/start-failure.js'
import { ProjectAccessRuntimeCapability, ProjectPipelineCommandsRuntimeCapability, describeXpertToolProvider } from '@xpert-ai/plugin-sdk'

function fixture() {
  const c = { projectId: randomUUID(), actor: { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() } }
  const coordinator = randomUUID(), developer = randomUUID(), reviewer = randomUUID(), key = randomUUID()
  const records = new Map(), runs = new Map(), definitions = new Map([['2.0.0', 'original-definition']])
  const state = { failConfigure: false, failAfterStart: false, configurationRequests: [], startRequests: [] }
  const target = { repository: 'example/service', base: 'main' }
  const access = { role: 'owner', applicationKey: type.applicationKey, projectTypeKey: type.projectTypeKey,
    assistantIds: [developer, reviewer], applicationBindings: { coordinatorId: coordinator, roles: { developer, reviewer } } }
  const match = (row, where) => Object.entries(where).every(([k, v]) => row[k] === v)
  const repository = {
    createQueryBuilder() {
      let values
      return { insert() { return this }, values(v) { values = v; return this }, orIgnore() { return this }, async execute() {
        if (!records.has(values.requestKey)) records.set(values.requestKey, { ...structuredClone(values), instance: null, feedback: [] })
      } }
    },
    async findOneBy(where) { return [...records.values()].find(row => match(row, where)) ?? null },
    async findOneByOrFail(where) { const row = [...records.values()].find(row => match(row, where)); if (!row) throw Error('not found'); return row },
    async update(where, patch) { const row = [...records.values()].find(row => row.id === where.id); Object.assign(row, patch) },
  }
  const conflict = () => ({ getResponse: () => ({ code: 'DEFINITION_VERSION_IMMUTABLE', message: 'Saved definition differs', privateField: 'not-public' }), getStatus: () => 409 })
  const commands = {
    async configure(_c, request) {
      state.configurationRequests.push(request)
      if (state.failConfigure) throw conflict()
      const template = request.configuration.template, existing = definitions.get(template.version)
      if (existing && existing !== digest(template)) throw conflict()
      definitions.set(template.version, digest(template))
      return { bindingId: request.requestId }
    },
    async start(_c, request) {
      state.startRequests.push(request)
      if (!runs.has(request.triggerKey)) runs.set(request.triggerKey, randomUUID())
      if (state.failAfterStart) throw Error('Response interrupted after commit')
      return { instanceId: runs.get(request.triggerKey) }
    },
  }
  const destinations = { pending: async () => null, target: async () => target }
  const store = new Store({ getRepository: () => repository }, { require: token => {
    if (token === ProjectAccessRuntimeCapability) return { assertManage: async () => access, listReadable: async () => [{ projectId: c.projectId }] }
    assert.equal(token, ProjectPipelineCommandsRuntimeCapability)
    return commands
  } }, destinations)
  return { c, coordinator, key, state, store, records, runs, definitions, target, access, destinations }
}

test('a released definition keeps its digest; changing labels requires a new version', async () => {
  const published = JSON.parse(await readFile(new URL('./fixtures/pipeline-definition-digests.json', import.meta.url)))
  const current = configuration()
  assert.equal(definitionVersion, '2.0.1')
  assert.equal(current.binding.templateRef, current.template.key + '@' + definitionVersion)
  assert.equal(digest(current.template), published[definitionVersion], 'Publish a new definition version when its content changes')
  assert.equal(digest(configuration(randomUUID(), randomUUID(), randomUUID()).template), published[definitionVersion])
})

test('definition conflict returns its code and saved identity; recovery retains old definitions and starts exactly once', async () => {
  const f = fixture()
  f.state.failConfigure = true
  const failed = await f.store.start(f.c, f.coordinator, f.key, 'Original full requirement')
  assert.equal(failed.error.code, 'DEFINITION_VERSION_IMMUTABLE')
  assert.equal(failed.error.message, 'Saved definition differs')
  assert.equal(failed.error.httpStatus, 409)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.phase, 'configuration')
  assert.equal(failed.pipelineCreation, 'not_started')
  assert.equal(failed.requestSaved, true)
  assert.equal(failed.requestId, f.key)
  assert.equal(failed.recovery.tool, 'delivery_start')
  assert.equal(failed.recovery.input.requestId, f.key)
  assert.equal(f.runs.size, 0)
  assert.ok(!JSON.stringify(failed).includes('not-public'))
  f.state.failConfigure = false
  const result = await f.store.start(f.c, f.coordinator, f.key)
  const repeated = await f.store.start(f.c, f.coordinator, f.key)
  assert.deepEqual(repeated, result)
  assert.equal(f.records.size, 1)
  assert.equal(f.runs.size, 1)
  assert.equal(f.state.startRequests.length, 1)
  assert.equal(f.state.startRequests[0].triggerKey, failed.caseId)
  assert.equal(f.state.startRequests[0].context, failed.caseId)
  assert.ok(!Object.hasOwn(f.state.startRequests[0], 'objectKey'))
  assert.equal(f.records.get(f.key).brief, 'Original full requirement')
  assert.equal(f.definitions.get('2.0.0'), 'original-definition')
  assert.ok(f.definitions.has('2.0.1'))
})

test('recovery revalidates requester, coordinator, scope, roles and target before using the original key', async () => {
  const f = fixture(); f.state.failConfigure = true
  const failed = await f.store.start(f.c, f.coordinator, f.key, 'Original full requirement')
  await assert.rejects(f.store.start({ ...f.c, actor: { ...f.c.actor, userId: randomUUID() } }, f.coordinator, f.key))
  await assert.rejects(f.store.start(f.c, randomUUID(), f.key))
  await assert.rejects(f.store.start({ ...f.c, projectId: randomUUID() }, f.coordinator, f.key))
  f.access.applicationBindings.roles.developer = randomUUID()
  await assert.rejects(f.store.start(f.c, f.coordinator, f.key), /independent_project_roles_required/)
  f.access.applicationBindings.roles.developer = f.access.assistantIds[0]
  f.target.base = 'another-branch'
  await assert.rejects(f.store.start(f.c, f.coordinator, f.key), /request_key_conflict/)
  assert.equal(f.records.size, 1)
  assert.equal(f.runs.size, 0)
})

test('an interrupted start reports uncertainty and an explicit recovery reuses the platform trigger', async () => {
  const f = fixture(); f.state.failAfterStart = true
  const failed = await f.store.start(f.c, f.coordinator, f.key, 'Original full requirement')
  assert.equal(failed.status, 'unknown')
  assert.equal(failed.pipelineCreation, 'unknown')
  assert.equal(failed.error.message, 'Response interrupted after commit')
  assert.match(failed.recovery.instruction, /Inspect/)
  assert.equal(f.state.startRequests.length, 1)
  const existing = f.runs.get(failed.caseId)
  f.state.failAfterStart = false
  const recovered = await f.store.start(f.c, f.coordinator, f.key)
  assert.equal(recovered.instanceId, existing)
  assert.equal(f.runs.size, 1)
  assert.equal(f.records.size, 1)
  assert.equal(startFailure(Error('Could not save link'), f.key, failed.caseId, 'link').pipelineCreation, 'started')
})

test('the sole intake tool requires a business ID and recovers across different Agent executions', async () => {
  const f = fixture(), cards = []
  const tools = new Tools({ store: f.store }, { emitStarted: async (...args) => { cards.push(args); return true } })
  const descriptor = describeXpertToolProvider(tools)
  assert.ok(!descriptor.tools.some(t => t.options.name === 'delivery_resume_start'))
  const schema = descriptor.tools.find(t => t.options.name === 'delivery_start').options.inputSchema
  assert.equal(schema.safeParse({ requirement: 'New requirement without business identity' }).success, false)
  assert.equal(schema.safeParse({ requestId: f.key }).success, true)
  const context = () => ({ projectId: f.c.projectId, ...f.c.actor, principal: { id: f.c.actor.userId }, xpertId: f.coordinator, executionId: randomUUID() })
  f.state.failConfigure = true
  const failed = await tools.start({ requestId: f.key, requirement: 'Retain this exact business requirement' }, context())
  f.state.failConfigure = false
  const result = await tools.start(failed.recovery.input, context())
  const again = await tools.start({ requestId: f.key }, context())
  assert.equal(result.instanceId, again.instanceId)
  assert.equal(result.requestId, f.key)
  assert.equal(f.records.size, 1)
  assert.equal(f.runs.size, 1)
  assert.equal(f.state.startRequests.length, 1)
  assert.ok(cards.every(args => args[2] === 'Retain this exact business requirement'))
})

test('a retry never silently edits a saved request or creates a request without content', async () => {
  const f = fixture()
  await assert.rejects(f.store.start(f.c, f.coordinator, f.key), /No saved delivery/)
  assert.equal(f.records.size, 0)
  await f.store.start(f.c, f.coordinator, f.key, 'Original full requirement')
  const before = structuredClone(f.records.get(f.key))
  await assert.rejects(f.store.start(f.c, f.coordinator, f.key, 'Different requirement'), /request_key_conflict/)
  await f.store.start(f.c, f.coordinator, f.key)
  assert.deepEqual(f.records.get(f.key), before)
  assert.equal(f.runs.size, 1)
})

test('parallel deliveries with the same business ID converge on one requirement and pipeline', async () => {
  const f = fixture()
  const results = await Promise.all(Array.from({ length: 3 }, () => f.store.start(f.c, f.coordinator, f.key, 'One business request')))
  assert.equal(new Set(results.map(r => r.instanceId)).size, 1)
  assert.equal(f.records.size, 1)
  assert.equal(f.runs.size, 1)
})

test('waiting for project binding retains its business ID separately from the confirmation ID', async () => {
  const f = fixture()
  const pending = { id: randomUUID(), requestKey: f.key, brief: 'Original unbound requirement', coordinator: f.coordinator, state: 'pending' }
  f.destinations.pending = async () => pending
  f.destinations.target = async () => null
  const result = await f.store.start(f.c, f.coordinator, f.key)
  assert.equal(result.requestId, f.key)
  assert.equal(result.draft.id, pending.id)
  assert.equal(result.draft.brief, pending.brief)
  assert.equal(f.records.size, 0)
  assert.equal(f.runs.size, 0)
})
