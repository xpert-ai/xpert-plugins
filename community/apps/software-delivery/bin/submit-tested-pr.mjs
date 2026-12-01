// Runs on the developer's Computer in the candidate checkout.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, renameSync, realpathSync } from 'node:fs'
import { dirname, resolve, relative, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'

export async function submit(args, env = process.env) {
  const [cloneUrl, base, caseId, operationId, ...command] = args
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  if (!uuid.test(caseId) || !uuid.test(operationId) || !base || !command.length)
    throw Error(
      'Expected clone URL, base branch, case ID, operation ID, and a test command',
    )
  const remote = new URL(cloneUrl)
  if (remote.username || remote.password || remote.search || remote.hash)
    throw Error('Unexpected clone URL')
  const gitBin = env.DELIVERY_GIT || 'git'
  const git = (...argv) =>
    execFileSync(gitBin, argv, {
      encoding: 'utf8',
      env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    }).trim()
  const branch = 'delivery/' + caseId
  if (
    git('branch', '--show-current') !== branch ||
    git('remote', 'get-url', 'origin') !== cloneUrl ||
    git('remote', 'get-url', '--push', 'origin') !== cloneUrl
  )
    throw Error('Wrong checkout or delivery branch')
  const head = git('rev-parse', 'HEAD')
  const verifyClean = () => {
    if (git('status', '--porcelain') || git('rev-parse', 'HEAD') !== head)
      throw Error('Commit the entire candidate before submitting')
  }
  verifyClean()
  const argv =
    command.length === 1 && /\s/.test(command[0])
      ? ['/bin/sh', '-c', command[0]]
      : command
  const test = spawnSync(argv[0], argv.slice(1), {
    stdio: 'inherit',
    env,
  })
  if (test.error)
    throw Error('Could not start the test program: ' + test.error.code)
  if (test.status !== 0) throw Error('Developer tests failed')
  verifyClean()
  const src = remote.pathname
    .replace(/\.git$/, '')
    .split('/')
    .filter(Boolean)
  if (src.length < 2) throw Error('Missing repository coordinates')
  const repository = src.slice(-2).join('/')
  const endpoint = new URL(
    src.slice(0, -2).join('/') +
      (src.length > 2 ? '/' : '') +
      'api/v1/repos/' +
      repository +
      '/',
    remote.origin + '/',
  )
  const credential = execFileSync(gitBin, ['credential', 'fill'], {
    input: 'url=' + cloneUrl + '\n\n',
    encoding: 'utf8',
    env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const login = Object.fromEntries(
    credential
      .trim()
      .split('\n')
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
  if (!login.password)
    throw Error('Developer Git credential must also authorize the Gitea API')
  const api = async (path, body) => {
    const response = await fetch(new URL(path, endpoint), {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: 'token ' + login.password,
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (!response.ok) throw Error('Gitea HTTP ' + response.status)
    return response.json()
  }
  git('push', 'origin', head + ':refs/heads/' + branch)
  const context = 'delivery/self-test/' + operationId
  await api('statuses/' + head, {
    context,
    state: 'success',
    description: 'Computer developer tests passed with exit code 0',
  })
  const existing = await api(
    'pulls?state=open&base=' +
      encodeURIComponent(base) +
      '&head=' +
      encodeURIComponent(src.at(-2) + ':' + branch) +
      '&limit=50',
  )
  const same = (p) =>
    p.head.ref === branch &&
    p.base.ref === base &&
    p.head.repo.full_name === repository
  const pr =
    existing.find(same) ??
    (await api('pulls', {
      base,
      head: branch,
      title: git('log', '-1', '--format=%s').slice(0, 140),
      body: 'Computer self-tests passed on ' + head + '.',
    }))
  if (pr.head.sha !== head || !same(pr))
    throw Error('PR changed during submission')
  const receipt = {
    caseId, operationId, number: pr.number, head,
    tests: { exitCode: 0, summary: 'Computer self-tests passed (exit 0)', context },
  }
  if (env.DELIVERY_RECEIPT) {
    const destination = resolve(env.DELIVERY_RECEIPT)
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
    const parent = realpathSync(dirname(destination))
    const checkout = realpathSync(git('rev-parse', '--show-toplevel'))
    const within = relative(checkout, parent)
    if (!within || (!within.startsWith('..' + '/') && within !== '..' && !isAbsolute(within)))
      throw Error('Receipt must be outside the candidate checkout')
    const temporary = destination + '.' + randomUUID() + '.tmp'
    writeFileSync(temporary, JSON.stringify(receipt) + '\n', { mode: 0o600, flag: 'wx' })
    renameSync(temporary, destination)
  }
  return receipt
}
import { pathToFileURL } from 'node:url'
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  submit(process.argv.slice(2))
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error(e.message)
      process.exitCode = 1
    })
