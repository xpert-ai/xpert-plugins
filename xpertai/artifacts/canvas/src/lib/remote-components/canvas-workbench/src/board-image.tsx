import React, { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { toBlob } from 'html-to-image'
import { Tldraw, type Editor } from 'tldraw'

type Assets = React.ComponentProps<typeof Tldraw>['assetUrls']
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

/** Keep the style controls outside the initial drawing, without constraining user navigation. */
export function fitBoard(editor: Editor) {
  const bounds = editor.getCurrentPageBounds()
  if (!bounds) return
  const { w, h } = editor.getViewportScreenBounds()
  editor.zoomToBounds(bounds, { inset: Math.min(330, .35 * h, .33 * w), targetZoom: 1 })
}

export async function boardImage(editor: Editor, assets: Assets, licenseKey?: string) {
  const bounds = editor.getCurrentPageBounds()
  const ids = Array.from(editor.getCurrentPageShapeIds())
  if (!ids.length || !bounds) throw new Error('canvas.empty')
  const scale = Math.min(2, 2700 / Math.max(bounds.w + 128, bounds.h + 128))
  if (window.origin !== 'null') {
    return (await editor.toImage(ids, { format: 'png', scale, pixelRatio: 1, background: true })).blob
  }

  // In an opaque sandbox the native rich-text SVG exporter cannot read the
  // default styles of its child iframe. Render a frozen copy, not the user's
  // viewport, selection, collaborator pointers, toolbar or surrounding ChatKit.
  const page = editor.getCurrentPageId()
  const snapshot = editor.store.getStoreSnapshot()
  const width = Math.ceil(bounds.w * scale) + 96
  const height = Math.ceil(bounds.h * scale) + 96
  const host = document.createElement('div')
  host.inert = true
  Object.assign(host.style, { position: 'fixed', top: '0', left: '0', width: width + 'px', height: height + 'px',
    opacity: '0', pointerEvents: 'none' })
  document.body.appendChild(host)
  const root = createRoot(host)
  let timer: number | undefined
  try {
    const copy = await new Promise<Editor>((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error('canvas.render_timeout')), 12000)
      root.render(<Tldraw snapshot={snapshot} assetUrls={assets} licenseKey={licenseKey} hideUi autoFocus={false}
        options={{ maxFontsToLoadBeforeRender: 0 }}
        cameraOptions={{ zoomSteps: [Math.min(scale / 2, .1), 1, 2, 4] }}
        onMount={instance => { resolve(instance) }} />)
    })
    copy.setCurrentPage(page)
    copy.updateInstanceState({ isReadonly: true })
    copy.setCamera({ x: 48 / scale - bounds.x, y: 48 / scale - bounds.y, z: scale }, { immediate: true })
    await nextFrame()
    await nextFrame()
    const canvas = host.querySelector<HTMLElement>('[data-testid="canvas"]')
    if (!canvas || copy.getCurrentPageId() !== page || !canvas.querySelector('.tl-shape') ||
        canvas.querySelector('iframe,video')) throw new Error('canvas.render_failed')
    await Promise.all(Array.from(canvas.querySelectorAll('img'), img => img.decode()))
    const blob = await toBlob(canvas, { width, height, pixelRatio: 1, skipFonts: true,
      backgroundColor: getComputedStyle(copy.getContainer()).backgroundColor })
    if (!blob) throw new Error('canvas.render_failed')
    return blob
  } finally {
    window.clearTimeout(timer)
    root.unmount()
    host.remove()
  }
}
