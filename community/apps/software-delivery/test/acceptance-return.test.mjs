import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { ProjectAccessRuntimeCapability, ProjectPipelineCommandsRuntimeCapability, ProjectPipelinesRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { AcceptanceReturns } from '../dist/acceptance-return.js'
import { AcceptanceReturn } from '../dist/entities.js'
import { Store } from '../dist/store.js'
import { Forge } from '../dist/forge.js'
import { digest } from '../dist/domain.js'
import { Runtime } from '../dist/runtime.js'

function fixture(t) {
  const c = { projectId: randomUUID(), actor: { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() } }
  const r = { id: randomUUID(), requester: c.actor.userId, coordinator: randomUUID(), instance: randomUUID(), feedback: [], brief: 'HTTP regression tests', target: {} }
  const result = { kind: 'review', number: 10, head: 'a'.repeat(40), base: 'a'.repeat(40), verdict: 'pass', summary: 'Original opinion' }
  const w = { id: randomUUID(), caseId: r.id, roundId: randomUUID(), nodeId: randomUUID(), hash: digest(result), result }
  const graph = { roundId: w.roundId, round: { state: 'active', sequence: 1 }, runState: 'active', instance: { revision: 4 }, nodes: [
    { id: w.nodeId, projection: { nodeKey: 'review', state: { lifecycle: 'completed' } } },
    { id: randomUUID(), projection: { nodeKey: 'merge', state: { runtime: 'unknown' } } },
  ] }
  const rows = [], requests = []
  const access = { role: 'manager' }
  const repository = { findOneBy: async (query) => rows.find(row => Object.entries(query).every(([k,v]) => row[k] === v)) ?? null }
  const commands = { nextRound: async (_c, input) => { requests.push(input); graph.roundId = randomUUID(); graph.round.sequence++; } }
  const store = {
    caps: { require: (key) => {
      if (key === ProjectAccessRuntimeCapability) return { assertManage: async () => access }
      if (key === ProjectPipelinesRuntimeCapability) return { graph: async () => graph }
      if (key === ProjectPipelineCommandsRuntimeCapability) return commands
      throw Error('Unexpected capability')
    } },
    work: { findOneByOrFail: async () => w },
    get: async () => structuredClone(r), target: async () => r.target,
    reference: (row) => { assert.equal(row.hash, digest(row.result)); return {} },
    version: Store.prototype.version,
    db: { getRepository: () => repository, transaction: async (fn) => fn({
      findOneOrFail: async () => r,
      create: (_type, values) => values,
      save: async (value) => { if (value.reviewId) rows.push(value) },
    }) },
  }
  const pr = { merged: false, head: { sha: result.head }, base: { sha: result.base } }
  t.mock.method(Forge, 'open', async () => ({ getPR: async () => pr }))
  return { c, r, w, graph, rows, requests, access, store, pr, service: new AcceptanceReturns(store) }
}

test('acceptance return retains the original opinion, same demand and PR, and advances exactly once', async t => {
  const f = fixture(t), reason = 'Add the missing HTTP tests in isolated server processes.'
  const opinion = structuredClone(f.w.result)
  await f.service.request(f.c, f.r.coordinator, f.w.id, reason)
  assert.deepEqual(f.w.result, opinion)
  assert.equal(f.rows.length, 1)
  assert.equal(f.rows[0].requestedBy, f.c.actor.userId)
  assert.equal(f.rows[0].reviewHash, f.w.hash)
  assert.deepEqual(f.r.feedback, [f.rows[0].id])
  assert.equal(f.requests[0].instanceId, f.r.instance)
  assert.equal(f.graph.round.sequence, 2)
  const feedback = await Store.prototype.feedback.call(f.store, f.c, f.r)
  assert.equal(feedback[0].origin, 'acceptance')
  assert.equal(feedback[0].number, 10)
  assert.equal(feedback[0].verdict, 'revise')
  assert.equal(feedback[0].summary, reason)
  await f.service.request(f.c, f.r.coordinator, f.w.id, reason)
  assert.equal(f.requests.length, 1)
  await assert.rejects(() => f.service.request(f.c, f.r.coordinator, f.w.id, 'Different correction'), /acceptance_return_conflict/)
})

for (const [label, mutate] of [
  ['assistant', f => { f.access.role = 'assistant' }],
  ['another requester', f => { f.r.requester = randomUUID() }],
  ['stale round', f => { f.graph.roundId = randomUUID() }],
  ['third review round', f => { f.graph.round.sequence = 3 }],
  ['merged PR', f => { f.pr.merged = true }],
  ['changed head', f => { f.pr.head.sha = 'b'.repeat(40) }],
  ['nonempty candidate', f => { f.w.result.base = 'b'.repeat(40); f.w.hash = digest(f.w.result); f.pr.base.sha = f.w.result.base }],
  ['still running merge', f => { f.graph.nodes[1].projection.state.runtime = 'running' }],
]) test(`acceptance return refuses ${label} without changing the demand`, async t => {
  const f = fixture(t); mutate(f)
  await assert.rejects(() => f.service.request(f.c, f.r.coordinator, f.w.id, 'Add missing HTTP acceptance tests'))
  assert.equal(f.rows.length, 0)
  assert.equal(f.r.feedback.length, 0)
  assert.equal(f.requests.length, 0)
})

test('inspection settles a superseded empty merge without replay and releases the old round', async t => {
  const f = fixture(t)
  const original = { id: randomUUID(), caseId: f.r.id, roundId: f.w.roundId, step: 'merge', result: null }
  f.store.work.findOneBy = async () => original
  f.store.work.findBy = async () => [{ ...f.w, step: 'review' }]
  f.store.current = () => { throw Error('must not require the superseded subject to be current') }
  const result = await new Runtime(f.store).operate({ ...f.c, subjects: [{ objectKey: f.r.id }], work: { operationId: original.id, roundId: original.roundId } }, 'merge', false)
  assert.deepEqual(result, { status: 'failed', receiptKey: original.id, code: 'empty_pr_requires_meaningful_delivery_changes' })
  assert.equal(f.requests.length, 0)
})
