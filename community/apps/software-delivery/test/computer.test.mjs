import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const script = fileURLToPath(new URL('../bin/submit-tested-pr.mjs', import.meta.url))
const secret = 'fixture-only-secret'
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'delivery-computer-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const remote = join(root, 'remote.git'), repo = join(root, 'repo'), trace = join(root, 'git-trace')
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' }
  execFileSync('git', ['init', '--bare', '-q', remote], { env })
  execFileSync('git', ['clone', '-q', remote, repo], { env, stdio: 'ignore' })
  const caseId = randomUUID(), operationId = randomUUID()
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('switch', '-qc', 'delivery/' + caseId)
  writeFileSync(join(repo, 'feature.txt'), 'delivered\n')
  git('add', '.')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'candidate')
  const head = git('rev-parse', 'HEAD')
  const state = { creates: 0, statuses: [], requests: [], faults: {}, pushPermission: true, pr: null }
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    assert.equal(req.headers.authorization, 'token ' + secret)
    const phase = req.url.includes('/statuses/') ? 'self_test_status'
      : req.url.includes('/pulls') ? req.method === 'POST' ? 'pr_create' : 'pr_lookup' : 'repository_access'
    state.requests.push({ method: req.method, phase })
    const fault = state.faults[phase]
    if (fault === 'drop') { res.destroy(); return }
    res.setHeader('Content-Type', 'application/json')
    if (typeof fault === 'number') {
      res.statusCode = fault
      res.end(JSON.stringify({ message: 'Provider rejected credential ' + secret }))
      return
    }
    if (fault === 'invalid') { res.end('not json'); return }
    if (phase === 'repository_access') {
      res.end(JSON.stringify({ full_name: 'owner/sample', permissions: { push: state.pushPermission } }))
    } else if (phase === 'self_test_status') {
      state.statuses.push(JSON.parse(body)); res.end('{}')
    } else if (phase === 'pr_create') {
      state.creates++
      state.pr = { number: 9, head: { sha: head, ref: 'delivery/' + caseId, repo: { full_name: 'owner/sample' } }, base: { ref: 'main' } }
      if (fault === 'drop_after_write') { res.destroy(); return }
      res.end(JSON.stringify(state.pr))
    } else res.end(JSON.stringify(state.pr ? [state.pr] : []))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve) }))
  const cloneUrl = 'http://127.0.0.1:' + server.address().port + '/owner/sample.git'
  git('remote', 'set-url', 'origin', cloneUrl)
  const wrapper = join(root, 'git-wrapper.mjs')
  writeFileSync(wrapper, [
    '#!/usr/bin/env node',
    "import {execFileSync} from 'node:child_process';",
    "import {appendFileSync} from 'node:fs';",
    'const args=process.argv.slice(2);',
    "appendFileSync(process.env.FIXTURE_TRACE,args[0]+'\\n');",
    "if(args[0]==='credential') {",
    "  if(process.env.FIXTURE_NO_CREDENTIAL) { console.error('helper accidentally printed '+process.env.FIXTURE_SECRET);process.exit(128) }",
    "  process.stdout.write('username=fixture\\npassword='+process.env.FIXTURE_SECRET+'\\n');",
    "} else {",
    "  if(args[0]===process.env.FIXTURE_FAIL_COMMAND) {console.error('fatal: connection interrupted '+process.env.FIXTURE_SECRET);process.exit(42)}",
    "  if(args[0]==='push') args[1]=process.env.FIXTURE_REMOTE;",
    "  if(args[0]==='ls-remote') args[2]=process.env.FIXTURE_REMOTE;",
    "  process.stdout.write(execFileSync('git',args,{stdio:['ignore','pipe','pipe']}));",
    '}',
  ].join('\n'), { mode: 0o700 })
  const receiptFile = join(root, 'receipts', 'pr-receipt.json'), marker = join(root, 'test-ran')
  const run = ({ overrides = {}, command = [process.execPath, '-e', "require('node:fs').writeFileSync(process.env.FIXTURE_MARKER,'ran')"], preflight = false } = {}) =>
    new Promise((resolve, reject) => {
      const args = preflight ? ['--preflight', cloneUrl] : [cloneUrl, 'main', caseId, operationId, ...command]
      const child = spawn(process.execPath, [script, ...args], {
        cwd: preflight ? root : repo,
        env: { ...env, DELIVERY_GIT: wrapper, FIXTURE_REMOTE: remote, FIXTURE_TRACE: trace,
          FIXTURE_SECRET: secret, FIXTURE_MARKER: marker, DELIVERY_RECEIPT: receiptFile, ...overrides },
        stdio: 'pipe',
      })
      let stdout = '', stderr = ''
      child.stdout.on('data', b => { stdout += b })
      child.stderr.on('data', b => { stderr += b })
      child.on('error', reject)
      child.on('close', code => {
        assert(!stdout.includes(secret) && !stderr.includes(secret), 'credentials must not appear in CLI output')
        resolve({ code, stdout, stderr })
      })
    })
  return { root, repo, remote, state, git, head, caseId, operationId, run, receiptFile, marker,
    commands: () => existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n') : [],
    remoteHead: () => execFileSync('git', ['--git-dir', remote, 'rev-parse', 'refs/heads/delivery/' + caseId], { encoding: 'utf8' }).trim(),
  }
}

