import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { projectPipelinePolicyReceiptSchema } from '@xpert-ai/contracts'
import {
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
} from '@xpert-ai/plugin-sdk'
import { adapters } from '../dist/adapters.js'
import { Store } from '../dist/store.js'
import { digest, ref } from '../dist/domain.js'

const policy = (name, store) =>
  new (adapters.find((a) => a.name === 'Delivery_' + name))(store)
test('native policy receipts route by sealed review rounds, including a third-round pass', async () => {
  for (const round of [1, 2, 3]) {
    for (const verdict of ['revise', 'pass']) {
      const store = {
        current: async () => ({ feedback: Array(round - 1).fill('a') }),
        read: async () => ({
          kind: 'review',
          number: 1,
          head: 'a'.repeat(40),
          base: 'b'.repeat(40),
          verdict,
          summary: 'checked',
        }),
      }
      const evidence = {
        resolverRef: ref('evidence'),
        schemaRef: ref('result'),
        objectKey: randomUUID(),
        version: 'hash',
        digest: 'a'.repeat(64),
        producerOperationId: randomUUID(),
      }
      const c = { inputs: { proposal: { kind: 'evidence', value: evidence } } }
      const entry = projectPipelinePolicyReceiptSchema.parse(
        await policy('entry', store).evaluate(c)
      )
      assert.equal(entry.outcome, round === 1 ? 'initial' : 'repair')
      const result = projectPipelinePolicyReceiptSchema.parse(
        await policy('review_route', store).evaluate(c)
      )
      assert.equal(
        result.outcome,
        verdict === 'pass' ? 'pass' : round === 3 ? 'limit' : 'revise'
      )
    }
  }
})
test('recover subject advance across lost acknowledgement without consuming another round', async () => {
  const r = {
    id: randomUUID(),
    instance: randomUUID(),
    brief: 'deliver',
    target: {},
    requester: randomUUID(),
    developer: randomUUID(),
    reviewer: randomUUID(),
    feedback: [],
  }
  const roundId = randomUUID(),
    nextId = randomUUID()
  const result = {
    kind: 'review',
    number: 1,
    head: 'c'.repeat(40),
    base: 'd'.repeat(40),
    verdict: 'revise',
    summary: 'regression',
  }
  const previous = { id: randomUUID(), result, hash: digest(result) }
  let graph = {
    roundId,
    round: { state: 'active' },
    runState: 'active',
    instance: { revision: 1 },
  }
  const commands = []
  const manager = {
    findOneOrFail: async () => r,
    save: async () => {},
  }
  const store = Object.create(Store.prototype)
  Object.defineProperties(store, {
    db: { value: { transaction: async (f) => f(manager) } },
    work: { value: { findOneByOrFail: async () => previous } },
    caps: {
      value: {
        require: (cap) => {
          if (cap === ProjectPipelinesRuntimeCapability)
            return { graph: async () => graph }
          assert.equal(cap, ProjectPipelineCommandsRuntimeCapability)
          return {
            nextRound: async (c, input) => {
              commands.push(input.requestId)
              if (commands.length === 1) throw Error('transport interrupted')
              graph = { ...graph, roundId: nextId }
            },
          }
        },
      },
    },
  })
  store.get = async () => r
  store.target = async () => r.target
  const id = randomUUID()
  store.begin = async () => ({ id })
  store.seal = async () => store.reference(previous)
  const c = {
    projectId: randomUUID(),
    actor: { tenantId: randomUUID(), organizationId: randomUUID() },
    subjects: [store.version(r)],
    work: { roundId },
    inputs: {
      proposal: { kind: 'evidence', value: store.reference(previous) },
    },
  }
  await assert.rejects(store.advance(c), /transport interrupted/)
  assert.equal(store.version(r).version, '2')
  assert.equal((await store.advance(c)).status, 'succeeded')
  assert.equal((await store.advance(c)).status, 'succeeded')
  assert.deepEqual(commands, [previous.id, previous.id])
  assert.deepEqual(r.feedback, [previous.id])
  await assert.rejects(
    store.advance({ ...c, subjects: [{ ...c.subjects[0], version: '3' }] }),
    /review_round_limit/
  )
})

