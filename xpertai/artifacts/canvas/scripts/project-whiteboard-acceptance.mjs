// Local macOS smoke test. Use an isolated project and three test identities.
// Creates one persistent test board. Never log credentials, request bodies or share URLs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const fixturePath = process.env.CANVAS_E2E_FIXTURE
assert(fixturePath && process.env.XPERT_PLATFORM_PATH, 'Set CANVAS_E2E_FIXTURE and XPERT_PLATFORM_PATH')
assert.equal(statSync(fixturePath).mode & 0o077, 0, 'The fixture must be private')
const { project, org, users } = JSON.parse(readFileSync(fixturePath, 'utf8'))
assert([project, org].every(id => /^[0-9a-f-]{36}$/i.test(id)))
const hostImport = path => import(pathToFileURL(resolve(process.env.XPERT_PLATFORM_PATH, path)).href)
const { chromium } = await hostImport('node_modules/playwright/index.mjs')
const { requireAuthentication, createRequestHeaders } = await hostImport('tools/scripts/local-plugin-cli.mjs')
const apiUrl = process.env.XPERT_API_URL ?? 'http://localhost:3333/api'
const web = process.env.XPERT_WEB_URL ?? 'http://localhost:4300'
for (const url of [web, apiUrl]) assert(/^https?:\/\/(localhost|127\.0\.0\.1):\d+(\/api)?$/.test(url))
const keychain = 'xpert-spaces-test-password'
const title = 'Whiteboard ' + randomUUID()
const library = web + '/project/' + project + '/library?organizationId=' + org
const actions = apiUrl + '/view-hosts/project/' + project + '/views/canvas__canvas_board/actions/'
let step = 'authentication'
let board, ownerHeaders, browser
let publishing = false
const pass = message => console.log('PASS', message)

async function managedAction(action, input) {
  const result = await fetch(actions + action, {
    method: 'POST', headers: ownerHeaders, redirect: 'error',
    body: JSON.stringify({ input, targetId: input.documentId })
  })
  assert(result.ok)
  const body = await result.json()
  assert(body.success)
  return body.data
}

async function until(read, timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await read()
    if (value) return value
    await delay(150)
  }
  throw Error('Timeout')
}
const findFrame = (page, selector) => until(async () => {
  for (const frame of page.frames().slice(1)) {
    if (await frame.locator(selector).first().isVisible().catch(() => false)) return frame
  }
})

async function login(role) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 960 }, locale: 'zh-CN' })
  page.setDefaultTimeout(15000)
  const email = users[role].email
  await page.goto(web + '/auth/login', { waitUntil: 'domcontentloaded' })
  const password = page.locator('input[type=password]').first()
  await password.waitFor()
  assert(new URL(page.url()).origin === new URL(web).origin)
  await page.locator('input:not([type=password]):visible').first().fill(email)
  await password.fill(execFileSync('security', ['find-generic-password', '-s', keychain, '-a', email, '-w'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
  await password.press('Enter')
  await page.waitForURL(url => !url.pathname.includes('login'), { timeout: 30000 })
  await page.goto(library, { waitUntil: 'domcontentloaded' })
  const catalog = await findFrame(page, 'text=全部内容')
  await page.keyboard.press('Escape')
  for (let i = 0; i < 4; i++) {
    const button = page.getByRole('button', { name: /^(下一步|完成|我知道了|跳过)$/ }).first()
    if (await button.isVisible()) await button.click()
    await delay(150)
  }
  return { page, catalog }
}

async function open(role) {
  const { page, catalog } = await login(role)
  await catalog.getByText('白板', { exact: true }).first().click()
  await catalog.getByText(title, { exact: true }).first().click()
  const frame = await findFrame(page, '.tl-container')
  assert.equal(await frame.getByText('公开快照').count(), 0)
  return { page, frame }
}
const count = frame => frame.locator('.tl-shape[data-shape-type]').count()
async function draw({ page, frame }, x, y) {
  const canvas = frame.locator('[data-testid=canvas]').first()
  const box = await canvas.boundingBox()
  await canvas.click({ position: { x, y }, force: true })
  await page.keyboard.press('r')
  await page.mouse.move(box.x + x, box.y + y)
  await page.mouse.down()
  await page.mouse.move(box.x + x + 114, box.y + y + 82, { steps: 12 })
  await page.mouse.up()
  await page.keyboard.press('Escape')
}

try {
  const auth = await requireAuthentication({ apiUrl, username: users.owner.email, passwordKeychainService: keychain })
  ownerHeaders = createRequestHeaders({ scope: 'organization', orgId: org }, auth.token, auth.tenantId)
  browser = await chromium.launch({ args: ['--no-proxy-server'] })
  step = 'create and auto-open'
  const { page, catalog } = await login('owner')
  await catalog.getByRole('button', { name: '新建', exact: true }).click()
  await catalog.getByRole('menuitem', { name: '白板' }).click()
  await catalog.locator('#resource-title').fill(title)
  const [opened] = await Promise.all([
    page.waitForRequest(r => r.url().endsWith('/actions/open_document')),
    catalog.locator('#resource-title').press('Enter')
  ])
  board = opened.postDataJSON().input
  const frame = await findFrame(page, '.tl-container')
  await frame.locator('.cw-toolbar').getByText(title, { exact: true }).waitFor()
  assert.equal((await managedAction('board.publication', board)).publicationId, null)
  pass(step)
  step = 'open as editor'
  const editor = await open('editor')
  step = 'open as read-only member'
  const reader = await open('reader')
  step = 'two simultaneous writers and a read-only member'
  const counts = () => Promise.all([frame, editor.frame, reader.frame].map(count))
  assert.deepEqual(await counts(), [0, 0, 0])
  await Promise.all([draw({ page, frame }, 220, 230), draw(editor, 470, 340)])
  await until(async () => (await counts()).every(n => n === 2))
  await draw(reader, 255, 360)
  await delay(1200)
  assert.deepEqual(await counts(), [2, 2, 2])
  pass(step)
  step = 'publish, anonymous view and revoke'
  await frame.getByText('公开快照', { exact: true }).click()
  publishing = true
  await frame.getByText('确认公开当前页').click()
  const field = frame.locator('input[readonly]').first()
  const link = new URL(await field.inputValue())
  assert.equal(link.origin, new URL(apiUrl).origin)
  assert(!link.search && !link.username && !link.password)
  assert(/^\/artifacts\/share\/[a-zA-Z0-9]{32}$/.test(link.pathname) && !link.hash)
  const anonymous = await browser.newPage()
  assert.equal((await anonymous.goto(link.href)).status(), 200)
  await anonymous.locator('img').waitFor({ timeout: 10000 })
  assert(await anonymous.locator('img').evaluate(image => image.naturalWidth > 0))
  assert.equal(await anonymous.locator('iframe,input,button,canvas').count(), 0)
  await frame.getByText('撤销公开链接').click()
  await field.waitFor({ state: 'detached' })
  assert([404, 410].includes((await anonymous.reload()).status()))
  assert.equal((await managedAction('board.publication', board)).publicationId, null)
  pass(step)
} catch (error) {
  process.exitCode = 1
  const location = error.stack?.match(/project-whiteboard-acceptance\.mjs:\d+/)?.[0]
  console.error('FAIL', step, error.name, location ?? '')
} finally {
  try {
    if (publishing) {
      const { publicationId } = await managedAction('board.publication', board)
      if (publicationId) await managedAction('board.revoke', { ...board, previous: publicationId })
    }
  } catch {
    process.exitCode = 1
    console.error('Check the new test board for an outstanding publication.')
  }
  await browser?.close()
}
