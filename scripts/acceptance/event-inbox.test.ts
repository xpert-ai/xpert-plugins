import { readFile } from 'node:fs/promises'
import { DataSource } from '../../xpertai/apps/code-review/tests/automation-db.fixture.js'
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { setup, domainDatabase, captureViewReceipt, larkFixture, lark } from './event-inbox.fixture.js'
import './channel-cross-run.cases.js'
import { ReviewEventSource } from '../../xpertai/apps/code-review/src/review-event-source.js'
import { Review } from '../../xpertai/apps/code-review/src/entity.js'
import { WorkflowDiagnosis } from '../../xpertai/apps/code-review/src/workflow-entity.js'
import { parsePullUrl } from '../../xpertai/apps/code-review/src/domain.js'
import { ReviewDelivery } from '../../xpertai/apps/code-review/src/automation-entities.js'

test('Code Review: signed delivery, shared receipt, recovered review run, per-binding rollback', async (t) => {
  const f = await setup(t, 'code_review.github')
  const source = new ReviewEventSource(f.repositories, f.inbox(), f.viewReviews)
  f.p.executionUserId = f.ctx.userId
  f.p.settings.eventInboxShadow = true
  await f.records.save(f.p)
  await source.configure(f.ctx, true)
  const data = {
    action: 'opened',
    installation: { id: 1 },
    repository: { id: 2, name: 'repo', owner: { login: 'fixture' } },
    pull_request: {
      number: 1,
      title: 'Inbox acceptance',
      state: 'open',
      draft: false,
      head: { sha: 'a'.repeat(40) },
      base: { ref: 'main' },
      user: { login: 'fixture', type: 'User' }
    }
  }
  const body = Buffer.from(JSON.stringify(data))
  const signature = 'sha256=' + createHmac('sha256', f.application.webhookSecret!).update(body).digest('hex')
  const id = randomUUID()
  await Promise.all([1, 2].map(() => f.inbox().accept(body, signature, id, 'pull_request')))
  await f.drainInbox(f.p)
  assert.equal(await f.runs.count(), 0)
  await source.configure(f.ctx, false)
  // An old queued job and rolled-back capture cannot take an in-flight host delivery.
  const legacyAtCut = randomUUID()
  await f.inbox().accept(body, signature, legacyAtCut, 'pull_request')
  assert.equal(
    (await f.db.getRepository(ReviewDelivery).findOneByOrFail({ deliveryId: legacyAtCut })).status,
    'received'
  )
  await source.drain(f.ctx, f.publish(source), 32)
  const [row] = await f.hostDb.query('SELECT event,id FROM agent_event_inbox WHERE binding=$1', [f.binding.id])
  assert.equal((await f.store.publish(f.binding, source, row.event)).receiptId, row.id)
  assert.equal(
    (
      await f.store.publish(f.binding, source, {
        ...row.event,
        fact: { ...row.event.fact, revision: 'bad' }
      })
    ).code,
    'identity_conflict'
  )
  const decision = await f.consume(source, 'handled')
  const projection = await source.describe(f.ctx, row.event, decision, { includeConversation: true })
  assert.match(projection!.title, /Inbox acceptance/)
  assert.equal(projection!.result.action.zh_Hans, '查看评审运行')
  assert.equal((await source.searchTitles(f.ctx, 'Inbox acceptance'))[0].result.key, decision.resultRef.key)
  assert.equal(projection?.conversation, undefined)
  const reviewConversation = randomUUID()
  const pullUrl = 'https://github.com/fixture/repo/pull/1'
  const review = await f.db
    .getRepository(Review)
    .save({
      tenantId: f.ctx.tenantId,
      organizationId: f.ctx.organizationId,
      userId: f.ctx.userId,
      assistantId: f.ctx.xpertId,
      automationRunId: decision.resultRef.key,
      conversationId: reviewConversation,
      ref: parsePullUrl(pullUrl),
      snapshot: {
        title: 'Inbox acceptance',
        body: null,
        url: pullUrl,
        state: 'open',
        author: 'fixture',
        baseSha: 'b'.repeat(40),
        headSha: 'a'.repeat(40),
        files: [],
        comments: [],
        warnings: [],
        fetchedAt: new Date().toISOString()
      },
      summary: 'Verified review result',
      status: 'reviewed'
    })
  await f.runs.update(decision.resultRef.key, { reviewId: review.id })
  assert.equal((await source.describe(f.ctx, row.event, decision))?.conversation, undefined)
  const completed = await source.describe(f.ctx, row.event, decision, { includeConversation: true })
  assert.deepEqual(completed?.conversation, { conversationId: reviewConversation })
  assert.equal(completed?.result.action.zh_Hans, '打开评审')
  assert(completed?.result.fields.some((field) => field.value === review.summary))
  await captureViewReceipt(f, source, 'handled', 'github')
  const alternate = randomUUID()
  await f.records.update(f.p.id, { responsibleUserId: alternate })
  assert.equal(await source.describe({ ...f.ctx, userId: alternate }, row.event, decision, { includeConversation: true }), null)
  assert.deepEqual(await source.searchTitles({ ...f.ctx, userId: alternate }, 'Inbox acceptance'), [])

  assert.equal(source.eventTypes.find((d) => d.type === row.event.type)?.display.category.key, 'github')
  assert.equal(await f.runs.count(), 1)
  assert.equal(
    decision.resultRef.key,
    (await f.db.getRepository(ReviewDelivery).findOneByOrFail({ deliveryId: id })).runId
  )
  await f.drainInbox(f.p)
  const legacyDecision = (await f.db.getRepository(ReviewDelivery).findOneByOrFail({ deliveryId: legacyAtCut })).shadow
  assert.equal(legacyDecision?.comparison, 'matched')
  assert.equal(legacyDecision?.operationKey, decision.operationKey)
  assert.deepEqual(legacyDecision?.subject, row.event.subject)
  assert.equal(await f.runs.count(), 1)
  await source.configure({ ...f.ctx, bindingRevision: 2 }, false)
  await f.inbox().accept(body, signature, id, 'pull_request')
  const legacy = randomUUID()
  await f.inbox().accept(body, signature, legacy, 'pull_request')
  assert.equal((await f.db.getRepository(ReviewDelivery).findOneByOrFail({ deliveryId: legacy })).status, 'received')
  assert.equal((await f.hostDb.query('SELECT id FROM agent_event_inbox WHERE binding=$1', [f.binding.id])).length, 1)
})

