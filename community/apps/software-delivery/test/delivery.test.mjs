import assert from 'node:assert/strict'
import test from 'node:test'
import { Forge } from '../dist/forge.js'
import { configuration } from '../dist/pipeline.js'
import plugin from '../dist/index.js'
import { branch, digest, targetSchema } from '../dist/domain.js'
const id = '00000000-0000-4000-8000-000000000001',
  head = '1'.repeat(40),
  base = '2'.repeat(40),
  merge = '3'.repeat(40)
const t = targetSchema.parse({
  projectId: id,
  repository: 'demo/example',
  api: 'http://localhost:5900/api/v1',
  cloneUrl: 'http://host.docker.internal:5900/demo/example.git',
  base: 'main',
  versionUrl: 'http://localhost:5901/version',
  ciContext: 'test',
  releaseContext: 'deploy',
  ciUser: 'ci',
  releaseUser: 'publisher',
  credential: 'local-demo',
})
const pr = {
  number: 1,
  base: { repo: { full_name: t.repository }, ref: 'main', sha: base },
  head: { repo: { full_name: t.repository }, ref: branch(id), sha: head },
  merged: false,
  merge_commit_sha: null,
  state: 'open',
  user: { login: 'dev' },
}
const client = (fn) =>
  new Forge(
    t,
    'local-test',
    async (url, opt) => new Response(await fn(new URL(url), opt)),
  )
