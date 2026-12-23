import { dirname } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const { JSDOM } = createRequire(require.resolve('jest-environment-jsdom'))('jsdom')

test('the restricted library renders Markdown through the host read actions only', async context => {
  const { outputFiles } = await build({ entryPoints: ['remote/main.tsx'], bundle: true, write: false,
    platform: 'browser', format: 'iife',
    alias: { react: dirname(require.resolve('react/package.json')), 'react-dom': dirname(require.resolve('react-dom/package.json')) },
    define: { 'process.env.NODE_ENV': '"production"' } })
  const dom = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only', pretendToBeVisual: true })
  const { window } = dom
  const document = window.document
  const page = { id: 'p', kind: 'page', title: 'Test page '.repeat(20), version: 1, canWrite: false }
  const folder = { id: 'folder', kind: 'folder', title: 'Empty folder', version: 1, canWrite: false }
  const resource = { ...page, kind: 'resource', resourceRevision: 'current' }
  const meta = { root: { id: 's', title: 'Library', version: 1 }, project: { id: 'project', title: 'Test' },
    role: 'viewer', canWrite: false, canManage: false, items: [
      page,
      { ...resource, id: 'q', title: 'Current', preview: { kind: 'outline', revision: 'current', lines: ['Current outline'] } },
      { ...resource, id: 'r', title: 'Outdated', preview: { kind: 'outline', revision: 'old', lines: ['Stale outline'] } },
      { ...resource, id: 's', title: 'Blank', preview: { kind: 'outline', revision: 'current', lines: [' '] } }
    ] }
  const init = { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'test', scopeRevision: 1 }
  const send = (message: object) => window.dispatchEvent(new window.MessageEvent('message', {
    source: window.parent, data: { ...init, ...message }
  }))
  const events: string[] = []
  const initializations: unknown[] = []
  window.postMessage = ({ type, requestId, actionKey, query, input }: { input?: { parentId?: string }; type: string; requestId: string; actionKey: string; query: object }) => {
    if (type === 'ready') send({ type: 'init', locale: 'en', manifest: { actions: [{ key: 'page.read' }, { key: 'folder.list' }] } })
    if (type === 'requestData') {
      events.push(Object.keys(query).join(','))
      send({ type: 'data', requestId, data: { items: [], meta } })
    }
    if (type === 'invokeClientCommand' || type === 'executeFileAction' || type === 'requestFileAccess') events.push(type)
    if (type !== 'executeAction') return
    events.push(actionKey)
    if (actionKey === 'space.initialize') {
      initializations.push(input)
      meta.items.push({ ...page, title: meta.root.title })
    }
    const data = actionKey === 'page.read'
      ? { markdown: [
          '## Published heading',
          '**Verified** ![hidden](https://example.invalid/image.png)',
          '| Priority | Action |\n| --- | --- |\n| P1 | Fix before merge |',
          '<script>bad()</script>'
        ].join('\n\n') }
      : { items: input?.parentId ? [] : [folder], hasMore: false }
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
    assert.equal(document.querySelectorAll('button.space-label').length, 0)
    await context.test('the space title stays outside the collapsible navigation card', async () => {
      const toggle = document.querySelector('button[aria-controls="space-navigation"]')
      const card = document.querySelector('#space-navigation[data-slot="card"]')
      assert.equal(document.querySelector('.space-name .space-label').textContent, meta.root.title)
      assert.ok(card.querySelector('nav [aria-current="page"]'))
      assert.ok(!card.querySelector('.space-label'))
      toggle.click()
      await until(() => card.dataset.open === 'true')
      assert.equal(toggle.getAttribute('aria-expanded'), 'true')
      toggle.click()
      await until(() => card.dataset.open === 'false')
      assert.equal(toggle.getAttribute('aria-expanded'), 'false')
    })
    await context.test('the grid preserves full names and menus and displays only current, nonempty outlines without reading pages', async () => {
      assert.equal(document.querySelector('.library-table .file-title').title, page.title)
      document.querySelector('button[aria-label="Grid view"]').click()
      await until(() => !!document.querySelector('.item-grid'))
      assert.equal(document.querySelector('.item-card .file-title').title, page.title)
      assert.equal(document.querySelectorAll('.item-card button[aria-haspopup="menu"]').length, meta.items.length)
      assert.equal(document.querySelectorAll('.item-outline').length, 1)
      assert.equal(document.querySelector('.item-outline').textContent, 'Current outline')
      assert.doesNotMatch(document.body.textContent, /Stale outline/)
      assert.deepEqual(events, ['parameters', 'folder.list'])
      document.querySelector('button[aria-label="List view"]').click()
      await until(() => !!document.querySelector('.library-table'))
    })
    await context.test('an empty directory remains navigable without an ineffective expand button', async () => {
      const expand = 'button[aria-label="Expand Empty folder"]'
      await until(() => !!document.querySelector(expand))
      document.querySelector(expand).click()
      await until(() => !document.querySelector('.folder-row [aria-expanded]'))
      assert.ok(document.querySelector('.folder-row button[title="Empty folder"]'))
      assert.deepEqual(events, ['parameters', 'folder.list', 'folder.list'])
    })
    events.length = 0
    document.querySelector('button.file-title').click()
    await until(() => !!document.querySelector('article .markdown-text h2'))
    assert.equal(document.querySelector('article strong').textContent, 'Verified')
    assert.equal(document.querySelector('article table th').textContent, 'Priority')
    assert.equal(document.querySelector('article table td:last-child').textContent, 'Fix before merge')
    assert.equal(document.querySelectorAll('article img, article script, [contenteditable=true]').length, 0)
    assert.match(document.body.textContent, /Read only/)
    assert.deepEqual(events, ['page.read'])

    // Navigation alone must neither enable member queries nor suppress an independent preview grant.
    const clientCommands = [{ key: 'workbench.content.resolve' }, { key: 'workbench.navigation.open' }]
    send({ type: 'init', locale: 'en', manifest: { actions: [{ key: 'page.read' }], clientCommands } })
    await until(() => events.length === 2 && !!document.querySelector('button.file-title'))
    document.querySelector('button.file-title').click()
    await until(() => !!document.querySelector('article strong'))
    assert.deepEqual(events.slice(1), ['parameters', 'page.read'])
    assert.doesNotMatch(document.body.textContent, /Trash|New|Upload|Download/)

    // Revoke the read without changing project or iframe. The previous body must disappear.
    send({ type: 'init', locale: 'en', manifest: { actions: [], clientCommands } })
    await until(() => events.length === 4 && !!document.querySelector('button.file-title'))
    document.querySelector('button.file-title').click()
    await until(() => !!document.querySelector('article [role=alert]'))
    assert.doesNotMatch(document.body.textContent, /Verified|Published heading/)
    assert.deepEqual(events.slice(3), ['parameters'])

    await context.test('only the first writable empty library requests a starter, not refresh, navigation or filtered results', async () => {
      const manifest = { actions: ['space.update', 'space.initialize', 'library.sync', 'item.create'].map(key => ({ key })) }
      meta.items.length = 0
      events.length = 0
      send({ type: 'init', locale: 'en', manifest })
      await until(() => events.length === 3 && !!document.querySelector('.empty-message'))
      assert.deepEqual(events, ['parameters', 'library.sync', 'parameters'])
      assert.equal(document.querySelectorAll('button.space-label').length, 0)

      meta.canWrite = true
      meta.canManage = true
      const initialQuery = { parameters: { presentation: 'navigation' } }
      events.length = 0
      send({ type: 'init', locale: 'en', manifest, initialQuery })
      await until(() => events.length === 3 && !!document.querySelector('.compact-navigation'))
      assert.equal(initializations.length, 0)

      events.length = 0
      send({ type: 'init', locale: 'zh-Hans', manifest, initialQuery: {} })
      await until(() => !!document.querySelector('button.file-title'))
      assert.deepEqual(events, ['parameters', 'space.initialize', 'parameters'])
      assert.deepEqual(JSON.parse(JSON.stringify(initializations)), [{ spaceId: meta.root.id, locale: 'zh-Hans' }])
      assert.equal(document.querySelector('button.file-title').title, meta.root.title)
      assert.ok(document.querySelector('button.space-label'))
      send({ type: 'init', locale: 'en', manifest, initialQuery: {} })
      await until(() => !!document.querySelector('button[aria-label="Refresh list"]'))
      meta.items.length = 0
      document.querySelector('button[aria-label="Refresh list"]').click()
      await until(() => events.length === 5 && !!document.querySelector('.empty-message'))
      assert.deepEqual(events.slice(-2), ['library.sync', 'parameters'])
      Array.from<HTMLButtonElement>(document.querySelectorAll('nav button')).find(button => button.textContent === 'Page')!.click()
      await until(() => events.length === 6)
      assert.equal(initializations.length, 1)
    })
  } finally { window.close() }
})
