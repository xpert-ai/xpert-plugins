import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { RunnableLambda } from '@langchain/core/runnables'
import { resourceCardId } from '@xpert-ai/contracts'
import { DeliveryEntryCards, pipelineEntryCard } from '../dist/entry-card.js'
import { Tools } from '../dist/tools.js'
import { DeliveryConfiguration } from '../dist/project-configuration.js'
import { BindingRequest } from '../dist/entities.js'
import { bindingValues } from '../dist/binding-values.js'

function fixture() {
  const c = {
    tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(),
    projectId: randomUUID(), conversationId: randomUUID(), threadId: randomUUID(),
    signal: new AbortController().signal,
  }
  const executionId = randomUUID(), requestId = randomUUID()
  const owner = { tenantId: c.tenantId, organizationId: c.organizationId, projectId: c.projectId, requester: c.userId }
  const requirement = { ...owner, id: randomUUID(), requestKey: requestId, brief: 'Deliver the requested change', instance: randomUUID() }
  const pending = { ...owner, id: randomUUID(), requestKey: requestId, brief: requirement.brief, state: 'pending', coordinator: randomUUID() }
  const matches = (value, where) => Object.entries(where).every(([key, expected]) => value?.[key] === expected)
  let launched = false, starts = 0
  const repository = {
    findOneBy: async where => matches(pending, where) ? { ...pending } : null,
    findOneByOrFail: async where => { assert.ok(matches(pending, where)); return { ...pending } },
    update: async (where, patch) => { if (matches(pending, where)) Object.assign(pending, patch) },
  }
  const store = {
    get: async () => requirement,
    readable: async ctx => { assert.equal(ctx.actor.userId, c.userId) },
    cases: { findOneBy: async where => launched && matches(requirement, where) ? requirement : null },
    db: { getRepository: entity => { assert.equal(entity, BindingRequest); return repository } },
    start: async () => { starts++; launched = true; return { caseId: requirement.id, instanceId: requirement.instance } },
  }
  const provider = new DeliveryEntryCards(store)
  const tool = { ...c, xpertId: pending.coordinator, executionId, principal: { id: c.userId } }
  const request = card => ({ key: 'original-message-card', messageId: randomUUID(), executionId, card })
  return { c, executionId, requestId, requirement, pending, store, provider, tool, request, get starts() { return starts } }
}

test('delivery_start emits the committed instance and keeps the current round unpinned', async () => {
  const f = fixture(), events = []
  const tools = new Tools({ store: f.store }, f.provider)
  const run = RunnableLambda.from(() => tools.start({ requestId: f.requestId, requirement: f.requirement.brief }, f.tool))
  const result = await run.invoke({}, { callbacks: [{ handleCustomEvent: (_name, data) => events.push(data) }] })
  assert.equal(result.entryCardSent, true)
  assert.equal(result.instanceId, f.requirement.instance)
  const card = events.find(event => event.type === 'resource_card').data
  assert.deepEqual(card.open, {
    target: 'assistant.project', projectId: f.c.projectId, viewKey: 'platform.project-tasks__timeline',
    parameters: { initialTab: 'pipeline', pipelineInstanceId: result.instanceId },
  })
  const [resolved] = await f.provider.resolveMany(f.c, [f.request(card)])
  assert.equal(resolved.status, 'resolved')
  assert.equal(resourceCardId(resolved.card), resourceCardId(card))
  assert.equal(f.starts, 1)
})

test('a broken card stream cannot turn a committed start into a failed mutation', async t => {
  const f = fixture()
  t.mock.method(f.provider.logger, 'warn', () => {})
  const run = RunnableLambda.from(() => new Tools({ store: f.store }, f.provider).start({ requestId: f.requestId, requirement: f.requirement.brief }, f.tool))
  const result = await run.invoke({}, { callbacks: [{
    raiseError: true,
    awaitHandlers: true,
    handleCustomEvent: async () => { throw Error('test stream disconnected') },
  }] })
  assert.equal(result.instanceId, f.requirement.instance)
  assert.equal(result.entryCardSent, false)
  assert.equal(f.starts, 1)
})

test('confirming the repository changes the original card into the same instance entry without restarting', async () => {
  const f = fixture()
  const card = {
    resource: { namespace: 'software_delivery', type: 'binding-request', id: f.pending.id },
    title: '确认项目交付目标',
    open: { target: 'assistant.project', projectId: f.c.projectId, viewKey: 'platform.project-configuration__configuration', selectionId: f.pending.id },
  }
  const request = f.request(card)
  assert.deepEqual((await f.provider.resolveMany(f.c, [request]))[0].card, card)
  const grant = { id: randomUUID(), revision: 1, connection: 'local', repository: 'team/repo', base: 'main', environment: 'test' }
  const values = bindingValues(grant)
  const config = new DeliveryConfiguration({
    manage: async () => {}, options: async () => [grant], legacyTarget: async () => undefined,
    configuration: async () => values, db: f.store.db,
  }, f.store)
  await config.continue({ projectId: f.c.projectId, actor: { tenantId: f.c.tenantId, organizationId: f.c.organizationId, userId: f.c.userId } }, f.pending.id, values)
  for (let i = 0; i < 3; i++) {
    const [resolved] = await f.provider.resolveMany(f.c, [request])
    assert.equal(resolved.status, 'resolved')
    assert.equal(resourceCardId(resolved.card), resourceCardId(card))
    assert.equal(resolved.card.open.projectId, f.c.projectId)
    assert.equal(resolved.card.open.parameters.pipelineInstanceId, f.requirement.instance)
    assert.equal(resolved.card.open.parameters.pipelineRoundId, undefined)
  }
  assert.equal(f.starts, 1)
})

test('card reads remain scoped to project, owner and resource independently of execution', async () => {
  const f = fixture()
  await f.store.start()
  const card = pipelineEntryCard(f.c.projectId, f.requirement.instance, f.requirement.brief, {
    namespace: 'software_delivery', type: 'pipeline-run', id: f.requirement.id,
  })
  const request = f.request(card)
  for (const item of [
    { c: { ...f.c, projectId: randomUUID() }, request },
    { c: { ...f.c, organizationId: randomUUID() }, request },
    { c: f.c, request: { ...request, card: { ...card, resource: { ...card.resource, namespace: 'other' } } } },
  ]) assert.equal((await f.provider.resolveMany(item.c, [item.request]))[0].status, 'unavailable')
  assert.equal((await f.provider.resolveMany(f.c, [{ ...request, executionId: randomUUID() }]))[0].status, 'resolved')
  f.requirement.requester = randomUUID()
  assert.equal((await f.provider.resolveMany(f.c, [request]))[0].status, 'unavailable')
})
