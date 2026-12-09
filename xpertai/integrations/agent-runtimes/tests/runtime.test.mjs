import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { ProcessRuntime } from '../dist/lib/process-runtime.js'
import { CodexRuntimeStrategy } from '../dist/lib/codex.strategy.js'
import { PiRuntimeStrategy } from '../dist/lib/pi.strategy.js'
import { ClaudeCodeRuntimeStrategy } from '../dist/lib/claude.strategy.js'
import { OpenCodeRuntimeStrategy } from '../dist/lib/opencode.strategy.js'

const workspaceId = '11111111-1111-4111-a111-111111111111'
async function fixture(t, provider, extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'agent-provider-fixture-'))
  const type = provider === 'claude-code' ? 'sdk' : provider === 'opencode' ? 'service' : 'process'
  const profile = {
    provider,
    type,
    revision: 'deployment-1',
    workspaceRoot: root,
    timeoutMs: 600000,
    command: process.execPath,
    environment: {},
    args: [fileURLToPath(new URL('protocol-fixture.mjs', import.meta.url)), provider],
    ...extra
  }
  const processes = new ProcessRuntime()
  const snapshots = []
  const context = {
    executionTarget: { version: 1, kind: 'host', hostId: randomUUID(), generation: randomUUID() },
    invocationId: randomUUID(),
    scope: {
      tenantId: 'tenant',
      organizationId: 'org',
      userId: 'user',
      workspaceId,
      parentExecutionId: 'parent',
      callerAgentKey: 'leader'
    },
    capabilities: {
      require: (capability) => {
        assert.equal(capability.id, 'platform.agent_runtime.deployment')
        return {
          resolve: async () => {
            if (context.scope.workspaceId !== workspaceId) throw Error('Host scope denied')
            return profile
          }
        }
      }
    },
    checkpoint: async (snapshot) => snapshots.push(structuredClone(snapshot))
  }
  const request = {
    operationId: context.invocationId,
    target: {
      provider,
      bindingId: 'binding',
      revision: '1',
      reference: provider === 'opencode' ? 'managed-opencode-service' : `managed-${provider}`,
      configuration: {
        profileVersion: '1',
        executionEnvironment: { type },
        managedRuntime: { type: 'builtin', version: '1' },
        deploymentRevision: 'deployment-1'
      }
    },
    input: { prompt: 'fixture' }
  }
  t.after(async () => {
    processes.onModuleDestroy()
    await rm(root, { recursive: true, force: true })
  })
  return { processes, context, request, snapshots, deployment: profile }
}
async function until(f) {
  const deadline = Date.now() + 4000
  while (Date.now() < deadline) {
    const result = f()
    if (result) return result
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('Protocol fixture timed out')
}

test('Codex persists thread/turn receipts and handles a bidirectional approval', async (t) => {
  const f = await fixture(t, 'codex')
  const strategy = new CodexRuntimeStrategy(f.processes)
  await strategy.start(f.request, f.context)
  const waiting = await until(() => f.snapshots.find((s) => s.status === 'waiting'))
  assert.equal(waiting.interaction.id, '91')
  assert.equal(waiting.interaction.data.command, 'fixture')
  assert.ok(f.snapshots.find((s) => s.handle?.sessionId === 'thread-fixture'))
  await strategy.respond(waiting.handle, '91', 'accept', f.context)
  const done = await until(() =>
    f.snapshots.find(
      (s) =>
        s.status === (process.platform === 'linux' ? 'succeeded' : 'unknown') &&
        s.result &&
        (process.platform !== 'linux' || s.controlEvidence)
    )
  )
  assert.equal(done.result.text, 'approved result 中文')
  assert.equal(done.handle.runId, 'turn-fixture')
})

test('Codex cancellation remains pending until turn/completed', async (t) => {
  const f = await fixture(t, 'codex')
  const strategy = new CodexRuntimeStrategy(f.processes)
  const receipt = await strategy.start(f.request, f.context)
  await until(() => f.snapshots.find((s) => s.status === 'waiting'))
  const pending = await strategy.cancel(receipt.handle, f.context)
  assert.equal(pending.status, 'cancelling')
  await until(() =>
    f.snapshots.find(
      (s) =>
        s.status === (process.platform === 'linux' ? 'cancelled' : 'unknown') &&
        (process.platform !== 'linux' || s.controlEvidence)
    )
  )
})

test('Pi waits for agent_settled through automatic retry', async (t) => {
  const f = await fixture(t, 'pi')
  const strategy = new PiRuntimeStrategy(f.processes)
  await strategy.start(f.request, f.context)
  const done = await until(() =>
    f.snapshots.find(
      (s) =>
        s.status === (process.platform === 'linux' ? 'succeeded' : 'unknown') &&
        s.result &&
        (process.platform !== 'linux' || s.controlEvidence)
    )
  )
  assert.equal(done.result.text, 'retry completed 中文')
  assert.equal(
    f.snapshots.some((s) => s.status === 'failed'),
    false
  )
})

test('profile version and workspace grants are checked before spawn', async (t) => {
  const f = await fixture(t, 'pi')
  const strategy = new PiRuntimeStrategy(f.processes)
  await assert.rejects(
    strategy.start({ ...f.request, target: { ...f.request.target, configuration: { profileVersion: '2' } } }, f.context)
  )
  const saved = f.context.scope.workspaceId
  f.context.scope.workspaceId = 'other'
  await assert.rejects(strategy.start(f.request, f.context))
  f.context.scope.workspaceId = saved
  assert.equal(f.processes.runs.size, 0)
})

test('missing process does not replay an ambiguous operation', async (t) => {
  const f = await fixture(t, 'pi')
  const strategy = new PiRuntimeStrategy(f.processes)
  const receipt = await strategy.start(
    {
      ...f.request,
      previous: {
        sessionId: 'lost',
        runId: 'lost',
        metadata: {
          provider: 'pi',
          profileId: 'managed-pi',
          workspaceId,
          profileVersion: '1',
          managedRuntime: { type: 'builtin', version: '1' },
          deploymentRevision: 'deployment-1'
        }
      }
    },
    f.context
  )
  assert.equal(receipt.status, 'unknown')
  assert.equal(f.processes.runs.size, 0)
})

test('failed startup retains its diagnostic across repeated reads and cancellation when exit is unconfirmed', async (t) => {
  const f = await fixture(t, 'codex', { args: ['-e', 'process.exit(1)'] })
  const strategy = new CodexRuntimeStrategy(f.processes)
  await assert.rejects(strategy.start(f.request, f.context), /Agent transport disconnected/)
  const run = f.processes.runs.get(f.context.invocationId)
  assert.ok(run, 'an unresolved execution must retain its observation')
  await until(() => run.exited)
  await run.writes
  assert.equal(run.observation.status, 'unknown')
  assert.match(run.observation.error, /Agent transport disconnected/)
  const saved = structuredClone(run.observation)
  assert.deepEqual(await strategy.inspect(saved.handle, f.context), saved)
  assert.deepEqual(await strategy.inspect(saved.handle, f.context), saved)
  assert.deepEqual(await strategy.cancel(saved.handle, f.context), saved)
  assert.equal(f.processes.runs.get(f.context.invocationId), run)
  await assert.rejects(
    f.processes.launch(run.profile, f.context, () => {}),
    /already has a runner/
  )
})

test('only a supervisor receipt can classify an unavailable executable as never started', async (t) => {
  const f = await fixture(t, 'codex', { command: '/nonexistent/xpert-test-codex' })
  const strategy = new CodexRuntimeStrategy(f.processes)
  await assert.rejects(strategy.start(f.request, f.context), /Agent transport disconnected/)
  const final = f.snapshots.at(-1)
  assert.equal(final.status, 'failed')
  assert.equal(final.controlEvidence?.outcome, 'failed')
  assert.match(final.error, /no agent process was started/)
})

test('launch diagnostics are bounded and redacted before checkpointing', async (t) => {
  const f = await fixture(t, 'codex')
  const strategy = new CodexRuntimeStrategy(f.processes)
  const started = await strategy.start(f.request, f.context)
  const run = f.processes.runs.get(f.context.invocationId)
  await f.processes.failedLaunch(run, new Error(`token=private-fixture-value ${'x'.repeat(2000)}`))
  const saved = f.snapshots.at(-1)
  assert.equal(saved.status, 'unknown')
  assert.match(saved.error, /token=\[redacted\]/)
  assert.ok(!saved.error.includes('private-fixture-value'))
  assert.ok(saved.error.length < 1300)
  assert.equal(saved.handle.sessionId, started.handle.sessionId)
})

test('Claude SDK permissions use host interactions and completion receipts', async (t) => {
  const f = await fixture(t, 'claude-code')
  let settings
  const sdk = {
    load: async () => ({
      query: ({ options }) => {
        settings = options
        return (async function* () {
          yield { type: 'system', session_id: 'claude-session' }
          const decision = await options.canUseTool('Read', { path: 'fixture.txt' })
          assert.equal(decision.behavior, 'allow')
          yield { type: 'result', subtype: 'success', result: 'Claude fixture', is_error: false }
        })()
      }
    })
  }
  const strategy = new ClaudeCodeRuntimeStrategy(f.processes, sdk)
  t.after(() => strategy.onModuleDestroy())
  await strategy.start(f.request, f.context)
  const waiting = await until(() => f.snapshots.find((s) => s.status === 'waiting'))
  assert.deepEqual(waiting.interaction.data, { path: 'fixture.txt' })
  assert.equal(settings.permissionMode, 'default')
  assert.deepEqual(settings.settingSources, [])
  await strategy.respond(waiting.handle, waiting.interaction.id, true, f.context)
  const done = await until(() => f.snapshots.find((s) => s.status === 'unknown' && s.result))
  assert.equal(done.result.text, 'Claude fixture')
})

test('OpenCode persists before prompt and recovers by message identity without resend', async (t) => {
  let prompts = 0
  let sentReceipt = false
  let saved
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const path = new URL(req.url, 'http://localhost').pathname
    let value
    if (path === '/session/status') value = {}
    else if (path === '/session') value = { id: 'session-fixture' }
    else if (path.endsWith('/prompt_async') && req.method === 'POST') {
      assert.ok(sentReceipt)
      prompts++
      saved = {
        info: {
          role: 'assistant',
          parentID: JSON.parse(body).messageID,
          finish: 'stop',
          time: { created: 1, completed: 2 }
        },
        parts: [{ type: 'text', text: 'OpenCode fixture' }]
      }
      value = saved
    } else if (path.endsWith('/message')) value = [saved]
    else if (path.endsWith('/abort')) value = true
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => new Promise((r) => server.close(r)))
  const f = await fixture(t, 'opencode', { serverUrl: `http://127.0.0.1:${server.address().port}` })
  const record = f.context.checkpoint
  f.context.checkpoint = async (s) => {
    sentReceipt = true
    await record(s)
  }
  class InstalledOpenCodeStrategy extends OpenCodeRuntimeStrategy {
    async resolveManagedDeployment(reference, scope) {
      assert.equal(reference, 'managed-opencode-service')
      assert.equal(scope.workspaceId, workspaceId)
      return { type: 'service', serverUrl: `http://127.0.0.1:${server.address().port}`, timeoutMs: 600000 }
    }
  }
  const strategy = new InstalledOpenCodeStrategy()
  // Host capability wraps settings from the installed strategy, never a host env/provider list.
  f.context.capabilities.require = () => ({
    resolve: async () => ({
      ...(await strategy.resolveManagedDeployment(f.request.target.reference, f.context.scope)),
      provider: 'opencode',
      revision: 'deployment-1',
      workspaceRoot: f.deployment.workspaceRoot
    })
  })
  const first = await strategy.start(f.request, f.context)
  assert.equal(first.status, 'running')
  const recovered = await new OpenCodeRuntimeStrategy().start(
    { ...f.request, previous: first.handle },
    f.context
  )
  assert.equal(recovered.result.text, 'OpenCode fixture')
  assert.equal(recovered.progress.source, 'executor')
  assert.equal(recovered.progress.startedAt, new Date(1).toISOString())
  assert.equal(recovered.progress.phase, 'completed')
  assert.equal(prompts, 1)
})

