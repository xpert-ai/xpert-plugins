import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
const script = fileURLToPath(
  new URL('../bin/submit-tested-pr.mjs', import.meta.url),
)
const clone = 'http://localhost:1/owner/sample.git'
test('Computer submission stops before push or credentials on failure or changed checkout', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'delivery-computer-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const id = randomUUID(),
    op = randomUUID()
  const git = (...a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  git('init', '-q', '-b', 'delivery/' + id)
  git('remote', 'add', 'origin', clone)
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  )
  const invoke = (...testCommand) =>
    spawnSync(
      process.execPath,
      [script, clone, 'main', id, op, ...testCommand],
      { cwd, encoding: 'utf8' },
    )
  let r = invoke(process.execPath, '-e', 'process.exit(7)')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Developer tests failed/)
  r = invoke('echo quoted-command-ran; exit 9')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /quoted-command-ran/)
  r = invoke(
    process.execPath,
    '-e',
    'require("node:fs").writeFileSync("unexpected","1")',
  )
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Commit the entire candidate/)
  git('switch', '-qc', 'unrelated')
  r = invoke('false')
  assert.match(r.stderr, /Wrong checkout/)
})

import { createServer } from 'node:http'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'

test('lost PR response recovers the same pushed commit and writes an atomic receipt', async t => {
  const root = mkdtempSync(join(tmpdir(), 'delivery-receipt-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const remote = join(root, 'remote.git'), repo = join(root, 'repo')
  execFileSync('git', ['init', '--bare', '-q', remote])
  execFileSync('git', ['clone', '-q', remote, repo], { stdio: 'ignore' })
  const caseId = randomUUID(), operationId = randomUUID()
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('switch', '-qc', 'delivery/' + caseId)
  writeFileSync(join(repo, 'feature.txt'), 'delivered\n')
  git('add', '.')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'candidate')
  const head = git('rev-parse', 'HEAD')
  let pr, creates = 0, drop = true
  const statuses = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    res.setHeader('Content-Type', 'application/json')
    if (req.url.includes('/statuses/')) {
      statuses.push(JSON.parse(body))
      res.end('{}')
    } else if (req.method === 'POST') {
      creates++
      pr = { number: 9, head: { sha: head, ref: 'delivery/' + caseId, repo: { full_name: 'owner/sample' } }, base: { ref: 'main' } }
      if (drop) { drop = false; res.destroy(); return }
      res.end(JSON.stringify(pr))
    } else res.end(JSON.stringify(pr ? [pr] : []))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const cloneUrl = 'http://127.0.0.1:' + server.address().port + '/owner/sample.git'
  git('remote', 'set-url', 'origin', cloneUrl)
  const wrapper = join(root, 'git-wrapper.mjs')
  writeFileSync(wrapper, `#!/usr/bin/env node\nimport {execFileSync} from 'node:child_process';\nconst args=process.argv.slice(2);\nif(args[0]==='credential'){process.stdout.write('username=fixture\\npassword=fixture\\n');}else{if(args[0]==='push')args[1]=process.env.FIXTURE_REMOTE;process.stdout.write(execFileSync('git',args));}\n`, { mode: 0o700 })
  const receiptFile = join(root, 'receipts', 'pr-receipt.json')
  const run = () => new Promise(resolve => {
    const child = spawn(process.execPath, [script, cloneUrl, 'main', caseId, operationId, process.execPath, '-e', 'process.exit(0)'], {
      cwd: repo, env: { ...process.env, DELIVERY_GIT: wrapper, FIXTURE_REMOTE: remote, DELIVERY_RECEIPT: receiptFile }, stdio: 'pipe',
    })
    child.stdout.resume(); child.stderr.resume()
    child.on('close', code => resolve(code))
  })
  assert.equal(await run(), 1)
  assert(!existsSync(receiptFile))
  assert.equal(execFileSync('git', ['--git-dir', remote, 'rev-parse', 'refs/heads/delivery/' + caseId], { encoding: 'utf8' }).trim(), head)
  assert.equal(await run(), 0)
  const receipt = JSON.parse(readFileSync(receiptFile))
  assert.equal(creates, 1)
  assert.equal(receipt.number, 9)
  assert.equal(receipt.head, head)
  assert.equal(receipt.operationId, operationId)
  assert.equal(receipt.tests.context, 'delivery/self-test/' + operationId)
  assert(statuses.every(status => status.context === receipt.tests.context && status.state === 'success'))
  assert.equal(git('status', '--porcelain'), '')
})