test('Code Review: failed workflow and skipped workflow match legacy shadows; changed policy is recorded', async (t) => {
  const f = await setup(t, 'code_review.github')
  const source = new ReviewEventSource(f.repositories, f.inbox(), f.viewReviews)
  f.p.settings = {
    ...f.p.settings,
    eventInboxShadow: true,
    onWorkflowFailure: true
  }
  await f.records.save(f.p)
  const inbox = f.inbox()
  const send = async (runId: number, conclusion: string) => {
    const body = Buffer.from(
      JSON.stringify({
        action: 'completed',
        installation: { id: 1 },
        repository: { id: 2 },
        workflow_run: {
          id: runId,
          run_attempt: 1,
          head_sha: 'b'.repeat(40),
          head_branch: 'main',
          name: 'CI',
          conclusion,
          status: 'completed',
          html_url: 'https://github.com/fixture/repo/actions/runs/' + runId
        }
      })
    )
    const signature = 'sha256=' + createHmac('sha256', f.application.webhookSecret!).update(body).digest('hex')
    const id = randomUUID()
    await inbox.accept(body, signature, id, 'workflow_run')
    await inbox.accept(body, signature, id, 'workflow_run')
    return id
  }
  const deliveries = f.db.getRepository(ReviewDelivery)
  const failure = await send(101, 'failure'),
    skipped = await send(102, 'success')
  await f.drainInbox(f.p)
  const original = await deliveries.findOneByOrFail({ deliveryId: failure })
  const skippedRow = await deliveries.findOneByOrFail({ deliveryId: skipped })
  assert.equal(original.shadow?.comparison, 'matched')
  assert.equal(skippedRow.shadow?.comparison, 'matched')
  assert.equal(skippedRow.shadow?.reason, 'trigger_disabled')
  assert.equal((await f.hostDb.query('SELECT id FROM agent_event_inbox WHERE binding=$1', [f.binding.id])).length, 0)
  await source.configure(f.ctx, true)
  await send(101, 'failure')
  await source.drain(f.ctx, f.publish(source), 8)
  const result = await f.consume(source, 'handled')
  assert.equal(result.resultRef.kind, 'workflow-diagnosis')
  assert.equal(result.operationKey, original.shadow?.operationKey)
  assert.equal(result.resultRef.key, original.runId)
  const diagnosisConversation = randomUUID()
  await f.db.getRepository(WorkflowDiagnosis).update(result.resultRef.key, { conversationId: diagnosisConversation })
  const [receipt] = await f.hostDb.query('SELECT event FROM agent_event_inbox WHERE binding=$1', [f.binding.id])
  const projection = await source.describe(f.ctx, receipt.event, result, { includeConversation: true })
  assert.deepEqual(projection?.conversation, { conversationId: diagnosisConversation })
  await source.configure(f.ctx, false)
  const pending = await send(103, 'failure')
  f.p.executionRevision++
  await f.records.save(f.p)
  await f.drainInbox(f.p)
  assert.equal((await deliveries.findOneByOrFail({ deliveryId: pending })).shadow?.comparison, 'binding_changed')
})

