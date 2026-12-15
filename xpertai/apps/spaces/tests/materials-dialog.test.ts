import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import vm from 'node:vm'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import type { MaterialsDialog } from '../remote/materials-dialog'
import { MAX_FILE_BYTES } from '../src/file-size'

const require = createRequire(import.meta.url)
const { JSDOM } = createRequire(require.resolve('jest-environment-jsdom'))('jsdom')
// Keep real dialog state, localization and error mapping; replace only presentation primitives and transport.
const mocks = {
  '@xpert-ai/plugin-shadcn-ui': `import React from 'react';
    const Box=({children})=>React.createElement('div',null,children);
    export const Button=({children,variant,...props})=>React.createElement('button',props,children);
    export const Input=React.forwardRef((props,ref)=>React.createElement('input',{...props,ref}));
    export const TabsContent=({children,value})=>value==='local'?React.createElement(Box,null,children):null;
    export const TabsTrigger=Box, Tabs=Box, TabsList=Box, Label=Box, Checkbox=Box,
      Select=Box, SelectTrigger=Box, SelectValue=Box, SelectContent=Box, SelectItem=Box,
      DialogFooter=Box, Dialog=Box, DialogContent=Box, DialogHeader=Box, DialogTitle=Box,
      DialogDescription=Box, FileText=Box, Upload=Box, Search=Box, Info=Box;`,
  './bridge': `export const upload=(input,file)=>fixture.upload(file); export const action=async()=>({items:[],total:0});`,
  './create-dialog': `export const FolderSelect=()=>null;`
}

async function harness() {
  const dom = new JSDOM('<div id="root"></div>')
  const previous = new Map(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  let closed = 0, refreshed = 0
  const calls: string[] = []
  const fixture: { upload: (file: File) => Promise<void> } = { upload: async file => { calls.push(file.name); throw new Error('spaces.conflict') } }
  const output = await build({ stdin: { contents: `export {MaterialsDialog} from './remote/materials-dialog'; export {i18n} from './remote/i18n'`, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', external: ['react', 'react-dom'],
    plugins: [{ name: 'presentation-and-transport', setup(build) {
      build.onResolve({ filter: /.*/ }, args => args.path in mocks ? { path: args.path, namespace: 'fixture' } : undefined)
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path as keyof typeof mocks], loader: 'js' }))
    } }] })
  const module = { exports: {} }
  vm.runInNewContext(output.outputFiles[0].text, { module, exports: module.exports, require, fixture, Error, setTimeout, clearTimeout })
  const { MaterialsDialog: Dialog, i18n } = module.exports as { MaterialsDialog: typeof MaterialsDialog; i18n: typeof import('../remote/i18n').i18n }
  i18n.setLocale('zh-Hans')
  const root = createRoot(dom.window.document.getElementById('root'))
  const act = async (work: () => void) => React.act(async () => { work(); await Promise.resolve() })
  await act(() => root.render(React.createElement(Dialog, {
    canUpload: true, canCollect: false,
    root: { id: 'space', title: 'Test', version: 1 }, items: [], parentId: '', editors: [], busy: false,
    onClose: () => { closed++ }, onDone: async () => { refreshed++ }, run: async work => { await work() }
  })))
  assert.doesNotMatch(dom.window.document.body.textContent, new RegExp(i18n.t('materials.assistantArtifacts')))
  return {
    calls, fixture, i18n, get closed() { return closed }, get refreshed() { return refreshed },
    get alert() { return dom.window.document.querySelector('[role="alert"]')?.textContent },
    choose: async (files: Array<{ name: string; size: number }>) => act(() => {
      const input = dom.window.document.querySelector('input[type="file"]')
      Object.defineProperty(input, 'files', { configurable: true, value: files })
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    }),
    submit: async () => act(() => {
      const button = [...dom.window.document.querySelectorAll('button')].find(button => button.textContent === i18n.t('materials.add'))
      assert.ok(button); button.click()
    }),
    close: async () => { await act(() => root.unmount()); dom.window.close(); for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key)
    } }
  }
}

test('duplicate upload failures stay visible inside the local-file dialog', async () => {
  const h = await harness()
  try {
    await h.choose([{ name: 'duplicate.txt', size: 1 }]); await h.submit()
    assert.equal(h.alert, h.i18n.t('error.conflict'))
    assert.deepEqual(h.calls, ['duplicate.txt'])
    assert.equal(h.closed, 0); assert.equal(h.refreshed, 0)
  } finally { await h.close() }
})

test('empty and oversized files block the whole selection before any upload starts', async () => {
  for (const [size, key] of [[0, 'materials.emptyFile'], [MAX_FILE_BYTES + 1, 'materials.fileTooLarge']] as const) {
    const h = await harness()
    try {
      await h.choose([{ name: 'valid.txt', size: 1 }, { name: 'invalid.txt', size }]); await h.submit()
      assert.equal(h.alert, h.i18n.t(key))
      assert.deepEqual(h.calls, [])
      assert.equal(h.closed, 0)
    } finally { await h.close() }
  }
})

test('retrying a partially completed selection does not upload successful files again', async () => {
  const h = await harness()
  try {
    let fail = true
    h.fixture.upload = async file => { h.calls.push(file.name); if (file.name === 'second.txt' && fail) throw new Error('spaces.conflict') }
    await h.choose([{ name: 'first.txt', size: MAX_FILE_BYTES }, { name: 'second.txt', size: 1 }]); await h.submit()
    assert.equal(h.closed, 0)
    fail = false; await h.submit()
    assert.deepEqual(h.calls, ['first.txt', 'second.txt', 'second.txt'])
    assert.equal(h.alert, undefined)
    assert.equal(h.closed, 1); assert.equal(h.refreshed, 1)
  } finally { await h.close() }
})
