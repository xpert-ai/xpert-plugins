import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import vm from 'node:vm'

test('repeated host init preserves in-flight actions; scope change cancels them and ignores stale replies', async () => {
  const bundle = await build({ entryPoints: ['remote/bridge.ts'], bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'bridge' })
  const sent: Array<Record<string, unknown>> = []
  let receive: ((event: { source: object; data: object }) => void) | undefined
  const parent = { postMessage: (message: Record<string, unknown>) => sent.push(message) }
  const sandbox = {
    window: { parent, innerHeight: 800, addEventListener: (_: string, handler: typeof receive) => { receive = handler }, removeEventListener() {} },
    document: { documentElement: { style: { setProperty() {} }, dataset: {}, classList: { toggle() {} } },
      getElementById: () => ({ textContent: '' }), createElement: () => ({ textContent: '' }), head: { appendChild() {} } },
    setTimeout, clearTimeout, DOMException
  }
  const context = vm.createContext(sandbox)
  vm.runInContext(bundle.outputFiles[0].text, context)
  vm.runInContext('var initCount = 0; var disconnect = bridge.connect(() => initCount++)', context)
  const send = (data: object) => receive?.({ source: parent, data: { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'view', scopeRevision: 1, manifest: { actions: [{ key: 'page.read' }] }, ...data } })
  send({ type: 'init' })
  await assert.rejects(vm.runInContext("bridge.action('item.edit', {})", context))
  await assert.rejects(vm.runInContext("bridge.download('private')", context))
  await assert.rejects(vm.runInContext("bridge.openDocument('private')", context))
  assert.equal(sent.some(message => ['executeAction', 'requestFileAccess', 'invokeClientCommand'].includes(String(message.type))), false)
  const pending: Promise<unknown> = vm.runInContext("bridge.action('page.read', { itemId: 'page' })", context)
  const request = sent.find(m => m.type === 'executeAction')
  send({ type: 'init', theme: { mode: 'dark' } })
  assert.equal(vm.runInContext('initCount', context), 1)
  send({ type: 'actionResult', requestId: request?.requestId, result: { success: true, data: 'saved' } })
  assert.equal(await pending, 'saved')
  const cancelled: Promise<unknown> = vm.runInContext("bridge.action('page.read', { itemId: 'page' })", context)
  const rejection = assert.rejects(cancelled, { name: 'AbortError' })
  send({ type: 'init', scopeRevision: 2 }); await rejection
  assert.equal(vm.runInContext('initCount', context), 2)
  const oldRead = vm.runInContext('bridge.data({})', context)
  const oldReadRejected = assert.rejects(oldRead, { name: 'AbortError' })
  send({ type: 'hostEvent', scopeRevision: 3, event: { type: 'view.context.changed', data: { revision: 3 } } })
  await oldReadRejected
  assert.equal(vm.runInContext('initCount', context), 3)
  const currentRead = vm.runInContext('bridge.data({})', context)
  const currentRequest = sent.at(-1)
  assert.equal(currentRequest?.scopeRevision, 3)
  send({ type: 'data', requestId: currentRequest?.requestId, scopeRevision: 3, data: 'current' })
  assert.equal(await currentRead, 'current')
  const preview = vm.runInContext("bridge.action('page.read', { itemId: 'page' })", context)
  const revoked = assert.rejects(preview, { name: 'AbortError' })
  const count = sent.filter(message => message.type === 'executeAction').length
  send({ type: 'init', scopeRevision: 3, manifest: { actions: [] } })
  await revoked
  await assert.rejects(vm.runInContext("bridge.action('page.read', { itemId: 'page' })", context))
  assert.equal(sent.filter(message => message.type === 'executeAction').length, count)
  vm.runInContext('disconnect()', context)
})