test('native graph starts manually, caps review at three, and only sends exceptions to a person', () => {
  const { template } = configuration()
  const next = (key, outcome) =>
    template.edges.find((e) => e.from === key && e.outcome === outcome)?.to
  assert.equal(template.roundPolicy.maxRounds, 3)
  assert.equal(template.roundPolicy.entryNodeKey, 'entry')
  assert.equal(
    template.nodes.filter((n) => n.operationRef?.includes('.review@')).length,
    1,
  )
  assert.equal(next('entry', 'initial'), 'assess')
  assert.equal(next('entry', 'repair'), 'develop')
  assert.equal(next('risk', 'routine'), 'develop')
  assert.equal(next('risk', 'decision'), 'decision')
  assert.equal(next('decision', 'approve'), 'develop')
  assert.equal(next('develop'), 'review')
  assert.equal(next('review'), 'review_route')
  assert.equal(next('review_route', 'pass'), 'checks')
  assert.equal(next('review_route', 'revise'), 'advance')
  assert.equal(next('review_route', 'limit'), 'attention')
  assert.equal(next('advance'), 'rework')
  assert.equal(next('attention', 'rescope'), 'rescope')
  assert.equal(next('attention', 'stop'), 'stopped')
  assert.deepEqual(
    ['checks', 'merge', 'release', 'verify'].map((k) => next(k)),
    ['merge', 'release', 'verify', 'done'],
  )
  const suite = plugin.meta.targetAppMeta.xpert.marketplace.contents[0].appConfig.assistantSuite
  assert.deepEqual(suite.roles.map(r => r.key), ['developer', 'reviewer'])
})
test('only the developer has a cloud Computer and submission shell', () => {
  const roles = plugin.templates.map((t) => JSON.parse(t.dslContent))
  assert.deepEqual(roles.map(({ team }) => team.agent.key).sort(), [
    'delivery_coordinator', 'delivery_developer', 'delivery_reviewer',
  ])
  for (const { team, nodes, connections } of roles) {
    const agent = nodes.find((node) => node.key === team.agent.key)
    const developer = agent.key === 'delivery_developer'
    assert.deepEqual(team.features.sandbox, developer ? { enabled: true, provider: 'docker-sandbox' } : { enabled: false })
    const computers = nodes.filter((node) => node.entity.provider === 'ProComputer')
    assert.equal(computers.length, developer ? 1 : 0)
    assert.equal(nodes.some((node) => node.entity.provider === 'SandboxShell'), developer)
    if (agent.key === 'delivery_reviewer') {
      assert.deepEqual(nodes.filter((node) => node.type === 'workflow').map((node) => node.entity.provider), [agent.key])
    }
    if (!developer) continue
    const [computer] = computers
    assert.equal(computer.entity.required, true)
    assert.ok(agent.entity.options.middlewares.order.includes(computer.key))
    assert.ok(connections.some((edge) =>
      edge.type === 'workflow' && edge.from === agent.key && edge.to === computer.key && edge.required
    ))
  }
})
test('review reads an exact snapshot before and after fetching its diff', async () => {
  const diff = 'diff --git a/file b/file\n'
  let count = 0
  const f = client((u) =>
    u.pathname.endsWith('.diff')
      ? diff
      : JSON.stringify({
          ...pr,
          head: { ...pr.head, sha: ++count <= 2 ? head : merge },
        }),
  )
  assert.equal(await f.snapshot(id, 1, head, base), diff)
  await assert.rejects(() => f.snapshot(id, 1, head, base), /changed/)
  await assert.rejects(
    () =>
      client(() =>
        JSON.stringify({ ...pr, head: { ...pr.head, ref: 'main' } }),
      ).getPR(id, 1),
    /scope/,
  )
})
test('mandatory CI belongs to the trusted producer and the exact commit', async () => {
  const status = (creator, status) =>
    client((u) => {
      assert.ok(u.pathname.includes(head))
      return JSON.stringify([
        { id: 5, context: 'test', status, creator: { login: creator } },
      ])
    }).check(head, 'test', 'ci')
  assert.equal(await status('ci', 'pending'), false)
  assert.equal(await status('ci', 'success'), true)
  await assert.rejects(status('dev', 'success'), /writer/)
  await assert.rejects(status('ci', 'failure'), /failed/)
})
test('an unchanged PR is reviewed against the complete pinned text snapshot', async () => {
  const calls = []
  const f = client((u) => {
    calls.push(u)
    if (u.pathname.endsWith('.diff')) return ''
    if (u.pathname.includes('/git/trees/')) return JSON.stringify({truncated: false, tree: [
      {path: 'server.mjs', type: 'blob', size: 10},
      {path: 'tests', type: 'tree'},
      {path: 'tests/http.test.mjs', type: 'blob', size: 10},
    ]})
    if (u.pathname.includes('/raw/')) {
      assert.equal(u.searchParams.get('ref'), head)
      return 'test body'
    }
    return JSON.stringify({...pr, base: {...pr.base, sha: head}})
  })
  const snapshot = await f.snapshot(id, 1, head, head, true)
  assert.match(snapshot, /no new changes/)
  assert.match(snapshot, /server.mjs\ntest body/)
  assert.match(snapshot, /tests\/http.test.mjs\ntest body/)
  assert.ok(calls.at(-1).pathname.endsWith('/pulls/1'))
})
test('empty changed diffs, incomplete trees and oversized unchanged snapshots cannot be approved', async () => {
  const f = (tree, body = '') => client((u) => {
    if (u.pathname.endsWith('.diff')) return ''
    if (u.pathname.includes('/git/trees/')) return JSON.stringify(tree)
    if (u.pathname.includes('/raw/')) return body
    return JSON.stringify({...pr, base: {...pr.base, sha: head}})
  })
  await assert.rejects(client(u => u.pathname.endsWith('.diff') ? '' : JSON.stringify(pr)).snapshot(id, 1, head, base, true), /manual_review/)
  await assert.rejects(f({truncated: true, tree: []}).snapshot(id, 1, head, head, true))
  await assert.rejects(f({truncated: false, tree: [{path: 'large', type: 'blob', size: 12001}]}).snapshot(id, 1, head, head, true), /review_limit/)
  await assert.rejects(f({truncated: false, tree: [{path: 'binary', type: 'blob', size: 1}]}, '\0').snapshot(id, 1, head, head, true), /review_limit/)
})
test('reconcile a merged PR, reject new head and never treat a successful job as a live version', async () => {
  const f = client((u, opt) => {
    assert.equal(opt.method, 'GET')
    return JSON.stringify({ ...pr, merged: true, merge_commit_sha: merge })
  })
  assert.equal(await f.merge(id, 1, head, base), merge)
  await assert.rejects(() => f.merge(id, 1, base, base), /head_changed/)
  assert.equal(
    await client(() => JSON.stringify({ version: '1', commit: head })).running(
      merge,
    ),
    null,
  )
  assert.deepEqual(
    await client(() => JSON.stringify({ version: '1', commit: merge })).running(
      merge,
    ),
    { version: '1', commit: merge },
  )
})
test('snapshot digest survives jsonb field reordering', () =>
  assert.equal(digest({ z: 1, a: 2 }), digest({ a: 2, z: 1 })))
