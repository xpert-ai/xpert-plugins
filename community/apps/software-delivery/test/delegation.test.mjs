import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Runtime } from '../dist/runtime.js'
import { Forge } from '../dist/forge.js'

function fixture(t) {
  const taskId = randomUUID(), operationId = randomUUID(), caseId = randomUUID()
  const head = 'a'.repeat(40), base = 'b'.repeat(40)
  const ctx = { projectId: randomUUID(), actor: { tenantId: randomUUID(), organizationId: randomUUID() } }
  const origin = { id: operationId, taskId, caseId, roundId: randomUUID(), step: 'develop', executor: randomUUID(), conversation: randomUUID() }
  const work = { ...origin, id: randomUUID(), conversation: randomUUID() }
  const receipt = { caseId, operationId, number: 7, head, tests: { exitCode: 0, summary: 'npm test and npm run build passed', context: 'delivery/self-test/' + operationId } }
  let valid = true, saved
  const task = { projectId: ctx.projectId, conversationId: origin.conversation, artifacts: [{ artifactId: randomUUID(), versionId: randomUUID() }] }
  const store = {
    current: async () => ({ id: caseId }),
    begin: async () => work,
    reference: row => ({ key: row.id, result: row.result }),
    tool: async () => ({ ctx, r: { id: caseId }, w: work }),
    work: { findOneBy: async query => [origin, work].find(row => row.id === query.id), findBy: async () => [origin, work] },
    caps: { require: () => ({
      readCandidate: async () => task,
      readArtifactVersion: async () => ({ artifact: { projectId: ctx.projectId, ...ctx.actor }, fileName: 'pr-receipt.json', buffer: Buffer.from(JSON.stringify(receipt)) }),
    }) },
    feedback: async () => [],
    seal: async (_ctx, _work, value) => { saved = value; _work.result = value; return value },
  }
  t.mock.method(Forge, 'open', async () => ({
    getPR: async () => ({ head: { sha: head }, base: { sha: base }, user: { login: 'developer' } }),
    check: async (sha, context, user) => valid && sha === head && context === receipt.tests.context && user === 'developer',
  }))
  return { runtime: new Runtime(store), ctx, taskId, receipt, task, work, origin, saved: () => saved, invalidate: () => { valid = false } }
}

test('collection hands off a settled Project Task without another model submission or execution', async t => {
  const f = fixture(t)
  const first = await f.runtime.collect(f.ctx, 'develop')
  assert.equal(first.result.result.head, f.receipt.head)
  assert.equal(first.result.result.number, f.receipt.number)
  assert.equal(first.result.result.taskId, f.taskId)
  f.task.artifacts = []
  assert.deepEqual(await f.runtime.collect(f.ctx, 'develop'), first)
})

test('collection refuses ambiguous tasks, mismatched rounds and unverified self-tests', async t => {
  const f = fixture(t)
  f.work.taskId = randomUUID()
  await assert.rejects(f.runtime.collect(f.ctx, 'develop'), /ambiguous_development_task/)
  f.work.taskId = f.taskId
  f.receipt.operationId = randomUUID()
  await assert.rejects(f.runtime.collect(f.ctx, 'develop'), /receipt_operation_mismatch/)
  f.receipt.operationId = f.origin.id
  f.invalidate()
  await assert.rejects(f.runtime.collect(f.ctx, 'develop'), /computer_self_test_on_current_pr_required/)
  assert.equal(f.saved(), undefined)
})

test('collection cannot manufacture a missing task or an independent review', async t => {
  const f = fixture(t)
  f.origin.taskId = null; f.work.taskId = null
  assert.equal(await f.runtime.collect(f.ctx, 'develop'), null)
  assert.equal(await f.runtime.collect(f.ctx, 'review'), null)
  assert.equal(f.saved(), undefined)
})

test('CLI candidate carries verified self-test evidence and survives same-round conversation recovery', async t => {
  const f = fixture(t)
  await f.runtime.submitTask({}, f.taskId)
  assert.equal(f.saved().selfTestContext, f.receipt.tests.context)
  assert.equal(f.saved().taskId, f.taskId)
  assert.equal(f.saved().head, f.receipt.head)
  f.task.conversationId = f.work.conversation
  await f.runtime.submitTask({}, f.taskId)
  assert.equal(f.saved().selfTestContext, f.receipt.tests.context)
  f.task.conversationId = randomUUID()
  await assert.rejects(f.runtime.submitTask({}, f.taskId), /receipt_operation_mismatch/)
})

test('a successful CLI report cannot replace the PR self-test status', async t => {
  const f = fixture(t)
  f.invalidate()
  await assert.rejects(f.runtime.submitTask({}, f.taskId), /computer_self_test_on_current_pr_required/)
  assert.equal(f.saved(), undefined)
})

test('foreign operation, task and test context cannot enter review', async t => {
  const f = fixture(t)
  f.origin.taskId = randomUUID()
  await assert.rejects(f.runtime.submitTask({}, f.taskId), /receipt_operation_mismatch/)
  f.origin.taskId = f.taskId
  f.receipt.tests.context = 'delivery/self-test/' + randomUUID()
  await assert.rejects(f.runtime.submitTask({}, f.taskId), /receipt_test_context_mismatch/)
  f.receipt.operationId = randomUUID()
  await assert.rejects(f.runtime.submitTask({}, f.taskId), /receipt_operation_mismatch/)
})

