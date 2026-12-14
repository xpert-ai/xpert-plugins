import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const { JSDOM } = createRequire(require.resolve('jest-environment-jsdom'))('jsdom')

test('the restricted library renders Markdown through the host read actions only', async () => {
  const { outputFiles } = await build({ entryPoints: ['remote/main.tsx'], bundle: true, write: false,
    platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' } })
  const dom = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only', pretendToBeVisual: true })
  const { window } = dom
  const document = window.document
  const page = { id: 'p', kind: 'page', title: 'Test page', version: 1, canWrite: false }
  const meta = { root: { id: 's', title: 'Library', version: 1 }, project: { id: 'project', title: 'Test' },
    role: 'viewer', canWrite: false, canManage: false, items: [page] }
  const init = { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'test', scopeRevision: 1 }
  const send = (message: object) => window.dispatchEvent(new window.MessageEvent('message', {
    source: window.parent, data: { ...init, ...message }
  }))
  const events: string[] = []
  window.postMessage = ({ type, requestId, actionKey, query }: { type: string; requestId: string; actionKey: string; query: object }) => {
    if (type === 'ready') send({ type: 'init', locale: 'en', manifest: { actions: [{ key: 'page.read' }, { key: 'folder.list' }] } })
    if (type === 'requestData') {
      events.push(Object.keys(query).join(','))
      send({ type: 'data', requestId, data: { items: [], meta } })
    }
    if (type === 'invokeClientCommand' || type === 'executeFileAction' || type === 'requestFileAccess') events.push(type)
    if (type !== 'executeAction') return
    events.push(actionKey)
    const data = actionKey === 'page.read'
      ? { markdown: [
          '## Published heading',
          '**Verified** ![hidden](https://example.invalid/image.png)',
          '| Priority | Action |\n| --- | --- |\n| P1 | Fix before merge |',
          '<script>bad()</script>'
        ].join('\n\n') }
      : { items: [], hasMore: false }
    send({ type: 'actionResult', requestId, result: { success: true, data } })
  }
  async function until(predicate: () => boolean) {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail(document.body.textContent)
  }
  try {
    window.eval(outputFiles[0].text)
    await until(() => !!document.querySelector('button.file-title') && events.includes('folder.list'))
    assert.doesNotMatch(document.body.textContent, /Trash|New|Upload/)
    document.querySelector('button.file-title').click()
    await until(() => !!document.querySelector('article .markdown-text h2'))
    assert.equal(document.querySelector('article strong').textContent, 'Verified')
    assert.equal(document.querySelector('article table th').textContent, 'Priority')
    assert.equal(document.querySelector('article table td:last-child').textContent, 'Fix before merge')
    assert.equal(document.querySelector('article img, article script, [contenteditable=true]'), null)
    assert.match(document.body.textContent, /Read only/)
    assert.deepEqual(events, ['parameters', 'folder.list', 'page.read'])

    // Navigation alone must neither enable member queries nor suppress an independent preview grant.
    const clientCommands = [{ key: 'workbench.content.resolve' }, { key: 'workbench.navigation.open' }]
    send({ type: 'init', locale: 'en', manifest: { actions: [{ key: 'page.read' }], clientCommands } })
    await until(() => events.length === 4 && !!document.querySelector('button.file-title'))
    document.querySelector('button.file-title').click()
    await until(() => !!document.querySelector('article strong'))
    assert.deepEqual(events.slice(3), ['parameters', 'page.read'])
    assert.doesNotMatch(document.body.textContent, /Trash|New|Upload|Download/)

    // Revoke the read without changing project or iframe. The previous body must disappear.
    send({ type: 'init', locale: 'en', manifest: { actions: [], clientCommands } })
    await until(() => events.length === 6 && !!document.querySelector('button.file-title'))
    document.querySelector('button.file-title').click()
    await until(() => !!document.querySelector('article [role=alert]'))
    assert.doesNotMatch(document.body.textContent, /Verified|Published heading/)
    assert.deepEqual(events.slice(5), ['parameters'])
  } finally { window.close() }
})