test('Lark: serialized dispatch can arrive on another instance after enqueue acknowledgement, with competing and replayed jobs', async (t) => {
  const { f, db, source, ingress, integration, msg, conversation, cards, LarkEventDispatch } = await larkFixture(t)
  const { submitLarkEventHandoff } = await import(lark + 'handoff/lark-event-dispatch-context.js')
  const replica = await new DataSource(db.options).initialize()
  t.after(() => replica.destroy())
  const store = db.getRepository(LarkEventDispatch)
  const scope = { ...f.ctx, integrationId: integration.id, chatId: 'chat', scopeKey: 'chat' }
  let job: string
  conversation.handleMessage = async (_message, ctx) => { job = JSON.stringify(ctx.eventDispatchRefs) }
  async function enqueue(messageId: string) {
    await ingress.capture(integration, 'message', { ...msg, message: { ...msg.message, message_id: messageId } })
    await source.drain(f.ctx, f.publish(source), 32)
    const receipt = await f.consume(source, 'handled')
    await source.drain(f.ctx, f.publish(source), 32)
    const intent = await store.findOneByOrFail({ id: receipt.resultRef.key })
    assert.equal(intent.state, 'submitted')
    assert.equal(intent.handoffRunId, null)
    const refs = JSON.parse(job)
    assert.deepEqual(refs, [{ id: intent.id, binding: intent.binding, revision: intent.revision, xpertId: f.ctx.xpertId, ownerId: f.ctx.userId }])
    return refs
  }

  const refs = await enqueue('private-message')
  const conversationId = randomUUID()
  let sends = 0
  const send = async (runId: string) => {
    sends++
    assert.equal(runId, 'lark-chat-event-' + refs[0].id)
    return conversationId
  }
  await assert.rejects(submitLarkEventHandoff(replica.manager, refs, { ...scope, xpertId: randomUUID() }, cards, send), /scope_changed/)
  await assert.rejects(submitLarkEventHandoff(replica.manager, [{ ...refs[0], ownerId: randomUUID() }], scope, cards, send), /scope_changed/)
  await assert.rejects(submitLarkEventHandoff(db.manager, refs, scope, cards, async () => {
    throw new Error('temporary error preparing the message')
  }), /temporary error/)
  assert.equal((await store.findOneByOrFail({ id: refs[0].id })).handoffRunId, null)
  // Leave the first worker inside its external send while another connection retries the same job.
  let release!: () => void, started!: () => void
  const sending = new Promise<void>((resolve) => { started = resolve })
  const ack = new Promise<void>((resolve) => { release = resolve })
  const work = submitLarkEventHandoff(db.manager, refs, scope, cards, async (runId: string, beforeSend: () => Promise<void>) => {
    await beforeSend()
    started()
    await ack
    return send(runId)
  })
  try {
    await Promise.race([sending, work.then(() => { throw new Error('worker did not claim the job') })])
    await submitLarkEventHandoff(replica.manager, refs, scope, cards, send)
    assert.equal(sends, 0)
  } finally {
    release()
    await work
  }
  await submitLarkEventHandoff(replica.manager, refs, scope, cards, send)
  assert.equal(sends, 1)
  assert.equal((await store.findOneByOrFail({ id: refs[0].id })).conversationId, conversationId)

  const uncertain = await enqueue('acknowledgement-lost')
  let attempts = 0
  const lostAck = async (_runId: string, beforeSend: () => Promise<void>) => {
    await beforeSend()
    attempts++
    throw new Error('acknowledgement lost after send')
  }
  await assert.rejects(submitLarkEventHandoff(db.manager, uncertain, scope, cards, lostAck), /acknowledgement lost/)
  await assert.rejects(submitLarkEventHandoff(replica.manager, uncertain, scope, cards, lostAck), /outcome_unknown/)
  assert.equal(attempts, 1)
  assert.equal((await store.findOneByOrFail({ id: uncertain[0].id })).state, 'outcome_unknown')

  const stale = await enqueue('binding-changed-in-queue')
  await source.configure({ ...f.ctx, bindingRevision: f.ctx.bindingRevision + 1 }, false)
  await assert.rejects(submitLarkEventHandoff(replica.manager, stale, scope, cards, send), /scope_changed/)
  assert.equal(sends, 1)
})

