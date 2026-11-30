const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const vm = require('node:vm')
const ts = require('typescript')
const { JSDOM } = createRequire(require.resolve('jest-environment-jsdom'))('jsdom')

// Real React 18 shared controls and ShareDialog; clipboard behavior is simulated, not browser acceptance.
async function setup(t) {
  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', { url: 'https://view.test', pretendToBeVisual: true })
  const previous = new Map()
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLFormElement', 'HTMLButtonElement', 'HTMLSelectElement', 'NodeFilter', 'DocumentFragment', 'Event', 'KeyboardEvent', 'MouseEvent', 'FocusEvent', 'Node', 'Element', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  previous.set('IS_REACT_ACT_ENVIRONMENT', Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT'))
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const uiRequire = createRequire(require.resolve('@xpert-ai/plugin-shadcn-ui'))
  const React = uiRequire('react'), { act } = React
  const ui = await import('@xpert-ai/plugin-shadcn-ui'), i18nUi = await import('@xpert-ai/plugin-shadcn-ui/i18n')
  const root = uiRequire('react-dom/client').createRoot(document.getElementById('root'))
  const url = 'https://platform.test/artifacts/view/abc?token=exact%2Bvalue&version=1'
  const state = { published: { versionId: 'v1', versionNumber: 1, title: 'Dashboard' }, issues: [],
    link: { status: 'active', versionMode: 'latest', url } }
  const tokenState = { artifactId: 'dashboard', versionId: 'v1', versionNumber: 1, title: 'Dashboard', canShare: true,
    datasets: [{ key: 'sales', title: 'Regional sales', fields: ['Region', 'Amount'], controls: ['region'] }], link: null }
  const tokenCalls = []
  let clipboard = '', copyMode = 'success', copyCalls = 0, releaseRevoke
  document.execCommand = command => {
    assert.equal(command, 'copy')
    copyCalls++
    if (copyMode === 'throw') throw Error('Clipboard denied')
    if (copyMode === 'denied') return false
    const input = document.activeElement
    clipboard = input instanceof dom.window.HTMLInputElement
      ? input.value.slice(input.selectionStart, input.selectionEnd) : document.getSelection().toString()
    return true
  }
  const modules = new Map()
  function load(name) {
    if (modules.has(name)) return modules.get(name)
    const api = {}; modules.set(name, api)
    const path = require.resolve(`../src/remote/${name}`)
    const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true
    } }).outputText
    vm.runInNewContext(code, { exports: api, document: dom.window.document, console,
      require: id => {
        if (id === 'react') return React
        if (id === '@xpert-ai/plugin-shadcn-ui') return ui
        if (id === '@xpert-ai/plugin-shadcn-ui/i18n') return i18nUi
        if (id === './share-recipients') return { ShareRecipients: () => null }
        if (id === './group-grant-panel') return { GroupGrantPanel: () => null }
        if (id === './token-share-panel') return load('token-share-panel.tsx')
        if (id === './i18n') return load('i18n.ts')
        if (id.startsWith('./locales/')) return require(`../src/remote/${id}`)
        if (id === './bridge') return { captureViewScope: () => () => {}, requestHost: async (kind, request) => {
          if (kind === 'invokeClientCommand') {
            assert.equal(request.commandKey, 'artifact.token-shares.manage')
            tokenCalls.push(request.payload)
            if (request.payload.action === 'inspect') return { success: true, data: tokenState }
            if (request.payload.action === 'create') {
              assert.equal(request.payload.confirmed, true)
              assert.equal(request.payload.expectedLinkId, tokenState.link?.id ?? null)
              tokenState.link = { id: `link-${tokenCalls.length}`, slug: 'token-slug', versionId: 'v1', status: 'active', expiresAt: request.payload.expiresAt, url: 'https://platform.test/artifacts/open/token-slug' }
              return { success: true, data: { link: tokenState.link, url: tokenState.link.url + '#token=one-time-secret' } }
            }
            if (request.payload.action === 'revoke') {
              assert.equal(request.payload.expectedLinkId, tokenState.link.id)
              tokenState.link = null
              return { success: true, data: { success: true } }
            }
          }
          assert.equal(kind, 'executeAction')
          assert.equal(request.input.artifactId, 'dashboard')
          if (request.actionKey === 'revoke-share') {
            await new Promise(resolve => { releaseRevoke = resolve })
            return { success: true, data: { ...state, link: null } }
          }
          assert.equal(request.actionKey, 'share-status')
          return { success: true, data: state }
        } }
        return require(id)
      }
    }, { filename: path })
    return api
  }
  const render = async element => { await act(async () => root.render(element)) }
  const button = label => [...document.querySelectorAll('button')].find(element => element.textContent === label)
  const click = async element => { assert.ok(element); await act(async () => element.click()) }
  const input = () => document.getElementById('dashboard-share-url')
  async function share(locale = 'en') {
    await render(null)
    copyMode = 'success'; clipboard = 'previous clipboard'; copyCalls = 0
    const messages = load('i18n.ts').messages(locale)
    await render(React.createElement(load('share-dialog.tsx').ShareDialog, {
      artifactId: 'dashboard', versionId: 'v1', versions: [{ versionId: 'v1', versionNumber: 1 }], t: messages, onClose() {}
    }))
    assert.ok(input())
    return messages
  }
  async function tokenShare() {
    await render(null)
    copyMode = 'success'; copyCalls = 0
    const messages = load('i18n.ts').messages('en')
    await render(React.createElement(load('token-share-panel.tsx').TokenSharePanel, {
      artifactId: 'dashboard', versionId: 'v1', versions: [{ versionId: 'v1', versionNumber: 1 }], t: messages
    }))
    return messages
  }
  t.after(async () => {
    await act(async () => root.unmount())
    // Radix restores focus asynchronously; finish that cleanup before restoring DOM globals.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)) })
    dom.window.close()
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  return { React, ui, render, share, tokenShare, tokenState, tokenCalls, click, button, input, url,
    clipboard: () => clipboard, copyCalls: () => copyCalls,
    failCopy: mode => { copyMode = mode },
    releaseRevoke: async () => { await act(async () => releaseRevoke()) }
  }
}

test('shared Input refs and share-link copying', async t => {
  const app = await setup(t)
  await t.test('forwards object and callback refs to the native input under React 18', async () => {
    assert.match(app.React.version, /^18\./)
    const ref = app.React.createRef(), callbacks = []
    await app.render(app.React.createElement(app.ui.Input, { ref, value: 'select me', readOnly: true, 'aria-label': 'Ref input' }))
    const native = document.querySelector('input')
    assert.equal(ref.current, native)
    ref.current.focus(); ref.current.select()
    assert.equal(document.activeElement, native)
    assert.equal(native.value.slice(native.selectionStart, native.selectionEnd), 'select me')
    await app.render(null)
    assert.equal(ref.current, null)
    await app.render(app.React.createElement(app.ui.Input, { ref: node => callbacks.push(node), defaultValue: 'callback' }))
    assert.equal(callbacks[0], document.querySelector('input'))
    await app.render(null)
    assert.equal(callbacks.at(-1), null)
  })
  await t.test('first click copies the exact URL despite unrelated selection and clipboard contents', async () => {
    const labels = await app.share()
    const unrelated = document.createElement('span')
    unrelated.textContent = 'unrelated selected text'
    document.querySelector('[role="dialog"]').append(unrelated)
    const range = document.createRange(); range.selectNodeContents(unrelated)
    document.getSelection().removeAllRanges(); document.getSelection().addRange(range)
    app.input().setSelectionRange(3, 7)
    assert.equal(app.clipboard(), 'previous clipboard')
    await app.click(app.button(labels.copyLink))
    assert.equal(app.clipboard(), app.url)
    assert.equal(app.copyCalls(), 1)
    assert.ok(app.button(labels.copied))
    assert.equal(document.querySelector('[role="alert"]'), null)
    unrelated.remove()
  })
  for (const locale of ['en', 'zh-Hans', 'zh-Hant']) {
    await t.test(`denied copy shows localized manual-copy feedback and can retry (${locale})`, async () => {
      const labels = await app.share(locale)
      app.failCopy('denied')
      await app.click(app.button(labels.copyLink))
      assert.equal(app.clipboard(), 'previous clipboard')
      assert.equal(app.button(labels.copied), undefined)
      assert.equal(document.querySelector('[role="alert"]').textContent, labels.copyLinkFailed)
      assert.equal(app.input().value.slice(app.input().selectionStart, app.input().selectionEnd), app.url)
      assert.equal(app.input().disabled, false)
      app.failCopy('success')
      await app.click(app.button(labels.copyLink))
      assert.equal(app.clipboard(), app.url)
      assert.ok(app.button(labels.copied))
      assert.equal(document.querySelector('[role="alert"]'), null)
    })
  }
  await t.test('an exception after a successful copy clears the previous success', async () => {
    const labels = await app.share()
    await app.click(app.button(labels.copyLink))
    app.failCopy('throw')
    await app.click(app.button(labels.copied))
    assert.equal(app.button(labels.copied), undefined)
    assert.equal(document.querySelector('[role="alert"]').textContent, labels.copyLinkFailed)
  })
  await t.test('does not copy when selecting the full URL fails', async () => {
    const labels = await app.share()
    app.input().setSelectionRange(1, 2)
    app.input().select = () => {}
    await app.click(app.button(labels.copyLink))
    assert.equal(app.copyCalls(), 0)
    assert.equal(app.clipboard(), 'previous clipboard')
    assert.equal(document.querySelector('[role="alert"]').textContent, labels.copyLinkFailed)
  })
  await t.test('copy is unavailable while the link is being revoked', async () => {
    const labels = await app.share()
    await app.click(app.button(labels.revokeShare))
    assert.equal(app.button(labels.copyLink).disabled, true)
    await app.click(app.button(labels.copyLink))
    assert.equal(app.copyCalls(), 0)
    await app.releaseRevoke()
    assert.equal(app.input(), null)
  })
  await t.test('token consent is explicit, copying works, reopening hides the secret and rotation requires new consent', async () => {
    const labels = await app.tokenShare()
    assert.equal(app.button(labels.tokenShareCreate).disabled, true)
    assert.match(document.body.textContent, /Regional sales/)
    const checkboxes = () => [...document.querySelectorAll('[role="checkbox"]')]
    await app.click(checkboxes()[0])
    await app.click(checkboxes()[1])
    await app.click(app.button(labels.tokenShareCreate))
    assert.equal(app.tokenCalls.at(-1).expiresAt, null)
    const firstId = app.tokenState.link.id
    const secret = () => document.querySelector(`input[aria-label="${labels.tokenShareUrl}"]`)
    assert.ok(secret().value.endsWith('#token=one-time-secret'))
    await app.click(app.button(labels.copyLink))
    assert.equal(app.clipboard(), secret().value)
    assert.equal(checkboxes().length, 1, 'Consent is replaced by persisted authorization status')
    assert.match(document.querySelector('[role="status"]').textContent, new RegExp(labels.tokenShareAuthorized))
    assert.equal(app.button(labels.tokenShareRotate).disabled, false)
    await app.tokenShare()
    assert.equal(secret(), null)
    assert.ok(document.body.textContent.includes(labels.tokenShareHidden))
    assert.ok(document.querySelector('[role="status"]').textContent.includes(labels.tokenShareAuthorized))
    assert.equal(checkboxes()[0].getAttribute('aria-checked'), 'true', 'Reopening preserves the existing never-expire policy')
    const beforeRotation = app.tokenCalls.length
    await app.click(app.button(labels.tokenShareRotate))
    assert.equal(app.tokenCalls.length, beforeRotation, 'Opening confirmation does not change authority')
    assert.equal(app.button(labels.tokenShareRotateConfirm).disabled, true)
    assert.ok(document.querySelector('[role="alertdialog"]').textContent.includes('Regional sales'))
    assert.ok(document.querySelector('[role="alertdialog"]').textContent.includes(labels.shareNoExpiry))
    await app.click(document.querySelector('[role="alertdialog"] [role="checkbox"]'))
    await app.click(app.button(labels.cancel))
    assert.equal(app.tokenState.link.id, firstId)
    await app.click(app.button(labels.tokenShareRotate))
    assert.equal(app.button(labels.tokenShareRotateConfirm).disabled, true, 'Cancellation discards pending consent')
    await app.click(document.querySelector('[role="alertdialog"] [role="checkbox"]'))
    await app.click(app.button(labels.tokenShareRotateConfirm))
    assert.notEqual(app.tokenState.link.id, firstId)
    assert.equal(app.tokenCalls.at(-1).expectedLinkId, firstId)
    assert.ok(document.querySelector('[role="status"]').textContent.includes(labels.tokenShareAuthorized))
    await app.click(app.button(labels.revokeShare))
    await app.click(document.querySelector('[role="alertdialog"] button:last-child'))
    assert.equal(app.tokenState.link, null)
    assert.equal(secret(), null)
    assert.equal(app.button(labels.tokenShareCreate).disabled, true)
    assert.equal(document.querySelector('[role="status"]'), null)
  })
  await t.test('expired grants are not presented as active authorization', async () => {
    app.tokenState.link = { id: 'expired', slug: 's', versionId: 'v1', status: 'expired', expiresAt: '2020-01-01T00:00:00Z', url: 'https://platform.test/artifacts/open/s' }
    const labels = await app.tokenShare()
    assert.ok(document.querySelector('[role="status"]').textContent.includes(labels.tokenShareExpired))
    assert.ok(!document.querySelector('[role="status"]').textContent.includes(labels.tokenShareAuthorized))
    assert.equal(app.button(labels.tokenShareRotate).disabled, true)
  })
  await t.test('source permission failure blocks token creation but still permits revocation', async () => {
    app.tokenState.canShare = false
    app.tokenState.link = { id: 'unavailable-source', slug: 's', versionId: 'v1', status: 'active', expiresAt: null, url: 'https://platform.test/artifacts/token/s' }
    const labels = await app.tokenShare()
    assert.equal(app.button(labels.tokenShareRotate).disabled, true)
    assert.equal(app.button(labels.revokeShare).disabled, false)
    assert.ok(document.body.textContent.includes(labels.tokenSourceUnavailable))
  })
})