test('a stale host/turn cannot cancel a new process; JSONB property order does not change ownership', async (t) => {
  const f = await fixture(t, 'codex'),
    strategy = new CodexRuntimeStrategy(f.processes)
  const started = await strategy.start(f.request, f.context)
  await until(() => f.snapshots.find((s) => s.status === 'waiting'))
  await assert.rejects(
    strategy.cancel(started.handle, {
      ...f.context,
      executionTarget: { ...f.context.executionTarget, generation: randomUUID() }
    }),
    /scope mismatch/
  )
  await assert.rejects(strategy.cancel({ ...started.handle, runId: 'old-turn' }, f.context), /scope mismatch/)
  const reordered = {
    ...f.context,
    scope: Object.fromEntries(Object.entries(f.context.scope).reverse()),
    executionTarget: Object.fromEntries(Object.entries(f.context.executionTarget).reverse())
  }
  assert.equal((await strategy.cancel(started.handle, reordered)).status, 'cancelling')
})

test('a lost final checkpoint retains the exited original process receipt for compensation', async (t) => {
  const f = await fixture(t, 'codex'),
    strategy = new CodexRuntimeStrategy(f.processes)
  let failFinal = true
  const save = f.context.checkpoint
  f.context.checkpoint = async (value) => {
    if (failFinal && value.result && (value.controlEvidence || value.status === 'unknown'))
      throw Error('database unavailable')
    await save(value)
  }
  await strategy.start(f.request, f.context)
  const waiting = await until(() => f.snapshots.find((s) => s.status === 'waiting'))
  await strategy.respond(waiting.handle, '91', 'accept', f.context)
  await until(() => f.processes.runs.get(f.context.invocationId)?.exited)
  const run = f.processes.runs.get(f.context.invocationId)
  await run.writes
  assert.equal(f.processes.runs.has(f.context.invocationId), true)
  failFinal = false
  const recovered = await strategy.inspect(waiting.handle, f.context)
  assert.equal(recovered.result.text, 'approved result 中文')
  assert.equal(f.processes.runs.has(f.context.invocationId), recovered.status === 'unknown')
  if (recovered.status === 'unknown') {
    assert.deepEqual(await strategy.inspect(waiting.handle, f.context), recovered)
  }
})