test('Lark: duplicate callback, message intent, authorized and competing card actions', async (t) => {
  const { f, db, source, ingress, integration, msg, click, conversation, submitted, dispatchedTo, LarkEventDispatch, LarkEventFact, LarkMessageLogEntity } = await larkFixture(t)
  const { LarkChannelStrategy } = await import(lark + 'lark-channel.strategy.js')
  const { LarkHooksController } = await import(lark + 'lark.controller.js')
  const { LarkCapabilityService } = await import(lark + 'lark-capability.service.js')
  const webhookIntegration = {
    ...integration,
    options: { verificationToken: 'fixture-only' }
  }
  const plugin = {
    resolve: () => ({ read: async () => webhookIntegration })
  }
  const webhook = new LarkHooksController(
    conversation,
    undefined,
    undefined,
    plugin,
    new LarkChannelStrategy(plugin, new LarkCapabilityService(), ingress)
  )
  const receive = async (body: unknown) => {
    let ack: unknown
    const res = {
      status: () => res,
      json: (v: unknown) => {
        ack = v
      }
    }
    await webhook.webhook(
      integration.id,
      {
        headers: {},
        body,
        user: { id: f.ctx.userId, tenantId: f.ctx.tenantId }
      },
      res
    )
    return ack
  }
  assert.deepEqual(
    await receive({
      type: 'url_verification',
      token: 'fixture-only',
      challenge: 'p0'
    }),
    {
      challenge: 'p0'
    }
  )
  assert.equal(await db.getRepository(LarkEventFact).count(), 0)
  const envelope = {
    schema: '2.0',
    header: {
      event_id: 'delivery-1',
      event_type: 'im.message.receive_v1',
      token: 'fixture-only'
    },
    event: msg
  }
  await db.query(
    "CREATE FUNCTION reject_test_fact() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'capture unavailable'; END $$"
  )
  await db.query(
    'CREATE TRIGGER test_failure BEFORE INSERT ON plugin_lark_event_fact FOR EACH ROW EXECUTE FUNCTION reject_test_fact()'
  )
  await assert.rejects(receive(envelope))
  assert.equal(await db.getRepository(LarkEventFact).count(), 0)
  await db.query('DROP TRIGGER test_failure ON plugin_lark_event_fact')
  // The HTTPS callback and the WebSocket dispatcher see the same immutable source message.
  await receive(envelope)
  await ingress.capture(integration, 'message', msg)
  await ingress.capture(integration, 'card', click, 'click-1')
  await ingress.capture(integration, 'card', { ...click, operator: { open_id: 'other', union_id: 'union-other' } }, 'click-2')
  await source.drain(f.ctx, f.publish(source), 32)
  await f.consume(source, 'handled')
  await f.consume(source, 'handled')
  assert.equal((await f.consume(source, 'blocked')).reasonCode, 'card_access_changed')
  await captureViewReceipt(f, source, 'blocked', 'lark')
  const kinds = await f.hostDb.query(
    "SELECT DISTINCT event->>'type' AS type FROM agent_event_inbox WHERE binding=$1",
    [f.binding.id]
  )
  const displays = kinds.map((k: any) => source.eventTypes.find((d: any) => d.type === k.type)?.display)
  assert.equal(displays.length, 2)
  assert.equal(new Set(displays.map((d: any) => d.category.key)).size, 1)
  assert.equal(new Set(displays.map((d: any) => d.label.zh_Hans)).size, 2)
  assert(displays.every((d: any) => d.icon.value && d.category.key === 'lark'))

  await source.drain(f.ctx, f.publish(source), 32)
  assert.deepEqual(submitted.sort(), ['card', 'message'])
  const intents = db.getRepository(LarkEventDispatch)
  assert.equal(await intents.countBy({ state: 'submitted' }), 2)
  const rows = await f.hostDb.query('SELECT event,decision FROM agent_event_inbox WHERE binding=$1', [f.binding.id])
  for (const row of rows) {
    const result = await source.describe(f.ctx, row.event, row.decision, { includeConversation: true })
    if (row.event.type === 'lark.message.received') assert.deepEqual(result?.conversation, { conversationId: dispatchedTo })
    else if (row.decision.status === 'handled') {
      assert.equal(result?.fields[0].value, 'unknown')
      assert.equal(result?.conversation, undefined)
    } else assert.equal(result, null)
  }
  const inbound = rows.find((r: any) => r.event.type === 'lark.message.received')
  const intent = await intents.findOneByOrFail({ kind: 'message' })
  await intents.update(intent.id, { conversationId: null })
  const describeInbound = () => source.describe(f.ctx, inbound.event, inbound.decision, { includeConversation: true })
  assert.equal((await describeInbound())?.fields[0].value, 'unknown')
  assert.equal((await describeInbound())?.conversation, undefined)
  const log = await db.getRepository(LarkMessageLogEntity).save({
    tenantId: f.ctx.tenantId, organizationId: f.ctx.organizationId, integrationId: integration.id,
    xpertId: f.ctx.xpertId, scopeKey: 'chat', direction: 'outbound', status: 'sent',
    runId: intent.handoffRunId, conversationId: dispatchedTo
  })
  assert.deepEqual((await describeInbound())?.conversation, { conversationId: dispatchedTo })
  await db.getRepository(LarkMessageLogEntity).update(log.id, { status: 'failed' })
  assert.equal((await describeInbound())?.fields[0].value, 'failed')
  assert.equal((await describeInbound())?.conversation, undefined)
  const cardIntent = await intents.findOneByOrFail({ kind: 'card' })
  await db.query(
    `UPDATE plugin_lark_event_dispatch SET state='started',"updatedAt"=now()-interval '6 minutes' WHERE id=$1`,
    [cardIntent.id]
  )
  await source.drain(f.ctx, f.publish(source), 32)
  assert.equal((await intents.findOneByOrFail({ id: cardIntent.id })).state, 'outcome_unknown')
  assert.deepEqual(submitted.sort(), ['card', 'message'])
})

