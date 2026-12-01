import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Forge } from '../dist/forge.js'
import { Runtime } from '../dist/runtime.js'
import { digest } from '../dist/domain.js'
test('rework requires the previous reviewed commit to remain in the same PR history', async () => {
  const earlier = 'a'.repeat(40),
    current = 'b'.repeat(40)
  const forge = new Forge({}, '')
  const run = new Runtime({})
  let missing = 1
  forge.call = async (path) => {
    assert.equal(path, 'compare/' + current + '...' + earlier)
    return JSON.stringify({ total_commits: missing })
  }
  const prior = { number: 8, head: earlier }
  await assert.rejects(
    run.checkRevision(forge, 8, current, prior),
    /prior_reviewed_commit_must_be_an_ancestor/
  )
  await assert.rejects(
    run.checkRevision(forge, 9, current, prior),
    /new_revision_of_same_pr_required/
  )
  missing = 0
  await run.checkRevision(forge, 8, current, prior)
})
test('review prompt can inspect unchanged definitions in small files at the pinned SHA', async () => {
  const head = 'a'.repeat(40),
    base = 'b'.repeat(40),
    forge = new Forge({}, '')
  forge.getPR = async () => ({ head: { sha: head }, base: { sha: base } })
  const diff =
    'diff --git a/server.mjs b/server.mjs\n+++ b/server.mjs\n+validate(value)'
  forge.call = async (path) => {
    if (path === 'pulls/8.diff') return diff
    assert.equal(path, 'raw/server.mjs?ref=' + head)
    return 'function validate(value) { return value.length === 40 }'
  }
  assert.equal(await forge.snapshot('case', 8, head, base), diff)
  assert.match(
    await forge.snapshot('case', 8, head, base, true),
    /function validate/
  )
})
test('recover a submitted PR after a failed final reply without creating another candidate', async (t) => {
  const head = 'a'.repeat(40),
    base = 'b'.repeat(40),
    dev = randomUUID(),
    caseId = randomUUID()
  const ctx = {
    projectId: randomUUID(),
    actor: { tenantId: randomUUID(), organizationId: randomUUID() },
    executor: { xpertId: dev },
  }
  const work = { id: randomUUID(), roundId: randomUUID() }
  const candidate = {
    kind: 'candidate',
    number: 7,
    head,
    base,
    selfTestContext: 'delivery/self-test/' + randomUUID(),
    testSummary: 'tests passed',
    summary: 'PR 7',
  }
  let sealed,
    current = head
  const f = {
    getPR: async (id, n) => {
      assert.equal(id, caseId)
      assert.equal(n, 7)
      return {
        head: { sha: current },
        base: { sha: base },
        user: { login: 'developer' },
      }
    },
    check: async (h, k, u) =>
      h === head && k === candidate.selfTestContext && u === 'developer',
  }
  t.mock.method(Forge, 'open', async () => f)
  const store = {
    current: async () => ({ id: caseId, developer: dev }),
    begin: async () => work,
    work: {
      findBy: async () => [{ result: candidate, hash: digest(candidate) }],
    },
    reference: (row) => assert.equal(row.hash, digest(row.result)),
    seal: async (_ctx, _op, val) => {
      sealed = val
    },
  }
  const run = new Runtime(store)
  assert.match((await run.prepare(ctx, 'develop1')).prompt, /PR #7/)
  assert.deepEqual(sealed, candidate)
  current = 'c'.repeat(40)
  await assert.rejects(
    run.prepare(ctx, 'develop1'),
    /recorded_candidate_changed/
  )
})
