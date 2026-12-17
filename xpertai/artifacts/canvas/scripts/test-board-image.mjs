// Browser regression for ChatKit's opaque iframe. Run with XPERT_PLATFORM_PATH
// pointing at a local platform checkout with Playwright Chromium installed.
import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { PNG } from 'pngjs'

assert(process.env.XPERT_PLATFORM_PATH)
const { chromium } = await import(pathToFileURL(resolve(process.env.XPERT_PLATFORM_PATH, 'node_modules/playwright/index.mjs')).href)
const { outputFiles } = await build({
  stdin: {
    resolveDir: dirname(dirname(fileURLToPath(import.meta.url))),
    loader: 'tsx',
    contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { Tldraw, toRichText } from 'tldraw'
      import 'tldraw/tldraw.css'
      import { boardImage } from './src/lib/remote-components/canvas-workbench/src/board-image'
      async function check(editor) {
        const shape = (x, text) => ({
          type: 'geo', x, y: -100, props: { w: 200, h: 90, color: 'blue', richText: toRichText(text) }
        })
        editor.createShapes([shape(-600, '选书'), shape(400, '复盘')])
        editor.selectAll()
        editor.setCamera({ x: 0, y: 0, z: 3 }, { immediate: true })
        const before = editor.getCamera()
        const image = await boardImage(editor)
        parent.postMessage({ image, camera: editor.getCamera() === before,
          selected: editor.getSelectedShapeIds().length, roots: document.querySelectorAll('.tl-container').length }, '*')
      }
      createRoot(document.getElementById('root')).render(<Tldraw hideUi
        onMount={editor => { void check(editor).catch(error => parent.postMessage({ error: error.message }, '*')) }} />)
    `
  },
  bundle: true, write: false, outdir: 'out', platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.svg': 'text', '.woff2': 'dataurl' }
})
const js = outputFiles.find(f => f.path.endsWith('.js')).text
const css = outputFiles.find(f => f.path.endsWith('.css')).text
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.route('https://**/*', route => route.abort())
  await page.setContent('<iframe sandbox="allow-scripts" width="600" height="400"></iframe>')
  const result = await page.evaluate(({ js, css }) => new Promise((done, fail) => {
    const frame = document.querySelector('iframe')
    const timeout = setTimeout(() => fail(new Error('No image from sandbox')), 20000)
    window.addEventListener('message', async event => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return
      const { image, error, ...state } = event.data
      if (error) return fail(new Error(error))
      if (!image) return
      clearTimeout(timeout)
      done({ ...state, data: Array.from(new Uint8Array(await image.arrayBuffer())) })
    })
    frame.srcdoc = '<!doctype html><style>' + css + '</style><div id="root" style="height:380px"></div><script>' +
      js.replaceAll('</script', '<\\/script') + '</script>'
  }), { js, css })
  assert(result.camera && result.selected === 2 && result.roots === 1)
  const png = PNG.sync.read(Buffer.from(result.data))
  assert.equal(png.width, 2496)
  assert.equal(png.height, 276)
  // Both offscreen labels must contain dark glyphs inside the blue cards.
  for (const center of [248, 2248]) {
    let ink = 0
    for (let y = 90; y < 186; y++) for (let x = center - 100; x < center + 100; x++) {
      const i = (y * png.width + x) * 4
      if (png.data[i + 3] && Math.max(png.data[i], png.data[i + 1], png.data[i + 2]) < 120) ink++
    }
    assert(ink > 40)
  }
  console.log('PASS sandboxed full-page PNG, two offscreen labels, live selection and camera preserved')
} finally {
  await browser.close()
}