for (const change of ['rollback', 'pause'] as const) {
  test(`Lark: a second instance can ${change} while message and card dispatches are pending`, async (t) => {
    const { f, db, source, ingress, integration, msg, click, identity, cards, LarkEventCardAccess, channel, conversation, submitted,
      LarkEventDispatch, LarkEventSource, LarkEventIngress, LarkTriggerBindingEntity } = await larkFixture(t)
    await ingress.capture(integration, 'message', msg)
    await ingress.capture(integration, 'card', click, 'click-1')
    await source.drain(f.ctx, f.publish(source), 32)
    await f.consume(source, 'handled')
    await f.consume(source, 'handled')
    const intents = db.getRepository(LarkEventDispatch)
    assert.equal(await intents.countBy({ state: 'pending' }), 2)

    const replicaDb = new DataSource(db.options)
    await replicaDb.initialize()
    t.after(() => replicaDb.destroy())
    let releaseWorker!: () => void, signalReady!: () => void
    const gate = new Promise<void>((resolve) => { releaseWorker = resolve })
    const ready = new Promise<void>((resolve) => { signalReady = resolve })
    const workerIdentity = Object.create(identity)
    workerIdentity.findIntegration = async (id) => {
      signalReady()
      await gate
      return identity.findIntegration(id)
    }
    const worker = new LarkEventSource(ingress, channel, conversation, workerIdentity, new LarkEventCardAccess(workerIdentity, conversation))
    const replica = new LarkEventSource(new LarkEventIngress(replicaDb.getRepository(LarkTriggerBindingEntity)),
      channel, conversation, identity, cards)
    const next = change === 'rollback' ? f.ctx : { ...f.ctx, bindingRevision: f.ctx.bindingRevision + 1 }
    const work = worker.drain(f.ctx, f.publish(worker), 32)
    try {
      await Promise.race([ready, work.then(() => { throw new Error('Worker returned before reaching dispatch') })])
      await replica.configure(next, false)
    } finally {
      releaseWorker()
      await work
    }
    assert.deepEqual(submitted, [])
    assert.equal(await intents.countBy({ state: 'pending' }), 2)
    if (change === 'rollback') {
      // Only new capture returns to legacy. Existing authorized intents can finish exactly once.
      await replica.drain(next, f.publish(replica), 32)
      await replica.drain(next, f.publish(replica), 32)
      assert.deepEqual(submitted.sort(), ['card', 'message'])
      assert.equal(await intents.countBy({ state: 'submitted' }), 2)
    } else {
      // Re-enabling a newer revision cannot restore the old delegation.
      const enabled = { ...next, bindingRevision: next.bindingRevision + 1 }
      await replica.configure(enabled, true)
      await source.drain(f.ctx, f.publish(source), 32)
      await replica.drain(enabled, f.publish(replica), 32)
      assert.deepEqual(submitted, [])
      assert.equal(await intents.countBy({ state: 'pending' }), 2)
    }
  })
}