test('installed strategies own direct launch defaults without plugin or host environment configuration', async (t) => {
  const f = await fixture(t, 'codex')
  const codex = new CodexRuntimeStrategy(f.processes)
  const pi = new PiRuntimeStrategy(f.processes)
  const claude = new ClaudeCodeRuntimeStrategy(f.processes, {
    load: async () => {
      throw Error('Discovery must not load SDK')
    }
  })
  for (const [strategy, reference, expected] of [
    [codex, 'managed-codex', { type: 'process', command: 'codex', args: ['app-server'] }],
    [pi, 'managed-pi', { type: 'process', command: 'pi', args: ['--mode', 'rpc'] }],
    [claude, 'managed-claude-code', { type: 'sdk' }]
  ]) {
    const spec = await strategy.resolveManagedDeployment(reference, f.context.scope)
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(spec[key], value)
    assert.deepEqual(spec.environment, { LANG: 'C.UTF-8' })
    assert.equal(await strategy.resolveManagedDeployment('not-registered', f.context.scope), undefined)
  }
  assert.equal(
    await new OpenCodeRuntimeStrategy().resolveManagedDeployment('managed-opencode-service', f.context.scope),
    undefined
  )
})

test('a process provider cannot inspect or cancel another provider receipt', async (t) => {
  const f = await fixture(t, 'codex')
  const codex = new CodexRuntimeStrategy(f.processes)
  const pi = new PiRuntimeStrategy(f.processes)
  const started = await codex.start(f.request, f.context)
  await until(() => f.snapshots.find((s) => s.status === 'waiting'))
  await assert.rejects(pi.inspect(started.handle, f.context), /Invalid managed process receipt/)
  await assert.rejects(pi.cancel(started.handle, f.context), /Invalid managed process receipt/)
  assert.equal(f.processes.runs.get(f.context.invocationId).cancellationRequested, false)
})
