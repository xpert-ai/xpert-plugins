import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import vm from 'node:vm'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import type * as Yjs from 'yjs'
import type { useDocument } from '../remote/use-document'

const require = createRequire(import.meta.url)
const Y: typeof Yjs = require('yjs')
const { JSDOM } = createRequire(require.resolve('jest-environment-jsdom'))('jsdom')
const mocks = {
  './i18n': `import {useState} from 'react'; export const t=x=>x; export const i18n={message:x=>x,error:x=>new Error(x)}; export const useMessage=()=>useState('');`,
  './bridge': `export const action=(...args)=>fixture.action(...args); export const command=async()=>({}); export const onEditorEvent=()=>()=>{}; export const closePrepared=()=>{}; export const onContextChanged=listener=>{fixture.context=listener;return()=>{fixture.context=undefined}};`,
  './presence': `export const platformAwareness=()=>({sync(){},destroy(){}});`,
  '../src/schema': `export const SCHEMA_VERSION=1;`,
  'socket.io-client': `export const io=()=>{const socket={on:(event,listener)=>{socket[event]=listener}};fixture.sockets.push(socket);return socket};`,
  '@xpert-ai/plugin-sdk/collaboration-client': `
    export const base64ToBytes=x=>Uint8Array.from(Buffer.from(x,'base64'));
    export const bytesToBase64=x=>Buffer.from(x).toString('base64');
    export const createSocketIoTransportAdapter=x=>x;
    export const createCollaborationPresenceStore=()=>({upsert(){},replace(){},remove(){},clear(){}});
    export const createCollaborationClient=options=>({remoteOrigin:'remote',connect(){options.onConnectionChange('connected')},disconnect(){options.onConnectionChange('disconnected')}});`
}

async function harness(access: 'read' | 'write' = 'write') {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://test.example' })
  const previous = new Map(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  let epoch = 1, text = 'original', current: ReturnType<typeof useDocument> | undefined
  const calls: string[] = [], timers = new Map<() => void, number>()
  const fixture: { sockets: Array<{ disconnect?: (reason: string) => void; connect_error?: () => void }>; context?: () => void; action: (key: string) => Promise<unknown> } = {
    sockets: [], action: async key => {
      calls.push(key)
      if (key === 'document.update') return { materializationStatus: 'ready' }
      const doc = new Y.Doc(); doc.getText('test').insert(0, text)
      const stateBase64 = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'); doc.destroy()
      return { document: { id: 'resource', projectId: 'project', path: 'page.md', title: 'Page', modelKey: 'markdown', schemaVersion: 1, epoch,
        headRevisionId: 'revision', fileHash: 'hash', sequence: 1, status: 'ready' }, stateBase64, markdown: text, blocks: [], canWrite: true, externalChange: false,
        session: { sessionId: 'session', clientKey: 'key', documentId: 'document', namespace: 'test', connectionUrl: 'https://test.example', access,
          expiresAt: Date.now() + 3600000, actor: { presenceId: 'actor', displayName: 'Tester', color: '#000000', actorType: 'user' } } }
    }
  }
  const bundle = await build({ entryPoints: ['remote/use-document.ts'], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react', 'yjs', 'y-protocols/awareness'],
    plugins: [{ name: 'transport-fixture', setup(build) {
      build.onResolve({ filter: /.*/ }, args => args.path in mocks ? { path: args.path, namespace: 'fixture' } : undefined)
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path as keyof typeof mocks], loader: 'js' }))
    } }] })
  const module = { exports: {} }
  const sandbox = vm.createContext({ module, exports: module.exports, require, fixture, Buffer, Uint8Array, Error, URL, window: dom.window,
    setTimeout: (callback: () => void, delay: number) => { timers.set(callback, delay); return callback }, clearTimeout: (callback: () => void) => timers.delete(callback),
    setInterval: (callback: () => void) => callback, clearInterval() {} })
  vm.runInContext(bundle.outputFiles[0].text, sandbox)
  const hook = (module.exports as { useDocument: typeof useDocument }).useDocument
  function Probe() { current = hook('resource'); return null }
  const root = createRoot(dom.window.document.getElementById('root'))
  const act = async (fn: () => void) => { await React.act(async () => { fn(); await Promise.resolve() }) }
  await act(() => root.render(React.createElement(Probe)))
  assert.equal(current?.error, '', String(current?.error))
  return {
    get value() { assert.ok(current); return current }, calls, fixture, act,
    restore: async () => {
      epoch++; text = 'restored'
      await act(() => {
        fixture.sockets.at(-1)?.disconnect?.('io server disconnect')
        for (const [callback, delay] of [...timers]) if (delay === 1000) { timers.delete(callback); callback() }
      })
    },
    close: async () => { await act(() => root.unmount()); dom.window.close(); for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key)
    } }
  }
}