const liveGitHub = process.env.XPERT_EVENT_GITHUB_POLICY
test(
  'GitHub App: two genuine signed deliveries produce one receipt and review run',
  { skip: !liveGitHub, timeout: 600000 },
  async (t) => {
    const { createServer } = await import('node:http')
    const f = await setup(t, 'code_review.github')
    const config = JSON.parse(await readFile(liveGitHub!, 'utf8'))
    const { appId, slug, webhookSecret, installationId, repositoryId, owner, repository } = config
    Object.assign(f.application, { appId, slug, webhookSecret })
    Object.assign(f.p, { installationId, repositoryId, owner, repository })
    await f.records.save(f.p)
    const source = new ReviewEventSource(f.repositories, f.inbox(), f.viewReviews)
    await source.configure(f.ctx, true)
    let first: string | undefined
    let resolve!: () => void, reject!: (err: Error) => void
    const done = new Promise<void>((ok, fail) => {
      resolve = ok
      reject = fail
    })
    const server = createServer(async (req, res) => {
      try {
        if (req.method !== 'POST' || req.url !== '/events') {
          res.writeHead(404).end()
          return
        }
        const body: Buffer[] = []
        for await (const piece of req) body.push(piece)
        const delivery = String(req.headers['x-github-delivery'])
        const receipt = await f
          .inbox()
          .accept(Buffer.concat(body), String(req.headers['x-hub-signature-256']), delivery, 'pull_request')
        assert.equal(receipt?.id, f.p.id)
        res.writeHead(202).end()
        await source.drain(f.ctx, f.publish(source), 32)
        if (!first) {
          first = delivery
          const decision = await f.consume(source, 'handled')
          assert.equal(await f.runs.countBy({ id: decision.resultRef.key }), 1)
          console.log('GitHub delivery committed. Ready for GitHub redelivery.')
        } else if (first === delivery) {
          assert.equal(
            (await f.hostDb.query('SELECT id FROM agent_event_inbox WHERE binding=$1', [f.binding.id])).length,
            1
          )
          assert.equal(await f.runs.count(), 1)
          resolve()
        }
      } catch (err) {
        if (!res.headersSent) res.writeHead(422).end()
        reject(err as Error)
      }
    })
    await new Promise<void>((ok) =>
      server.listen(Number(process.env.XPERT_EVENT_GITHUB_PORT ?? 53384), '127.0.0.1', ok)
    )
    t.after(() => new Promise<void>((ok) => server.close(() => ok())))
    console.log('GitHub acceptance receiver ready')
    await done
  }
)