test('standalone preflight needs no checkout, performs only reads and does not claim write verification', async t => {
  const f = await fixture(t)
  const result = await f.run({ preflight: true })
  assert.equal(result.code, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { status: 'ready', repository: 'owner/sample', gitRead: true, apiRead: true, pushPermission: true, writeOperationsVerified: false })
  assert.deepEqual(f.commands(), ['credential', 'ls-remote'])
  assert.deepEqual(f.state.requests, [{ method: 'GET', phase: 'repository_access' }])
  assert(!existsSync(f.marker) && !existsSync(f.receiptFile))
})

for (const [name, options, code, phase] of [
  ['missing helper credential', { overrides: { FIXTURE_NO_CREDENTIAL: '1' } }, 'delivery_git_credential_unavailable', 'credential'],
  ['HTTP 401', { fault: 401 }, 'delivery_git_auth_failed', 'repository_access'],
  ['HTTP 403', { fault: 403 }, 'delivery_git_permission_denied', 'repository_access'],
  ['read-only credential', { pushPermission: false }, 'delivery_git_push_permission_missing', 'repository_access'],
  ['missing permission metadata', { pushPermission: undefined }, 'delivery_git_api_invalid_response', 'repository_access'],
  ['network failure', { fault: 'drop' }, 'delivery_git_api_unavailable', 'repository_access'],
  ['invalid API response', { fault: 'invalid' }, 'delivery_git_api_invalid_response', 'repository_access'],
  ['Git connection failure', { overrides: { FIXTURE_FAIL_COMMAND: 'ls-remote' } }, 'delivery_git_remote_unavailable', 'git_read'],
]) test(name + ' stops before tests and writes with a concrete safe diagnostic', async t => {
  const f = await fixture(t)
  if ('fault' in options) f.state.faults.repository_access = options.fault
  if ('pushPermission' in options) f.state.pushPermission = options.pushPermission
  const result = await f.run(options)
  assert.equal(result.code, 1)
  const error = JSON.parse(result.stderr)
  assert.equal(error.code, code); assert.equal(error.phase, phase)
  if (typeof options.fault === 'number') {
    assert.equal(error.cause.httpStatus, options.fault)
    assert.match(error.cause.message, /Provider rejected credential \[redacted\]/)
  }
  if (phase === 'git_read') assert.match(error.cause.message, /connection interrupted/)
  assert(Object.values(error.attemptEffects).every(s => s === 'not_started'))
  assert(!existsSync(f.marker) && !existsSync(f.receiptFile))
  assert(!f.commands().includes('push'))
})

