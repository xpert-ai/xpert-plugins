import { useEffect, useState } from 'react'
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { z } from 'zod'
import { parsePptx, type PptxDeck } from '../src/core/pptx-file.utils'
import { command } from './bridge'
import { PptxCanvas } from './canvas/PptxCanvas'
import { Presentation } from './editor'
import { t, useLocale } from './i18n'

const snapshot = z.object({ blob: z.instanceof(Blob) })

export function VersionPreview() {
  useLocale()
  const [deck, setDeck] = useState<PptxDeck>()
  const [index, setIndex] = useState(0)
  const [zoom, setZoom] = useState('100')
  const [presenting, setPresenting] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void command('workbench.office.preview.read', {})
      .then(result => snapshot.parse(result).blob.arrayBuffer())
      .then(buffer => parsePptx(buffer))
      .then(value => {
        if (!value.slides.length) throw new Error('empty_presentation')
        if (active) setDeck(value)
      })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])
  if (failed) return <p role="alert">{t('preview.failed')}</p>
  if (!deck) return <p role="status">{t('ppt.loading')}</p>
  return <main className="flex h-full min-h-0 flex-col" aria-label={t('ppt.readOnly')}>
    <header className="flex flex-wrap items-center justify-center gap-2 border-b p-2">
      <Button variant="outline" disabled={!index} onClick={() => setIndex(index - 1)}>{t('ppt.previous')}</Button>
      <span aria-live="polite">{index + 1} / {deck.slides.length}</span>
      <Button variant="outline" disabled={index + 1 >= deck.slides.length} onClick={() => setIndex(index + 1)}>{t('ppt.next')}</Button>
      <Select value={zoom} onValueChange={setZoom}>
        <SelectTrigger aria-label={t('ppt.zoom')}><SelectValue /></SelectTrigger>
        <SelectContent>{['75', '100', '125', '150', '200'].map(n => <SelectItem key={n} value={n}>{n}%</SelectItem>)}</SelectContent>
      </Select>
      <Button variant="outline" disabled={!deck.slides.some(slide => !slide.hidden)} onClick={() => setPresenting(true)}>{t('ppt.present')}</Button>
    </header>
    <section className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mx-auto" style={{ width: `${zoom}%` }}>
        <PptxCanvas deck={deck} slide={deck.slides[index]} />
      </div>
    </section>
    {presenting && <Presentation deck={deck} initialIndex={index} onClose={() => setPresenting(false)} />}
  </main>
}
