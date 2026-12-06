// Runs on the developer's Computer. Credentials stay inside the Git helper boundary.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, renameSync, realpathSync } from 'node:fs'
import { dirname, resolve, relative, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

function connection(cloneUrl, env, evidence = {}) {
  const remote = new URL(cloneUrl)
  if (!['http:', 'https:'].includes(remote.protocol) ||
      remote.username || remote.password || remote.search || remote.hash)
    throw Error('Expected a credential-free HTTP(S) clone URL')
  const segments = remote.pathname.replace(/\.git$/, '').split('/').filter(Boolean)
  if (segments.length < 2) throw Error('Missing repository coordinates')
  const repository = segments.slice(-2).join('/')
  const prefix = segments.slice(0, -2).join('/')
  const endpoint = new URL((prefix ? prefix + '/' : '') + 'api/v1/repos/' + repository + '/', remote.origin + '/')
  const attemptEffects = { push: 'not_started', selfTestStatus: 'not_started', pr: 'not_started', receipt: 'not_started' }
  let password = '', username = ''
  const redact = value => {
    let text = String(value ?? '')
    for (const secret of [password, password && encodeURIComponent(password), password && Buffer.from(username + ':' + password).toString('base64')])
      if (secret) text = text.split(secret).join('[redacted]')
    return text.replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[redacted]@')
      .replace(/(authorization\s*[:=]\s*)(?:basic|bearer|token)\s+\S+/gi, '$1[redacted]').slice(0, 1200)
  }
  const failure = (code, phase, cause = {}) => {
    const diagnostic = {
      code, phase, cause, evidence: { repository, ...evidence }, attemptEffects: { ...attemptEffects },
      recovery: Object.values(attemptEffects).every(state => state === 'not_started')
        ? 'Resolve the reported cause, then retry this same task and operation. These effects describe only this attempt; retain and inspect any earlier attempt records.'
        : 'Inspect the remote branch SHA, self-test status and PR before retrying this same task and operation. Do not create another requirement or PR, or blindly replay an unknown write.',
    }
    const error = new Error(JSON.stringify(diagnostic))
    error.diagnostic = diagnostic
    return error
  }
  const commandCause = error => ({
    ...(typeof error?.status === 'number' ? { exitCode: error.status } : {}),
    ...(typeof error?.code === 'string' ? { code: error.code } : {}),
    ...(error?.signal ? { signal: error.signal } : {}),
    message: redact(error?.stderr?.toString() || error?.message || 'Command failed'),
  })
  const git = (...args) => execFileSync(env.DELIVERY_GIT || 'git', args, {
    encoding: 'utf8', env: { ...env, GIT_TERMINAL_PROMPT: '0' }, stdio: ['pipe', 'pipe', 'pipe'],
    timeout: args[0] === 'push' ? 180000 : 30000, maxBuffer: 2 * 1024 * 1024,
  }).trim()
  const api = async (path, phase, body) => {
    let response
    try {
      response = await fetch(new URL(path, endpoint), {
        method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { Authorization: 'token ' + password, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      throw failure('delivery_git_api_unavailable', phase, {
        name: error?.name, code: error?.cause?.code, message: redact(error?.message),
      })
    }
    let data
    try { data = await response.json() } catch {
      if (response.ok) throw failure('delivery_git_api_invalid_response', phase, { httpStatus: response.status })
    }
    if (!response.ok) {
      const code = response.status === 401 ? 'delivery_git_auth_failed'
        : response.status === 403 ? 'delivery_git_permission_denied' : 'delivery_gitea_request_failed'
      throw failure(code, phase, {
        httpStatus: response.status,
        ...(typeof data?.message === 'string' ? { message: redact(data.message) } : {}),
      })
    }
    return data
  }
  const preflight = async () => {
    let credential
    try {
      credential = execFileSync(env.DELIVERY_GIT || 'git', ['credential', 'fill'], {
        input: 'url=' + cloneUrl + '\n\n', encoding: 'utf8', env: { ...env, GIT_TERMINAL_PROMPT: '0' },
        stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
      })
    } catch (error) {
      // Failing helpers can print secrets; retain process diagnostics, not their output.
      throw failure('delivery_git_credential_unavailable', 'credential', {
        exitCode: error?.status, code: error?.code, signal: error?.signal,
      })
    }
    const login = Object.fromEntries(credential.trim().split('\n').filter(line => line.includes('=')).map(line => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    }))
    password = login.password || ''; username = login.username || ''
    if (!password) throw failure('delivery_git_credential_unavailable', 'credential', { message: 'Password missing from the configured Git helper' })
    // Repository access avoids requiring unrelated user-profile token scopes.
    const access = await api('', 'repository_access')
    if (access?.full_name !== repository || typeof access?.permissions?.push !== 'boolean')
      throw failure('delivery_git_api_invalid_response', 'repository_access', { message: 'Repository identity or push permission is missing' })
    if (!access.permissions.push)
      throw failure('delivery_git_push_permission_missing', 'repository_access', { message: 'Repository push permission is false' })
    try { git('ls-remote', '--heads', cloneUrl) } catch (error) {
      // DNS, TLS and connection failures are not authentication failures.
      throw failure('delivery_git_remote_unavailable', 'git_read', commandCause(error))
    }
    return { status: 'ready', repository, gitRead: true, apiRead: true, pushPermission: true, writeOperationsVerified: false }
  }
  return { git, api, failure, commandCause, preflight, repository, attemptEffects }
}

/** Read-only readiness check, usable before cloning or implementation. */
export async function preflight(cloneUrl, env = process.env) {
  return connection(cloneUrl, env).preflight()
}

export async function submit(args, env = process.env) {
  const [cloneUrl, base, caseId, operationId, ...command] = args
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  if (!uuid.test(caseId) || !uuid.test(operationId) || !base || !command.length)
    throw Error('Expected clone URL, base branch, case ID, operation ID, and a test command')
  const branch = 'delivery/' + caseId
  const evidence = { caseId, operationId, branch }
  const { git, api, failure, commandCause, preflight, repository, attemptEffects } = connection(cloneUrl, env, evidence)
  const head = git('rev-parse', 'HEAD')
  evidence.head = head
  const verifyCheckout = () => {
    if (git('branch', '--show-current') !== branch ||
        git('remote', 'get-url', 'origin') !== cloneUrl || git('remote', 'get-url', '--push', 'origin') !== cloneUrl)
      throw Error('Wrong checkout or delivery branch')
    if (git('status', '--porcelain') || git('rev-parse', 'HEAD') !== head)
      throw Error('Commit the entire candidate before submitting')
  }
  verifyCheckout()
  await preflight()
  const argv = command.length === 1 && /\s/.test(command[0]) ? ['/bin/sh', '-c', command[0]] : command
  const test = spawnSync(argv[0], argv.slice(1), { stdio: 'inherit', env })
  if (test.error) throw Error('Could not start the test program: ' + test.error.code)
  if (test.status !== 0) throw Error('Developer tests failed')
  verifyCheckout()

  attemptEffects.push = 'unknown'
  try { git('push', 'origin', head + ':refs/heads/' + branch) } catch (error) {
    throw failure('delivery_git_push_failed', 'push', commandCause(error))
  }
  attemptEffects.push = 'succeeded'
  const context = 'delivery/self-test/' + operationId
  evidence.selfTestContext = context
  attemptEffects.selfTestStatus = 'unknown'
  await api('statuses/' + head, 'self_test_status', {
    context, state: 'success', description: 'Computer developer tests passed with exit code 0',
  })
  attemptEffects.selfTestStatus = 'succeeded'
  const existing = await api(
    'pulls?state=open&base=' + encodeURIComponent(base) +
      '&head=' + encodeURIComponent(repository.split('/')[0] + ':' + branch) + '&limit=50', 'pr_lookup',
  )
  if (!Array.isArray(existing)) throw failure('delivery_git_api_invalid_response', 'pr_lookup')
  const same = p => p?.head?.ref === branch && p?.base?.ref === base && p?.head?.repo?.full_name === repository
  const matching = existing.filter(same)
  if (matching.length > 1) throw failure('delivery_pr_ambiguous', 'pr_lookup')
  let pr = matching[0]
  if (!pr) {
    attemptEffects.pr = 'unknown'
    pr = await api('pulls', 'pr_create', {
      base, head: branch, title: git('log', '-1', '--format=%s').slice(0, 140),
      body: 'Computer self-tests passed on ' + head + '.',
    })
  }
  if (!same(pr) || pr.head.sha !== head || !Number.isInteger(pr.number) || pr.number <= 0)
    throw failure('delivery_pr_changed', 'pr_verify')
  attemptEffects.pr = 'verified'
  evidence.number = pr.number
  const receipt = {
    caseId, operationId, number: pr.number, head,
    tests: { exitCode: 0, summary: 'Computer self-tests passed (exit 0)', context },
  }
  if (env.DELIVERY_RECEIPT) {
    attemptEffects.receipt = 'unknown'
    try {
      const destination = resolve(env.DELIVERY_RECEIPT)
      mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
      const parent = realpathSync(dirname(destination))
      const checkout = realpathSync(git('rev-parse', '--show-toplevel'))
      const within = relative(checkout, parent)
      if (!within || (!within.startsWith('../') && within !== '..' && !isAbsolute(within)))
        throw Error('Receipt must be outside the candidate checkout')
      const temporary = destination + '.' + randomUUID() + '.tmp'
      writeFileSync(temporary, JSON.stringify(receipt) + '\n', { mode: 0o600, flag: 'wx' })
      renameSync(temporary, destination)
      attemptEffects.receipt = 'succeeded'
    } catch (error) {
      throw failure('delivery_receipt_write_failed', 'receipt', commandCause(error))
    }
  }
  return receipt
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2)
  const result = args[0] === '--preflight' && args.length === 2 ? preflight(args[1]) : submit(args)
  result.then(r => console.log(JSON.stringify(r))).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