test('failed tests, dirty commits and changed remotes still cannot push', async t => {
  const f = await fixture(t)
  let result = await f.run({ command: [process.execPath, '-e', 'process.exit(7)'] })
  assert.equal(result.code, 1); assert.match(result.stderr, /Developer tests failed/)
  result = await f.run({ command: ['echo quoted-command-ran; exit 9'] })
  assert.equal(result.code, 1); assert.match(result.stdout, /quoted-command-ran/)
  result = await f.run({ command: [process.execPath, '-e', "require('node:fs').writeFileSync('unexpected','1')"] })
  assert.equal(result.code, 1); assert.match(result.stderr, /Commit the entire candidate/)
  rmSync(join(f.repo, 'unexpected'))
  f.git('remote', 'set-url', '--push', 'origin', 'http://localhost:1/unapproved.git')
  result = await f.run()
  assert.equal(result.code, 1); assert.match(result.stderr, /Wrong checkout/)
  assert(!f.commands().includes('push'))
})

test('uncertain push retains SHA and process cause without leaking helper secrets', async t => {
  const f = await fixture(t)
  const result = await f.run({ overrides: { FIXTURE_FAIL_COMMAND: 'push' } })
  const error = JSON.parse(result.stderr)
  assert.equal(error.phase, 'push'); assert.equal(error.cause.exitCode, 42)
  assert.equal(error.attemptEffects.push, 'unknown')
  assert.equal(error.attemptEffects.selfTestStatus, 'not_started')
  assert.equal(error.evidence.head, f.head)
  assert.match(error.recovery, /Inspect the remote branch SHA/)
})

for (const fault of [401, 'drop']) test('status ' + fault + ' after push retains effects and resumes the original operation', async t => {
  const f = await fixture(t)
  f.state.faults.self_test_status = fault
  const result = await f.run()
  const error = JSON.parse(result.stderr)
  assert.equal(error.phase, 'self_test_status')
  assert.equal(error.attemptEffects.push, 'succeeded')
  assert.equal(error.attemptEffects.selfTestStatus, 'unknown')
  assert.equal(error.attemptEffects.pr, 'not_started')
  assert.equal(error.evidence.operationId, f.operationId)
  assert.equal(f.remoteHead(), f.head)
  assert.equal(f.state.creates, 0)
  assert(!existsSync(f.receiptFile))
  delete f.state.faults.self_test_status
  const resumed = await f.run()
  assert.equal(resumed.code, 0, resumed.stderr)
  const receipt = JSON.parse(readFileSync(f.receiptFile))
  assert.equal(receipt.operationId, f.operationId)
  assert.equal(receipt.head, f.head); assert.equal(f.state.creates, 1)
})

test('lost PR response is read back and recovers the same PR and commit', async t => {
  const f = await fixture(t)
  f.state.faults.pr_create = 'drop_after_write'
  const first = await f.run()
  assert.equal(first.code, 1)
  const error = JSON.parse(first.stderr)
  assert.equal(error.phase, 'pr_create')
  assert.deepEqual(error.attemptEffects, { push: 'succeeded', selfTestStatus: 'succeeded', pr: 'unknown', receipt: 'not_started' })
  assert(!existsSync(f.receiptFile))
  assert.equal(f.remoteHead(), f.head)
  // The next explicit invocation inspects the original branch's PR before considering creation.
  const second = await f.run()
  assert.equal(second.code, 0, second.stderr)
  const receipt = JSON.parse(readFileSync(f.receiptFile))
  assert.equal(f.state.creates, 1)
  assert.equal(receipt.number, 9); assert.equal(receipt.head, f.head)
  assert.equal(receipt.operationId, f.operationId)
  assert.equal(receipt.tests.context, 'delivery/self-test/' + f.operationId)
  assert(f.state.statuses.every(s => s.context === receipt.tests.context && s.state === 'success'))
  assert.equal(f.git('status', '--porcelain'), '')
})

test('receipt write failure retains the verified PR and recovers without creating another PR', async t => {
  const f = await fixture(t)
  const first = await f.run({ overrides: { DELIVERY_RECEIPT: join(f.repo, 'receipt.json') } })
  const error = JSON.parse(first.stderr)
  assert.equal(error.phase, 'receipt'); assert.equal(error.evidence.number, 9)
  assert.equal(error.attemptEffects.pr, 'verified'); assert.equal(error.attemptEffects.push, 'succeeded')
  assert.match(error.cause.message, /Receipt must be outside/)
  const resumed = await f.run()
  assert.equal(resumed.code, 0, resumed.stderr)
  assert.equal(f.state.creates, 1)
})