test('task binding reuses the registered task and rejects tasks from another round', async () => {
  const taskId = randomUUID(), other = randomUUID(), id = randomUUID(), roundId = randomUUID(), executor = randomUUID()
  const w = { id, caseId: randomUUID(), roundId, step: 'develop', executor }
  let rows = [], bound
  const repository = {
    findBy: async query => query.taskId ? rows.filter(row => row.taskId === query.taskId) : rows.filter(row => row.roundId === query.roundId),
    update: async (_query, patch) => { bound = patch.taskId; rows.push({ ...w, ...patch }) },
    findOneOrFail: async () => ({}),
  }
  const store = {
    tool: async () => ({ ctx: { projectId: randomUUID(), actor: { tenantId: randomUUID(), organizationId: randomUUID() } }, r: { id: w.caseId }, w }),
    caps: { require: () => ({ graph: async () => ({ tasks: [taskId, other].map(id => ({ id, kind: 'task', controlKind: 'ordinary', assigneeXpertId: executor })) }) }) },
    db: { transaction: fn => fn({ getRepository: () => repository }) },
  }
  const runtime = new Runtime(store)
  assert.equal((await runtime.bindTask({}, taskId)).taskId, taskId)
  assert.equal((await runtime.bindTask({}, other)).taskId, taskId)
  assert.equal(bound, taskId)
  rows = [{ ...w, roundId: randomUUID(), taskId }]
  await assert.rejects(runtime.bindTask({}, taskId), /task_already_bound/)
})

test('native dispatch defines the CLI boundary without executable text to transcribe', async () => {
  const { Tools } = await import('../dist/tools.js')
  const middleware = new Tools({}).getMiddlewareExtensions('delivery_developer')
  const request = { toolCall: { id: 'dispatch', name: 'project_dispatch_task', args: {
    taskId: randomUUID(), bindingId: randomUUID(), expectedRevision: 2,
    instructions: 'Use the specified repository, branch, operation and project file path.',
    purpose: { type: 'implementation' }, delivery: { mode: 'files', paths: ['delivery/pr-receipt.json'] },
  } } }
  const result = await middleware.wrapToolCall(request, async r => r)
  assert.deepEqual({ ...result.toolCall.args, instructions: request.toolCall.args.instructions }, request.toolCall.args)
  assert.match(result.toolCall.args.instructions, /you are Codex CLI running inside the project Computer/)
  assert.match(result.toolCall.args.instructions, /Do not rewrite or transcribe the script/)
  assert.ok(result.toolCall.args.instructions.length < 1500)
  const other = { toolCall: { ...request.toolCall, name: 'project_recover_task_delivery' } }
  assert.equal(await middleware.wrapToolCall(other, async r => r), other)
  let dispatched = false
  const tooLong = await middleware.wrapToolCall({ toolCall: { ...request.toolCall, args: { ...request.toolCall.args, instructions: 'x'.repeat(16000) } } }, async () => { dispatched = true })
  assert.equal(dispatched, false)
  assert.equal(tooLong.status, 'error')
})

test('project submitter uses authorized create-only writes, reuses exact bytes and rejects tampering', async () => {
  const { stageSubmitter, submitter, submitterHash } = await import('../dist/submitter.js')
  const { ConflictException, ForbiddenException } = await import('@nestjs/common')
  const scope = { actor: { userId: randomUUID(), tenantId: randomUUID(), organizationId: randomUUID() }, projectId: randomUUID() }
  const caseId = randomUUID()
  let file, path, reads = 0, denied = false
  const files = {
    mkdir: async input => { assert.deepEqual(input.actor, scope.actor); assert.equal(input.projectId, scope.projectId) },
    write: async input => {
      assert.deepEqual(input.actor, scope.actor); assert.equal(input.projectId, scope.projectId)
      assert.equal(input.expectedHash, null)
      if (denied) throw new ForbiddenException()
      if (file) throw new ConflictException()
      file = input.buffer; path = input.path
      return { sha256: submitterHash }
    },
    read: async input => { reads++; assert.equal(input.path, path); return { buffer: file, sha256: submitterHash } },
  }
  const first = await stageSubmitter(files, scope, caseId)
  assert.equal(first.path, path); assert.ok(path.startsWith('delivery/' + caseId + '/'))
  assert.equal(file.toString(), submitter); assert.equal(first.sha256, submitterHash)
  assert.deepEqual(await stageSubmitter(files, scope, caseId), first)
  file = Buffer.from('changed executable')
  await assert.rejects(stageSubmitter(files, scope, caseId), /delivery_submitter_changed/)
  assert.equal(file.toString(), 'changed executable')
  const priorReads = reads; denied = true
  await assert.rejects(stageSubmitter(files, scope, caseId), /Forbidden/)
  assert.equal(reads, priorReads)
})
