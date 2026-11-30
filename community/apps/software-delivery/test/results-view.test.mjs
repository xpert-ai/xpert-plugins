import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Results } from '../dist/view.js'

const context = () => ({
  hostType: 'agent', hostId: randomUUID(), tenantId: randomUUID(), organizationId: randomUUID(),
  userId: randomUUID(), runtimeScope: { projectId: randomUUID() },
})

test('delivery results are discoverable as a ChatKit iframe and serve the packaged entry after project authorization', async () => {
  const c = context(), reads = []
  const view = new Results({ readable: async scope => reads.push(scope) }, {})
  const manifest = view.getViewManifests(c, 'agent.workbench')[0]
  // ChatKit intentionally excludes generic table manifests from its workbench.
  assert.equal(manifest.view.type, 'remote_component')
  assert.equal(manifest.view.component.isolation, 'iframe')
  assert.equal(manifest.workbench.menu.enabled, true)
  const entry = await view.getRemoteComponentEntry(c, 'results', manifest.view.component)
  assert.match(entry.html, /<div id="root">/)
  assert.match(entry.html, /resultsTitle/)
  assert.deepEqual(reads, [{ projectId: c.runtimeScope.projectId, actor: {
    userId: c.userId, tenantId: c.tenantId, organizationId: c.organizationId,
  } }])
  await assert.rejects(view.getRemoteComponentEntry(c, 'results', { entry: 'settings' }))
  await assert.rejects(view.getRemoteComponentEntry({ ...c, hostType: 'integration' }, 'results', { entry: 'results' }))
  await assert.rejects(new Results({ readable: async () => { throw Error('denied') } }, {})
    .getRemoteComponentEntry(c, 'results', { entry: 'results' }), /denied/)
})

test('same-title requests retain distinct case identities and immutable review history in result rows', async () => {
  const c = context(), caseId = randomUUID(), secondId = randomUUID(), roundId = randomUUID(), nodeId = randomUUID(), workId = randomUUID()
  const old = { origin: 'review', number: 9, head: 'a'.repeat(40), summary: 'Fix the missing behavior.' }
  const result = { kind: 'review', verdict: 'pass', number: 9, head: 'b'.repeat(40), summary: 'Behavior and tests satisfy the requirement.' }
  const view = new Results({
    readable: async () => {},
    cases: { findBy: async query => {
      assert.equal(query.coordinator, c.hostId)
      return [{ id: caseId, brief: 'Identical request', instance: randomUUID() }, { id: secondId, brief: 'Identical request' }]
    } },
    caps: { require: () => ({ graph: async () => ({ roundId, round: { sequence: 2 }, attentions: [], nodes: [{
      id: nodeId, projection: { nodeKey: 'review', title: 'Independent review', kind: 'agent', state: { applicability: 'selected', lifecycle: 'completed' } },
    }] }) }) },
    feedback: async () => [old],
    work: { findBy: async () => [{ id: workId, nodeId, result }] },
  }, {})
  const data = await view.getViewData(c, 'results')
  assert.equal(new Set(data.items.map(row => row.caseKey)).size, 2)
  const history = data.items.filter(row => row.caseKey === caseId)
  assert.deepEqual(history.map(row => [row.candidate, row.summary]), [
    ['#9 · ' + old.head, old.summary], ['#9 · ' + result.head, result.summary],
  ])
  assert.equal(history[0].actions, undefined)
  assert.deepEqual(history[1].actions, ['return-empty-pr'])
  assert.equal(history[1].id, workId)
  assert.ok(data.items.every(row => row.pluginVersion === data.meta.runningPluginVersion))
})
