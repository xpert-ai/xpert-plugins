import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import vm from 'node:vm'

test('retained editors adopt context revisions, cancel old requests and do not remount or replay writes', async () => {
  const output = await build({ entryPoints: ['remote/bridge.ts'], bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'bridge' })
  const sent: Array<{ type: string; scopeRevision?: number; requestId?: string }> = []
  let receive: ((event: { source: object; data: object }) => void) | undefined
  const parent = { postMessage: (message: typeof sent[number]) => sent.push(message) }
  const context = vm.createContext({ window: { parent, innerHeight: 800, addEventListener: (_: string, handler: typeof receive) => { receive = handler }, removeEventListener() {} },
    document: { documentElement: { style: { setProperty() {} }, dataset: {}, classList: { toggle() {} } }, getElementById: () => ({ textContent: '' }), head: { appendChild() {} } }, setTimeout, clearTimeout, DOMException })
  vm.runInContext(output.outputFiles[0].text, context)
  vm.runInContext('var mounts = 0; var changes = 0; var disconnect = bridge.connect(() => mounts++); bridge.onContextChanged(() => changes++)', context)
  const send = (data: object, source = parent) => receive?.({ source, data: { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'view', scopeRevision: 1, ...data } })
  send({ type: 'init', initialQuery: { selectionId: 'document' } })
  const pending: Promise<unknown> = vm.runInContext("bridge.action('document.update', {})", context)
  const oldRequest = sent.at(-1)
  const rejected = assert.rejects(pending, { name: 'AbortError' })
  const changed = { type: 'hostEvent', scopeRevision: 2, event: { type: 'view.context.changed', data: { revision: 2 } } }
  send(changed, {})
  assert.equal(vm.runInContext('changes', context), 0)
  send(changed); await rejected
  send(changed)
  send({ ...changed, instanceId: 'unrelated', event: { type: 'view.context.changed', data: { revision: 3 } } })
  send({ ...changed, event: { type: 'view.context.changed', data: { revision: 1 } } })
  assert.equal(vm.runInContext('changes', context), 1)
  assert.equal(vm.runInContext('mounts', context), 1)
  assert.equal(sent.filter(message => message.type === 'executeAction').length, 1)
  send({ type: 'actionResult', requestId: oldRequest?.requestId, result: { success: true, data: 'stale' } })
  const current: Promise<unknown> = vm.runInContext("bridge.action('document.session', {})", context)
  const request = sent.at(-1)
  assert.equal(request?.scopeRevision, 2)
  send({ type: 'actionResult', scopeRevision: 2, requestId: request?.requestId, result: { success: true, data: 'current' } })
  assert.equal(await current, 'current')
  send({ type: 'init', scopeRevision: 3, initialQuery: { selectionId: 'document' } })
  assert.equal(vm.runInContext('changes', context), 2)
  assert.equal(vm.runInContext('mounts', context), 1)
  vm.runInContext('disconnect()', context)
})