test('a technical reviewer retry reuses the opinion on the same PR snapshot', async (t) => {
  const { Runtime } = await import('../dist/runtime.js')
  const { Forge } = await import('../dist/forge.js')
  const actor = randomUUID(),
    caseId = randomUUID(),
    roundId = randomUUID()
  const p = {
    kind: 'candidate',
    number: 4,
    head: 'a'.repeat(40),
    base: 'b'.repeat(40),
    testSummary: 'suite passed',
    summary: 'candidate',
  }
  const r = {
    kind: 'review',
    number: p.number,
    head: p.head,
    base: p.base,
    verdict: 'revise',
    summary: 'missing input case',
    rounds: [
      {
        round: 1,
        head: p.head,
        verdict: 'revise',
        summary: 'missing input case',
      },
    ],
  }
  const old = { id: randomUUID(), step: 'review', result: r, hash: digest(r) }
  const w = { id: randomUUID(), roundId, caseId, step: 'review' }
  const ctx = {
    projectId: randomUUID(),
    actor: { organizationId: randomUUID(), tenantId: randomUUID() },
    executor: { xpertId: actor },
  }
  let recovered = 0
  t.mock.method(Forge, 'open', async () => ({
    snapshot: async (id, n, head, base) => {
      assert.deepEqual([id, n, head, base], [caseId, p.number, p.head, p.base])
      return 'fixed diff'
    },
  }))
  const run = new Runtime({
    current: async () => ({
      id: caseId,
      reviewer: actor,
      target: {},
      feedback: [],
    }),
    begin: async () => w,
    previous: async (_c, _w, step) => {
      assert.equal(step, 'develop')
      return p
    },
    work: {
      findBy: async (where) => {
        assert.equal(where.roundId, roundId)
        return [old]
      },
    },
    reference: Store.prototype.reference,
    sealOpinion: async (_c, operation, result) => {
      assert.equal(operation, w)
      assert.deepEqual(result, r)
      recovered++
    },
  })
  assert.match((await run.prepare(ctx, 'review')).prompt, /has been recovered/)
  assert.equal(recovered, 1)
})

test('repair instructions pin the rejected PR, its branch and the reviewer feedback', async (t) => {
  const { Runtime } = await import('../dist/runtime.js')
  const { Forge } = await import('../dist/forge.js')
  t.mock.method(Forge, 'open', async () => ({
    getPR: async () => ({ head: { sha: 'c'.repeat(40) } }),
    includesCommit: async () => false,
  }))
  const actor = randomUUID(),
    caseId = randomUUID(),
    head = 'd'.repeat(40)
  const ctx = {
    projectId: randomUUID(),
    actor: { organizationId: randomUUID(), tenantId: randomUUID() },
    executor: { xpertId: actor },
  }
  const run = new Runtime({
    current: async () => ({
      id: caseId,
      developer: actor,
      target: { cloneUrl: 'http://localhost/repo.git', base: 'main' },
      brief: 'Update policy',
    }),
    begin: async () => ({
      id: randomUUID(),
      roundId: randomUUID(),
      caseId,
      step: 'develop',
    }),
    work: { findBy: async () => [] },
    caps: { require: () => ({ mkdir: async () => {}, write: async () => ({ sha256: (await import('../dist/submitter.js')).submitterHash }) }) },
    feedback: async () => [
      { number: 7, head, summary: 'Require at least one reviewer' },
    ],
  })
  const { prompt } = await run.prepare(ctx, 'develop')
  for (const value of [
    'PR #7',
    'git merge --no-edit ' + head,
    'origin/delivery/' + caseId,
    'merge-base --is-ancestor ' + head + ' HEAD',
    'Require at least one reviewer',
  ])
    assert.ok(prompt.includes(value))
  assert.ok(!prompt.includes('For initial development,'))
})

test('manual intake exposes only the unified start tool, even when the suite installs worker collaborators', async () => {
  const { Tools } = await import('../dist/tools.js')
  const tools = new Tools({})
  const extensions = tools.getMiddlewareExtensions('delivery_coordinator')
  const request = {
    tools: [
      { name: 'delivery_start' },
      { name: 'delivery_resume_start' },
      { name: 'reviewer-slug' },
      { name: 'developer-slug' },
    ],
  }
  const filtered = await extensions.wrapModelCall(
    request,
    async (value) => value
  )
  assert.deepEqual(filtered.tools, [{ name: 'delivery_start' }])
  const developer = tools.getMiddlewareExtensions('delivery_developer')
  const delegated = await developer.wrapModelCall({ tools: [
    { name: 'sandbox_shell' }, { name: 'project_dispatch_task' }, { name: 'delivery_submit_pr' },
  ] }, async request => request.tools)
  assert.deepEqual(delegated.map(tool => tool.name), ['project_dispatch_task', 'delivery_submit_pr'])
})
