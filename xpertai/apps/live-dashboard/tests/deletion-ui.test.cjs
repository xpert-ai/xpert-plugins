const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { randomUUID } = require('node:crypto')
const vm = require('node:vm')
const ts = require('typescript')
const { JSDOM } = createRequire(require.resolve('jest-environment-jsdom'))('jsdom')
const example = require('../examples/postgres-sales.json')

// Exercise the real picker/dialog and App with an in-memory host, without opening a browser.
async function setup(t) {
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', { url: 'https://view.test', pretendToBeVisual: true })
  const previous = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLFormElement', 'HTMLButtonElement', 'NodeFilter', 'DocumentFragment', 'SVGElement', 'HTMLSelectElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'FocusEvent', 'Node', 'Element', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  dom.window.HTMLElement.prototype.scrollIntoView = function () {}
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // The UI package may live in the parent pnpm workspace; use its React instance.
  const uiRequire = createRequire(require.resolve('@xpert-ai/plugin-shadcn-ui'))
  const React = uiRequire('react'), { act } = React
  const ui = await import('@xpert-ai/plugin-shadcn-ui'), i18nUi = await import('@xpert-ai/plugin-shadcn-ui/i18n')
  const { createRoot } = uiRequire('react-dom/client')
  let root, ready, created, scopeReset, rejectDelete = false, releaseDelete, holdOpen = false, releaseOpen
  const calls = [], navigation = [], selections = [], assistantRequests = [], viewRequests = []
  const projects = [{ id: randomUUID(), name: 'Project A' }, { id: randomUUID(), name: 'Project B' }]
  let currentProject = projects[0], navigationSuccess = true, projectContextVisible = true
  const projectNavigation = []
  let surface = 'legacy'
  let viewMode = 'draft'; const versionId = randomUUID()
  const items = [1, 2].map(n => ({ artifactId: randomUUID(), title: `Dashboard ${n}`, draftRevision: n,
    canDelete: true, isDraft: true, updatedAt: `2026-10-2${n}T01:00:00Z`,
    manifest: { ...example, id: randomUUID(), title: `Dashboard ${n}`, bindings: [], charts: [], tables: [], controls: [] } }))
  let dashboards = [...items], pickerProjects, pickerDashboards, excludeSelected = false, heldSearch, releasePicker, failedPage
  const pickerRequests = []
  const bridge = {
    startBridge: (callback, onCreated, onReset) => { ready = callback; created = onCreated; scopeReset = onReset; return () => {} },
    onPrepareClose: () => () => {}, isViewVisible: () => true, isWorkbenchPresentation: () => surface === 'shared', captureViewScope: () => () => {},
    selectDashboard: async target => { selections.push(target) },
    navigateDashboard: async (_target, id) => { navigation.push(id) },
    requestHost: async (kind, request) => {
      if (kind === 'requestData') {
        viewRequests.push(request.query)
        const id = request.query.parameters.artifactId
        const mode = request.query.parameters.mode ?? viewMode
        const saved = dashboards.find(item => item.artifactId === id) ?? dashboards[0]
        const response = { meta: { currentProject: projectContextVisible ? currentProject : undefined, dashboards: excludeSelected ? dashboards.filter(item => item.artifactId !== id) : dashboards, selectedDashboard: id ? saved : undefined, sources: [], access: { project: surface !== 'legacy', canEdit: true, canManage: true, canReadDraft: true, archived: false }, mode, navigationTarget: { target: 'workbench.view', viewKey: 'live-dashboard__live-dashboard' },
          ...(id || dom.window.__DASHBOARD_READ_ONLY__ ? { saved: mode === 'published' ? { ...saved, isDraft: false, versionId, versionNumber: 1, draftRevision: undefined } : saved, versions: [] } : {}) } }
        if (holdOpen) {
          holdOpen = false
          await new Promise(resolve => { releaseOpen = resolve })
        }
        return response
      }
      if (kind === 'invokeClientCommand' && request.commandKey === 'workbench.content.resolve') return { success: true, navigation: { target: 'workbench.view', viewKey: 'live-dashboard__dashboard', selectionId: request.payload.resourceId, parameters: { contentId: request.payload.resourceId } } }
      if (kind === 'invokeClientCommand' && request.commandKey === 'workbench.navigation.open') { projectNavigation.push(request.payload); return { success: navigationSuccess } }
      if (kind === 'invokeClientCommand' && request.commandKey === 'assistant.chat.send_message') { assistantRequests.push({ ...request.payload, selection: selections.at(-1), projectId: projectContextVisible ? currentProject.id : undefined }); return { success: true } }
      if (kind === 'executeAction' && ['projects', 'dashboards', 'available-dashboards'].includes(request.actionKey)) {
        pickerRequests.push(request)
        const { search } = request.input
        const page = request.input.page ?? (Number(request.input.cursor ?? 0) / 20 + 1)
        const source = request.actionKey === 'projects' ? pickerProjects ?? projects : pickerDashboards ?? dashboards
        const matches = source.filter(item => `${item.name ?? item.title ?? ''}`.toLowerCase().includes(search.toLowerCase()))
        if (request.actionKey !== 'projects' && page === failedPage) { failedPage = undefined; throw Error('OFFLINE') }
        const result = { success: true, data: { items: matches.slice((page - 1) * 20, page * 20), page, hasMore: matches.length > page * 20, canEdit: true, mode: 'draft' } }
        if (request.actionKey !== 'projects' && search === heldSearch) {
          heldSearch = undefined
          await new Promise(resolve => { releasePicker = resolve })
        }
        if (request.actionKey === 'available-dashboards') return { success: true, data: {
          ...result.data, sharedAvailable: true, nextCursor: result.data.hasMore ? String(page * 20) : null,
          items: result.data.items.map(dashboard => ({ resource: { kind: 'project-content', id: dashboard.artifactId }, title: dashboard.title,
            projectId: request.input.projectId, access: { canOpen: true, canEdit: true, analysis: 'none' }, dashboard }))
        } }
        return result
      }
      if (kind === 'executeAction') {
        calls.push(request)
        assert.equal(request.actionKey, 'delete')
        if (rejectDelete) throw Error('ARTIFACT_DRAFT_CONFLICT')
        await new Promise(resolve => { releaseDelete = resolve })
        dashboards = dashboards.filter(item => item.artifactId !== request.input.artifactId)
        return { success: true, data: { artifactId: request.input.artifactId } }
      }
      return { success: true }
    }
  }
  const modules = new Map()
  function load(name) {
    if (modules.has(name)) return modules.get(name)
    const api = {}; modules.set(name, api)
    const path = require.resolve(`../src/remote/${name}`)
    const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
      // Match the remote bundle's classic JSX transform, including its React import requirement.
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true
    } }).outputText
    vm.runInNewContext(code, { exports: api, window: dom.window, document: dom.window.document, console, Error,
      require: id => {
        if (id === 'react') return React
        if (id === '@xpert-ai/plugin-shadcn-ui') return ui
        if (id === '@xpert-ai/plugin-shadcn-ui/i18n') return i18nUi
        if (id === '@xpert-ai/plugin-sdk/artifact-document') return { installArtifactDocumentFramePolicy() {} }
        if (id === 'react-dom/client') return { createRoot: element => { root = createRoot(element); return root } }
        if (id === './bridge') return bridge
        if (id === './open-dashboard-tab') return load('open-dashboard-tab.ts')
        if (id.endsWith('.css')) return {}
        if (id === './html-dashboard') return { HtmlDashboard: React.forwardRef(() => null) }
        if (id === './standard-dashboard') return { StandardDashboard: () => null }
        if (['./sources-panel', './import-dialog', './import-targets'].includes(id)) return load(id.slice(2) + '.tsx')
        if (id === './evidence-app') return { EvidenceApp: () => null }
        if (id === './library-app') return { LibraryApp: () => null }
        if (id === './library-gateway') return load('library-gateway.ts')
        if (id === './share-dialog') return { ShareDialog: () => null }
        if (id === './i18n') return load('i18n.ts')
        if (id === './toolbar-menu') return load('toolbar-menu.tsx')
        if (id === './discovered-dashboard-column') return load('discovered-dashboard-column.tsx')
        if (id === './dashboard-discovery-data') return load('dashboard-discovery-data.ts')
        if (id === './dashboard-status-badge') return load('dashboard-status-badge.tsx')
        if (id === './dashboard-picker') return load('dashboard-picker.tsx')
        if (id === './save-progress') return load('save-progress.ts')
        if (id === './picker-data') return load('picker-data.ts')
        if (id === './dashboard-starter') return load('dashboard-starter.tsx')
        if (id.startsWith('./locales/')) return require(`../src/remote/${id}`)
        return require(id.startsWith('../lib/') ? id.replace('../lib/', '../dist/lib/') : id)
      }
    }, { filename: path })
    return api
  }
  const flush = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)) }) }
  const click = async element => { assert.ok(element); await act(async () => { if (element.matches('[data-slot=dropdown-menu-trigger]')) element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); else element.click() }); await flush() }
  const button = label => [...document.querySelectorAll('button,[role=menuitem],[role=menuitemradio]')].find(element => element.getAttribute('aria-label') === label || element.textContent === label)
  const picker = () => document.querySelector('[aria-label="Select project and dashboard"]')
  const dialog = () => document.querySelector('[role="alertdialog"]')
  t.after(async () => {
    await act(async () => root?.unmount()); await flush(); dom.window.close()
    for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
    delete globalThis.ResizeObserver; delete globalThis.IS_REACT_ACT_ENVIRONMENT
  })
  async function reset(readOnly = false, mode = 'draft', outsideFirstPage = false, requestedSurface = 'legacy', personalScope = false) {
    surface = requestedSurface
    projectContextVisible = !personalScope
    dom.window.__DASHBOARD_SINGLE__ = surface === 'document'
    excludeSelected = outsideFirstPage
    viewMode = mode
    await act(async () => root?.unmount())
    modules.clear(); dashboards = [...items]; calls.length = 0; navigation.length = 0; selections.length = 0; assistantRequests.length = 0
    pickerProjects = undefined; pickerDashboards = undefined; pickerRequests.length = 0; heldSearch = undefined; failedPage = undefined
    rejectDelete = false; holdOpen = false; releaseOpen = undefined; currentProject = projects[0]; projectNavigation.length = 0; navigationSuccess = true; viewRequests.length = 0
    dom.window.__DASHBOARD_READ_ONLY__ = readOnly
    document.body.innerHTML = '<div id="root"></div>'
    await act(async () => load('main.tsx'))
    await act(async () => ready('en-US', readOnly || personalScope ? {} : { selectionId: items[0].artifactId }))
    await flush()
  }
  return { reset, projects, projectNavigation, pickerRequests, assistantRequests,
    holdSearch: value => { heldSearch = value },
    failPage: value => { failedPage = value },
    finishPicker: async () => { await act(async () => releasePicker()); await flush() },
    scrollBottom: async label => {
      const list = document.querySelector(`section[aria-label="${label}"] [cmdk-list]`)
      Object.defineProperties(list, { scrollTop: { configurable: true, value: 100 }, clientHeight: { configurable: true, value: 200 }, scrollHeight: { configurable: true, value: 300 } })
      await act(async () => list.dispatchEvent(new dom.window.Event('scroll', { bubbles: true }))); await flush()
    },
    setPickerFixtures: (p, d) => { pickerProjects = p; pickerDashboards = d },
    fill: async (label, value) => {
      const input = document.querySelector(`input[aria-label="${label}"]`)
      await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)) })
    },
    failNavigation: () => { navigationSuccess = false },
    hostProjectChange: async () => { currentProject = projects[1]; dashboards = []; await act(async () => { scopeReset(); ready('en-US', { parameters: { picker: 'dashboards' } }) }); await flush() },
    items, versionId, calls, navigation, selections, click, button, picker, dialog, viewRequests,
    revise: (id, revision) => { dashboards = dashboards.map(item => item.artifactId === id ? { ...item, draftRevision: revision, title: `Updated r${revision}`, manifest: { ...item.manifest, title: `Updated r${revision}` } } : item) },
    failDelete: value => { rejectDelete = value },
    finishDelete: async () => { await act(async () => releaseDelete()); await flush() },
    notify: async (id, hold = false) => { holdOpen = hold; await act(async () => created(id)); await flush() },
    finishOpen: async () => { await act(async () => releaseOpen()); await flush() },
    remaining: () => dashboards
  }
}