test('a clean restored epoch replaces the Y.Doc without merging old history or sending a write', async () => {
  const h = await harness()
  try {
    const old = h.value.doc
    assert.equal(old.getText('test').toString(), 'original')
    await h.restore()
    assert.notEqual(h.value.doc, old)
    assert.equal(h.value.doc.getText('test').toString(), 'restored')
    assert.equal(h.value.state?.document.epoch, 2)
    assert.equal(h.value.connection, 'connected')
    assert.equal(h.value.error, '')
    assert.equal(h.calls.includes('document.update'), false)
  } finally { await h.close() }
})

test('an in-flight save cannot mark a retained draft saved or replay it after context changes', async () => {
  const h = await harness()
  try {
    const originalAction = h.fixture.action
    let acknowledge: ((value: unknown) => void) | undefined
    h.fixture.action = key => key === 'document.update' ? new Promise(resolve => {
      h.calls.push(key); acknowledge = resolve
    }) : originalAction(key)
    const old = h.value.doc
    await h.act(() => old.getText('test').insert(0, 'draft '))
    const saving = h.value.flush()
    await h.act(() => h.fixture.context?.())
    await h.act(() => acknowledge?.({ materializationStatus: 'ready' }))
    assert.equal(await saving, false)
    assert.equal(h.value.doc, old)
    assert.equal(h.value.dirty, true)
    assert.equal(h.value.error, 'editor.contextChanged')
    assert.equal(await h.value.flush(), false)
    assert.equal(h.calls.filter(key => key === 'document.update').length, 1)
    assert.equal(h.calls.filter(key => key === 'document.read').length, 0)
  } finally { await h.close() }
})

test('an unsaved restored epoch retains the draft and refuses to flush into the new version', async () => {
  const h = await harness()
  try {
    const old = h.value.doc
    await h.act(() => old.getText('test').insert(0, 'draft '))
    // Reconnect directly; pending edits must remain buffered until the epoch is checked.
    const before = h.calls.filter(key => key === 'document.update').length
    await h.restore()
    assert.equal(h.value.doc, old)
    assert.equal(h.value.doc.getText('test').toString(), 'draft original')
    assert.equal(h.value.dirty, true)
    assert.equal(h.value.connection, 'disconnected')
    assert.equal(await h.value.flush(), false)
    assert.equal(h.calls.filter(key => key === 'document.update').length, before)
  } finally { await h.close() }
})

test('scope changes reconnect clean documents and preserve dirty drafts without replaying writes', async () => {
  for (const dirty of [false, true]) {
    const h = await harness()
    try {
      const old = h.value.doc
      await h.act(() => { if (dirty) old.getText('test').insert(0, 'draft '); h.fixture.context?.() })
      assert.equal(h.calls.includes('document.update'), false)
      if (dirty) {
        assert.equal(h.value.doc, old)
        assert.equal(h.value.doc.getText('test').toString(), 'draft original')
        assert.equal(await h.value.flush(), false)
        assert.equal(h.value.error, 'editor.contextChanged')
      } else {
        assert.notEqual(h.value.doc, old)
        assert.equal(h.value.connection, 'connected')
      }
    } finally { await h.close() }
  }
})

test('editing needs a write session and a live connection, and a clean retry reconnects', async () => {
  for (const access of ['read', 'write'] as const) {
    const h = await harness(access)
    try {
      assert.equal(h.value.writable, access === 'write')
      await h.act(() => h.fixture.sockets.at(-1)?.connect_error?.())
      assert.equal(h.value.writable, false)
      assert.equal(h.value.connection, 'disconnected')
      await h.act(() => h.value.retry())
      assert.equal(h.value.connection, 'connected')
      assert.equal(h.value.writable, access === 'write')
      assert.equal(h.calls.includes('document.update'), false)
    } finally { await h.close() }
  }
})
