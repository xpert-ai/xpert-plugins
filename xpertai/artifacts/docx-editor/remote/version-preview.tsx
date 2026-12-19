import { useEffect, useState } from 'react'
import { DocxEditor, useFonts } from '@docx-editor.dev/react'
import { packagedFonts } from '@docx-editor.dev/fonts'
import { z } from 'zod'
import { command, onAppearanceChange } from './bridge'
import { engineLocales } from './engine-locale'
import { t, useLocale } from './i18n'

const snapshot = z.object({ blob: z.instanceof(Blob) })

/** A delivered document never participates in a live editor session. */
export function VersionPreview() {
  const locale = useLocale()
  const fonts = useFonts(packagedFonts())
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'))
  const [bytes, setBytes] = useState<Uint8Array>()
  const [failed, setFailed] = useState(false)
  useEffect(() => onAppearanceChange(() => setDark(document.documentElement.classList.contains('dark'))), [])
  useEffect(() => {
    let active = true
    void command('workbench.office.preview.read', {})
      .then(result => snapshot.parse(result).blob.arrayBuffer())
      .then(buffer => { if (active) setBytes(new Uint8Array(buffer)) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])
  if (failed) return <p role="alert">{t('preview.failed')}</p>
  if (!bytes) return <p role="status">{t('document.loading')}</p>
  return <main className="document-root">
    <section className={`document-canvas docx-editor${dark ? ' dark' : ''}`} aria-label={t('document.readOnly')}>
      <DocxEditor document={bytes} className="word-viewport" chrome={false} mode="view"
        fonts={fonts} locale={locale} i18n={engineLocales[locale]} colorMode={dark ? 'dark' : 'light'}>
        <DocxEditor.Loading overlay />
      </DocxEditor>
    </section>
  </main>
}