test('dashboard deletion UI', async t => {
  const harness = await setup(t)
  await t.test('picker shows draft and published version badges without changing selection', async () => {
    await harness.reset()
    harness.setPickerFixtures(harness.projects, [
      harness.items[0],
      { ...harness.items[1], isDraft: false, versionId: harness.versionId, versionNumber: 3 },
      { ...harness.items[0], artifactId: randomUUID(), title: 'New edit', versionId: harness.versionId, versionNumber: 3 },
      { artifactId: randomUUID(), title: 'Published only', isDraft: false, versionNumber: 2 }
    ])
    await harness.click(harness.picker())
    const rows = [...document.querySelectorAll('section[aria-label="Available dashboards"] [role=option]')]
    assert.deepEqual(rows.map(row => row.querySelector('[data-slot=badge]').textContent),
      ['Working draft', 'Published v3', 'Working draft', 'Published v2'])
    assert.equal(rows[0].getAttribute('aria-current'), 'true')
    await harness.click(rows[1])
    assert.equal(harness.selections.at(-1).artifactId, harness.items[1].artifactId)
  })
  await t.test('a successful draft receipt reloads metadata and exact Assistant revision without navigating', async () => {
    await harness.reset()
    const id = harness.items[0].artifactId
    harness.revise(id, 4)
    await harness.notify(id)
    assert.match(document.querySelector('header').textContent, /Updated r4/)
    assert.equal(harness.selections.at(-1).draftRevision, 4)
    assert.equal(harness.selections.at(-1).artifactId, id)
    assert.equal(harness.navigation.length, 0)
  })
  await t.test('a receipt for another dashboard does not replace the selected dashboard', async () => {
    await harness.reset()
    harness.revise(harness.items[1].artifactId, 5)
    await harness.notify(harness.items[1].artifactId)
    assert.equal(harness.selections.at(-1).artifactId, harness.items[0].artifactId)
    assert.doesNotMatch(document.querySelector('header').textContent, /Updated r5/)
  })
  await t.test('a new draft receipt preserves an explicitly selected published version', async () => {
    await harness.reset(false, 'published')
    harness.revise(harness.items[0].artifactId, 6)
    await harness.notify(harness.items[0].artifactId)
    assert.equal(harness.selections.at(-1).versionId, harness.versionId)
    assert.doesNotMatch(document.querySelector('header').textContent, /Updated r6/)
  })
  await t.test('new-dashboard Assistant action clears the previous edit target and retains the current project', async () => {
    await harness.reset()
    await harness.click(harness.picker())
    await harness.click(harness.button('New dashboard'))
    assert.match(document.body.textContent, /Choose data to start your dashboard/)
    assert.match(document.body.textContent, /Template library/)
    await harness.click(harness.button('Analyze with Assistant'))
    assert.equal(harness.assistantRequests.at(-1).selection, null)
    assert.equal(harness.assistantRequests.at(-1).projectId, harness.projects[0].id)
    assert.match(harness.assistantRequests.at(-1).text, /data/)
    assert.equal(harness.calls.length, 0, 'starting analysis does not save or publish a dashboard directly')
  })
  await t.test('personal-scope starter opens each library without sending and reports navigation failures', async () => {
    await harness.reset(false, 'draft', false, 'legacy', true)
    assert.match(document.body.textContent, /Choose data to start your dashboard/)
    const buttons = [...document.querySelectorAll('[data-slot=card] button')]
    assert.equal(buttons.length, 3)
    for (const [index, page] of ['data', 'templates', 'explore'].entries()) {
      await harness.click(buttons[index])
      assert.deepEqual(JSON.parse(JSON.stringify(harness.projectNavigation.at(-1))), {
        target: 'workbench.view', viewKey: `live-dashboard-library__${page}`, parameters: {}
      })
    }
    assert.equal(harness.assistantRequests.length, 0)
    assert.equal(harness.calls.length, 0)
    harness.failNavigation()
    await harness.click(buttons[0])
    assert.match(document.querySelector('[role=alert]').textContent, /DASHBOARD_NAVIGATION_FAILED/)
    assert.ok(buttons.every(button => !button.disabled))
  })
  await t.test('project preview loads its dashboards and commits navigation only after choosing a dashboard', async () => {
    await harness.reset()
    const projectPicker = harness.picker
    assert.match(projectPicker().textContent, /Project A/)
    for (const name of ['Copy to project', 'Production and review', 'Recycle bin', 'View published']) assert.equal(harness.button(name), undefined)
    await harness.click(projectPicker())
    await harness.click([...document.querySelectorAll('[role="option"]')].find(item => item.textContent === 'Project B'))
    assert.equal(harness.projectNavigation.length, 0)
    assert.equal(harness.pickerRequests.at(-1).input.projectId, harness.projects[1].id)
    await harness.click([...document.querySelectorAll('[role="option"]')].find(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 2'))
    assert.equal(harness.projectNavigation.at(-1).projectId, harness.projects[1].id)
    assert.equal(harness.projectNavigation.at(-1).target, 'assistant.project')
    assert.equal(harness.projectNavigation.at(-1).selectionId, harness.items[1].artifactId)
    assert.match(projectPicker().textContent, /Project A/, 'no optimistic project change before host authorization')
    await harness.hostProjectChange()
    assert.match(projectPicker().textContent, /Project B/)
    assert.doesNotMatch(harness.picker().textContent, /Dashboard 1/)
    await harness.click(harness.button('New dashboard'))
    assert.equal(harness.projectNavigation.length, 1, 'selection/new navigation must not race a separate picker-dismiss navigation')
    assert.equal(harness.navigation.at(-1), undefined)
  })
  await t.test('failed project navigation preserves the active project and dashboard', async () => {
    await harness.reset(); harness.failNavigation()
    await harness.click(harness.picker())
    await harness.click([...document.querySelectorAll('[role="option"]')].find(item => item.textContent === 'Project B'))
    await harness.click([...document.querySelectorAll('[role="option"]')].find(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 2'))
    assert.match(document.querySelector('[role="alert"]').textContent, /Could not switch project/)
    assert.match(harness.picker().textContent, /Dashboard 1/)
    assert.match(harness.picker().textContent, /Project A/)
  })
  await t.test('published selection reaches Assistant context and editing selects its draft', async () => {
    await harness.reset(false, 'published')
    assert.deepEqual(JSON.parse(JSON.stringify(harness.selections.at(-1))), { artifactId: harness.items[0].artifactId, versionId: harness.versionId })
    await harness.click(harness.button('More actions')); await harness.click(harness.button('Edit working draft'))
    assert.deepEqual(JSON.parse(JSON.stringify(harness.selections.at(-1))), { artifactId: harness.items[0].artifactId, draftRevision: harness.items[0].draftRevision })
  })
  await t.test('authenticated share opens the host-resolved target without editor context or navigation', async () => {
    await harness.reset(true, 'published')
    assert.equal(document.querySelector('h1').textContent, harness.items[0].title)
    assert.equal(harness.picker(), null)
    assert.deepEqual(harness.selections, [])
    assert.deepEqual(harness.navigation, [])
    assert.equal(harness.button('Refresh'), undefined, 'read-only refresh belongs to the dashboard menu')
    assert.ok(document.querySelector('header [aria-label="Dashboard menu"]'))
    await harness.click(harness.button('Dashboard menu'))
    assert.ok(document.querySelector('[role="menu"]'))
    for (const label of ['Edit working draft', 'Import dashboard file', 'Team sharing', 'Delete dashboard']) {
      assert.equal(harness.button(label), undefined)
    }
    const before = harness.viewRequests.length
    await harness.click(harness.button('Refresh'))
    assert.equal(harness.viewRequests.length, before + 1)
    assert.equal(harness.viewRequests.at(-1).parameters.versionId, harness.versionId)
    assert.equal(document.querySelector('[role="menu"]'), null)
    assert.deepEqual(harness.selections, [])
    assert.deepEqual(harness.navigation, [])
  })
  await t.test('search and new dashboard are inside the cascade; extra operations are in More', async () => {
    await harness.reset()
    assert.equal(harness.button('New dashboard'), undefined)
    assert.equal(harness.button('Edit working draft'), undefined)
    assert.equal(harness.button('Import dashboard file'), undefined)
    assert.doesNotMatch(document.querySelector('header').textContent, /Editing Dashboard/)
    assert.match(document.querySelector('header').textContent, /Draft r1/)
    await harness.click(harness.picker())
    assert.ok(document.querySelector('input[placeholder="Search available dashboards…"]'))
    assert.ok(harness.button('New dashboard'))
    await harness.click(harness.button('New dashboard'))
    assert.match(harness.picker().textContent, /Project A/)
    assert.match(harness.picker().textContent, /Choose a dashboard/)
    assert.equal(harness.selections.at(-1), null)
    await harness.click(harness.button('More actions'))
    assert.ok(harness.button('Import dashboard file'))
    assert.equal(harness.button('Delete dashboard'), undefined)
  })
  await t.test('two columns search and paginate independently and keep the active project highlighted', async () => {
    await harness.reset()
    const projects = [...harness.projects, ...Array.from({length: 20}, (_, i) => ({id: randomUUID(), name: `Extra project ${i}`}))]
    const dashboards = Array.from({length: 23}, (_, i) => ({artifactId: randomUUID(), title: `Board ${String(i).padStart(2, '0')}`}))
    harness.setPickerFixtures(projects, dashboards)
    await harness.click(harness.picker())
    assert.ok(document.querySelector('section[aria-label="Project"] input[aria-label="Search projects"]'))
    assert.ok(document.querySelector('section[aria-label="Available dashboards"] input[aria-label="Search available dashboards…"]'))
    assert.match(document.querySelector('[data-current=true]').textContent, /Project A/)
    assert.equal(document.querySelector('[data-current=true]').getAttribute('aria-current'), 'true')
    assert.match(document.querySelector('section[aria-label=Project] [aria-selected=true]').textContent, /Project A/)
    const count = label => document.querySelectorAll(`section[aria-label="${label}"] [role=option]`).length
    assert.equal(count('Project'), 20); assert.equal(count('Available dashboards'), 20)
    assert.equal(harness.button('Next page'), undefined)
    await harness.fill('Search available dashboards…', 'Board 22')
    assert.equal(count('Available dashboards'), 1, 'search finds an item from a page that has never been loaded')
    await harness.fill('Search available dashboards…', '')
    await harness.scrollBottom('Project')
    assert.equal(count('Project'), 22); assert.equal(count('Available dashboards'), 20)
    await harness.scrollBottom('Available dashboards')
    assert.equal(count('Available dashboards'), 23)
    const before = harness.pickerRequests.length
    await harness.scrollBottom('Available dashboards')
    assert.equal(harness.pickerRequests.length, before, 'the final page never refetches')
    await harness.fill('Search available dashboards…', 'Board 22')
    assert.equal(count('Available dashboards'), 1); assert.equal(count('Project'), 22)
    assert.equal(harness.pickerRequests.at(-1).input.cursor, undefined)
    assert.equal(document.querySelector('section[aria-label="Available dashboards"] [role=option] p').textContent, 'Board 22')
    await harness.fill('Search projects', 'Project B')
    assert.equal(count('Project'), 1)
    assert.equal(document.querySelector('input[aria-label="Search available dashboards…"]').value, 'Board 22')
    assert.equal(harness.projectNavigation.length, 0, 'search and scrolling never switch scope')
  })
  await t.test('late search results cannot replace a newer query, and append failure can retry without losing rows', async () => {
    await harness.reset()
    const dashboards = Array.from({ length: 23 }, (_, index) => ({ artifactId: randomUUID(), title: `Board ${index}` }))
    harness.setPickerFixtures(harness.projects, dashboards)
    await harness.click(harness.picker())
    harness.failPage(2)
    await harness.scrollBottom('Available dashboards')
    assert.equal(document.querySelectorAll('section[aria-label="Available dashboards"] [role=option]').length, 20)
    assert.match(document.querySelector('section[aria-label="Available dashboards"] [role=alert]').textContent, /Could not load dashboards/)
    await harness.click(document.querySelector('section[aria-label="Available dashboards"] [role=alert]').parentElement.querySelector('button'))
    assert.equal(document.querySelectorAll('section[aria-label="Available dashboards"] [role=option]').length, 23)
    harness.holdSearch('Board 1')
    await harness.fill('Search available dashboards…', 'Board 1')
    await harness.fill('Search available dashboards…', 'Board 2')
    const titles = () => [...document.querySelectorAll('section[aria-label="Available dashboards"] [role=option]')].map(item => item.querySelector('p')?.textContent ?? item.textContent)
    assert.deepEqual(titles(), ['Board 2', 'Board 20', 'Board 21', 'Board 22'])
    await harness.finishPicker()
    assert.deepEqual(titles(), ['Board 2', 'Board 20', 'Board 21', 'Board 22'])
  })
  await t.test('More deletion confirms the current identity and preserves the selection on failure', async () => {
    await harness.reset()
    const { items, calls, navigation, selections, click, button, picker, dialog, failDelete, finishDelete, remaining } = harness
    await click(button('More actions')); await click(button('Delete dashboard'))
    assert.match(dialog().textContent, /Dashboard 1/)
    assert.match(dialog().textContent, new RegExp(items[0].artifactId))
    await click(button('Cancel')); assert.equal(calls.length, 0)
    await click(button('More actions')); await click(button('Delete dashboard'))
    failDelete(true); await click(button('Delete dashboard'))
    assert.match(dialog().textContent, /ARTIFACT_DRAFT_CONFLICT/)
    assert.match(picker().textContent, /Dashboard 1/)
    await click(button('Cancel')); failDelete(false)
    await click(button('More actions')); await click(button('Delete dashboard')); await click(button('Delete dashboard'))
    assert.equal(button('Deleting…').disabled, true)
    await finishDelete()
    assert.equal(dialog(), null)
    assert.match(picker().textContent, /Choose a dashboard/)
    assert.equal(selections.at(-1), null)
    assert.equal(navigation.at(-1), undefined)
    assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1).input)), { artifactId: items[0].artifactId, expectedRevision: 1, confirmed: true })
    assert.equal(remaining().length, 1)
    await click(picker())
    assert.ok(![...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 1'))
    assert.ok([...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 2'))
  })
  await t.test('a published dashboard outside the first list page can be deleted with its current draft revision', async () => {
    await harness.reset(false, 'published', true)
    await harness.click(harness.button('More actions')); await harness.click(harness.button('Delete dashboard'))
    assert.match(harness.dialog().textContent, /Dashboard 1/)
    await harness.click(harness.button('Delete dashboard')); await harness.finishDelete()
    assert.equal(harness.calls.at(-1).input.expectedRevision, 1)
    assert.equal(harness.remaining().length, 1)
  })
  await t.test('picker deletion can cancel or remove an unselected dashboard without opening it', async () => {
    await harness.reset()
    const { click, picker, button, dialog, calls, items } = harness
    await click(picker()); await click(button('Delete dashboard “Dashboard 2”'))
    assert.match(dialog().textContent, /Dashboard 2/)
    await click(button('Cancel')); assert.equal(calls.length, 0)
    await click(picker()); await click(button('Delete dashboard “Dashboard 2”'))
    await click(button('Delete dashboard')); await harness.finishDelete()
    assert.equal(calls.at(-1).input.artifactId, items[1].artifactId)
    assert.match(picker().textContent, /Dashboard 1/)
    assert.equal(harness.selections.at(-1).artifactId, items[0].artifactId)
    await click(picker())
    assert.equal(button('Delete dashboard “Dashboard 2”'), undefined)
  })
  await t.test('picker hides delete for dashboards without deletion permission or a revision', async () => {
    await harness.reset()
    harness.setPickerFixtures(harness.projects, [
      { ...harness.items[0], canDelete: false }, { ...harness.items[1], draftRevision: undefined }
    ])
    await harness.click(harness.picker())
    assert.equal(harness.button('Delete dashboard “Dashboard 1”'), undefined)
    assert.equal(harness.button('Delete dashboard “Dashboard 2”'), undefined)
  })
  await t.test('an empty dashboard is labeled unsaved without exposing deletion', async () => {
    await harness.reset()
    harness.setPickerFixtures(harness.projects, [
      harness.items[0], { ...harness.items[1], isEmpty: true, isDraft: false, canDelete: false, draftRevision: undefined }
    ])
    await harness.click(harness.picker())
    const row = document.querySelector('section[aria-label="Available dashboards"] [role=option][aria-label="Dashboard 2"]')
    assert.equal(row.querySelector('[data-slot=badge]').textContent, 'Not saved')
    assert.equal(harness.button('Delete dashboard “Dashboard 2”'), undefined)
  })

  for (const hold of [false, true]) {
    await t.test(`deletion clears the same dashboard with an Assistant update ${hold ? 'deferred during deletion' : 'loaded before deletion'}`, async () => {
      await harness.reset()
      const { items, navigation, selections, click, button, picker, finishDelete, notify, viewRequests } = harness
      await click(button('More actions')); await click(button('Delete dashboard'))
      if (!hold) await notify(items[0].artifactId)
      await click(button('Delete dashboard'))
      const requestsBeforeReceipt = viewRequests.length
      if (hold) {
        await notify(items[0].artifactId)
        assert.equal(viewRequests.length, requestsBeforeReceipt, 'a save receipt waits for the pending delete')
      }
      await finishDelete()
      assert.match(picker().textContent, /Choose a dashboard/)
      assert.equal(!!document.querySelector('header .toolbar-version'), false)
      assert.equal(selections.at(-1), null)
      assert.equal(navigation.at(-1), undefined)
      await click(picker())
      assert.ok(![...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 1'))
      assert.ok([...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 2'))
    })

    await t.test(`deletion does not select another dashboard on a late Assistant update ${hold ? 'still loading' : 'finished opening'}`, async () => {
      await harness.reset()
      const { items, navigation, selections, click, button, picker, finishDelete, notify, finishOpen } = harness
      await click(button('More actions')); await click(button('Delete dashboard')); await click(button('Delete dashboard'))
      await notify(items[1].artifactId, hold)
      await finishDelete()
      if (hold) await finishOpen()
      assert.match(picker().textContent, /Choose a dashboard/)
      assert.equal(selections.at(-1), null)
      assert.equal(navigation.at(-1), undefined)
      await click(picker())
      assert.ok(![...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 1'), 'an older open response must not restore the deleted list entry')
      assert.ok([...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 2'))
    })
  }

  await t.test('a failed deletion still allows subsequent Assistant updates', async () => {
    await harness.reset()
    const { items, selections, click, button, picker, dialog, failDelete, notify } = harness
    await click(button('More actions')); await click(button('Delete dashboard'))
    failDelete(true)
    await click(button('Delete dashboard'))
    assert.match(dialog().textContent, /ARTIFACT_DRAFT_CONFLICT/)
    await click(button('Cancel'))
    await notify(items[0].artifactId)
    assert.match(picker().textContent, /Dashboard 1/)
    assert.equal(selections.at(-1).artifactId, items[0].artifactId)
    await click(picker())
    assert.ok([...document.querySelectorAll('[role=option]')].some(item => (item.querySelector('p')?.textContent ?? item.textContent) === 'Dashboard 1'))
  })
})


test('dashboard workbench surfaces', async t => {
  const h = await setup(t)
  await t.test('project collection opens the resolved document tab, without embedding another editor', async () => {
    await h.reset(false, 'draft', false, 'collection')
    assert.deepEqual(JSON.parse(JSON.stringify(h.projectNavigation[0])), { target: 'workbench.view', viewKey: 'live-dashboard__live-dashboard', parameters: {} }, 'consume legacy selection so reopening the same card routes again')
    assert.equal(h.projectNavigation.at(-1).viewKey, 'live-dashboard__dashboard')
    assert.equal(h.projectNavigation.at(-1).parameters.contentId, h.items[0].artifactId)
    assert.equal(h.selections.length, 0)
  })
  await t.test('single document owns its toolbar and ignores another dashboard receipt', async () => {
    await h.reset(false, 'draft', false, 'document')
    assert.equal(h.picker(), null)
    assert.match(document.querySelector('header').textContent, /Dashboard 1/)
    h.revise(h.items[1].artifactId, 9)
    await h.notify(h.items[1].artifactId)
    assert.equal(h.selections.at(-1).artifactId, h.items[0].artifactId)
    h.revise(h.items[0].artifactId, 3)
    await h.notify(h.items[0].artifactId)
    assert.match(document.querySelector('header').textContent, /Updated r3/)
  })
})