const liveLark = process.env.XPERT_EVENT_LARK_CREDENTIALS
test(
  'Feishu WebSocket: self-chat message, bot card and update to the original message',
  { skip: !liveLark, timeout: 1800000 },
  async (t) => {
    const f = await setup(t, 'lark.inbound')
    const { LarkEventIngress, LarkEventDispatch } = await import(lark + 'lark-event-ingress.js')
    const { LarkEventSource } = await import(lark + 'lark-event-source.js')
    const { LarkChannelStrategy } = await import(lark + 'lark-channel.strategy.js')
    const { LarkTriggerBindingEntity } = await import(lark + 'entities/lark-trigger-binding.entity.js')
    const { LarkEventFact, LarkEventRoute } = await import(lark + 'event-journal.js')
    const db = await domainDatabase(f, [LarkTriggerBindingEntity, LarkEventDispatch, LarkEventFact, LarkEventRoute])
    const bindings = db.getRepository(LarkTriggerBindingEntity)
    const options = JSON.parse(await readFile(liveLark!, 'utf8'))
    const integration = {
      id: f.ctx.sourceBindingRef,
      organizationId: f.ctx.organizationId,
      tenantId: f.ctx.tenantId,
      options
    }
    await bindings.save({
      integrationId: integration.id,
      xpertId: f.ctx.xpertId,
      tenantId: f.ctx.tenantId,
      organizationId: f.ctx.organizationId,
      createdById: f.ctx.userId
    })
    const plugin = { resolve: () => ({ read: async () => integration }) }
    const ingress = new LarkEventIngress(bindings)
    const { LarkCapabilityService } = await import(lark + 'lark-capability.service.js')
    const channel = new LarkChannelStrategy(plugin, new LarkCapabilityService(), ingress)
    const phrase = 'Event Inbox P0 ' + randomUUID().slice(0, 8)
    const submitted: string[] = []
    let senderUnionId = '',
      original = '',
      chat = '',
      updated = false
    const conversation = {
      getLatestConversationBindingByChatId: async (_: string, id: string) =>
        id === chat ? { ...f.ctx, scopeKey: 'self-chat' } : null,
      getActiveMessage: async () => ({
        thirdPartyMessage: { id: original, messageId: 'platform-message' }
      }),
      handleMessage: async (message: any) => {
        if (message.chatType !== 'private' || message.content.trim() !== phrase || original)
          throw Error('unexpected_test_message')
        senderUnionId = message.raw?.sender?.sender_id?.union_id ?? ''
        chat = message.chatId
        const sent = await channel.sendCard(
          { integration, chatId: chat },
          {
            elements: [
              { tag: 'markdown', content: '事件收件箱已记录测试消息。' },
              {
                tag: 'action',
                actions: [
                  {
                    tag: 'button',
                    text: { tag: 'plain_text', content: '确认验收' },
                    value: { action: 'confirm' }
                  }
                ]
              }
            ]
          }
        )
        assert(sent.success && sent.messageId)
        submitted.push('message')
        original = sent.messageId
        console.log('Feishu returned a message ID for the original card.')
      },
      handleCardAction: async (action: any) => {
        assert.equal(action.messageId, original)
        const out = await channel.updateMessage({ integration, chatId: chat }, original, {
          elements: [{ tag: 'markdown', content: '验收完成：原卡片已更新。' }]
        })
        assert(out.success)
        submitted.push('card')
        updated = true
      }
    }
    // This transport test binds only the sender of its random challenge. Organization membership is tested separately.
    const identity = {
      findIntegration: async () => integration,
      readCurrentCardActor: async (_integration, unionId) =>
        senderUnionId && unionId === senderUnionId ? { id: f.ctx.userId, tenantId: f.ctx.tenantId } : null,
      resolveInboundIdentityForEvent: async () => ({
        requestUser: { id: f.ctx.userId, tenantId: f.ctx.tenantId }
      })
    }
    const { LarkEventCardAccess } = await import(lark + 'lark-event-card-access.service.js')
    const source = new LarkEventSource(ingress, channel, conversation, identity, new LarkEventCardAccess(identity, conversation))
    await source.configure(f.ctx, true)
    const ws = channel.createWSClientFromConfig(options)
    try {
      await ws.start({
        eventDispatcher: channel.createEventDispatcher({ integration }, {})
      })
      console.log('Feishu self-chat challenge: ' + phrase)
      while (!updated && !t.signal.aborted) {
        await source.drain(f.ctx, f.publish(source), 32)
        const claim = await f.store.claim(f.binding)
        if (claim) {
          const decision = await source.handle(f.ctx, claim)
          await f.store.complete(claim, decision)
        }
        await new Promise((ok) => setTimeout(ok, 350))
      }
      assert(updated)
      const intents = db.getRepository(LarkEventDispatch)
      assert.equal(await intents.countBy({ state: 'submitted' }), 2)
      const cardIntent = await intents.findOneByOrFail({ kind: 'card' })
      await db.query(
        `UPDATE plugin_lark_event_dispatch SET state='started',"updatedAt"=now()-interval '6 minutes' WHERE id=$1`,
        [cardIntent.id]
      )
      await source.drain(f.ctx, f.publish(source), 32)
      assert.equal((await intents.findOneByOrFail({ id: cardIntent.id })).state, 'outcome_unknown')
      assert.deepEqual(submitted.sort(), ['card', 'message'])
    } finally {
      ws.close({ force: true })
      await db.destroy()
    }
  }
)
