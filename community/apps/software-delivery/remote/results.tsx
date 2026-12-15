import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { z } from 'zod'
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, Label, Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow, Textarea,
} from '@xpert-ai/plugin-shadcn-ui'
import { createRemoteI18n, RemoteI18nProvider, useRemoteLocale } from '@xpert-ai/plugin-shadcn-ui/i18n'
import { installShadcnThemeVars } from '@xpert-ai/plugin-shadcn-ui/theme'
import { connect, request } from '@xpert-ai/plugin-sdk/remote-component'
import en from './locales/en.json'
import zh from './locales/zh-Hans.json'
import './results.css'

const i18n = createRemoteI18n({ en, 'zh-Hans': zh }, 'en'), t = i18n.t
const rowSchema = z.object({
  caseKey: z.string().uuid(), title: z.string(), stage: z.string(), candidate: z.string(),
  summary: z.string(), pluginVersion: z.string(), id: z.string().uuid().optional(),
  actions: z.array(z.enum(['return-empty-pr'])).optional(),
})
const dataSchema = z.object({
  items: z.array(rowSchema), meta: z.object({ runningPluginVersion: z.string() }),
})
type Row = z.infer<typeof rowSchema>
type Data = z.infer<typeof dataSchema>

function App() {
  useRemoteLocale(i18n)
  const [data, setData] = useState<Data>(), [loading, setLoading] = useState(false),
    [error, setError] = useState(false), [expanded, setExpanded] = useState<Set<string>>(new Set()),
    [returnRow, setReturnRow] = useState<Row>(), [reason, setReason] = useState(''),
    [saving, setSaving] = useState(false), [saveError, setSaveError] = useState(false)
  const sequence = useRef(0), initialized = useRef(false), locale = useRef<string>()
  async function load() {
    const version = ++sequence.current
    setLoading(true)
    setError(false)
    try {
      const next = dataSchema.parse(await request('requestData', { query: {} }))
      if (version === sequence.current) setData(next)
    } catch {
      if (version === sequence.current) setError(true)
    } finally {
      if (version === sequence.current) setLoading(false)
    }
  }
  useEffect(() => connect((init, changed) => {
    const languageChanged = locale.current !== init.locale
    locale.current = init.locale
    i18n.setLocale(init.locale)
    document.documentElement.classList.toggle('dark', init.theme?.mode === 'dark')
    for (const [key, value] of Object.entries(init.theme?.tokens ?? {}))
      document.documentElement.style.setProperty(
        key.startsWith('--xui-') ? key : '--xui-' + key.replace(/[A-Z]/g, l => '-' + l.toLowerCase()), String(value))
    installShadcnThemeVars({ density: init.theme?.density ?? 'default' })
    if (changed || !initialized.current) {
      initialized.current = true
      setExpanded(new Set())
      setReturnRow(undefined)
      setData(undefined)
      void load()
    } else if (languageChanged) {
      // Refresh server-localized labels without resetting expanded rows or the return draft.
      void load()
    }
  }, () => { void load() }), [])

  const groups = new Map<string, Row[]>()
  for (const row of data?.items ?? []) groups.set(row.caseKey, [...(groups.get(row.caseKey) ?? []), row])
  async function returnForCompletion() {
    if (!returnRow?.id || saving || reason.trim().length < 10) return
    setSaving(true)
    setSaveError(false)
    try {
      const response = z.object({ success: z.boolean() }).parse(await request('executeAction', {
        actionKey: 'return-empty-pr', targetId: returnRow.id, input: { reason: reason.trim() },
      }))
      if (!response.success) throw Error('return_failed')
      setReturnRow(undefined)
      await load()
    } catch { setSaveError(true) } finally { setSaving(false) }
  }
  return <main className="results-page">
    <header className="results-toolbar">
      <div><h1>{t('resultsTitle')}</h1><p>{t('resultsDescription')}</p></div>
      <Button variant="outline" disabled={loading} onClick={() => void load()}>{t('refresh')}</Button>
    </header>
    {data && <p className="results-version"><span>{t('runningPlugin')}</span><Badge variant="secondary">{data.meta.runningPluginVersion}</Badge></p>}
    {error && <p role="alert">{t('resultsFailed')}</p>}
    {!data && !error && <p role="status">{t('loading')}</p>}
    {data && !groups.size && <p>{t('noResults')}</p>}
    {[...groups].map(([key, rows]) => {
      const open = expanded.has(key), title = rows[0]!.title
      return <section key={key} className="results-case">
        <header className="results-toolbar">
          <h2 className="results-brief" title={title}>{title}</h2>
          <Button variant="outline" aria-expanded={open} aria-controls={'records-' + key} onClick={() => setExpanded(previous => {
            const next = new Set(previous); if (open) next.delete(key); else next.add(key); return next
          })}>{t(open ? 'hideRecords' : 'showRecords')}</Button>
        </header>
        {open && <div id={'records-' + key} className="results-records">
          <p className="results-requirement">{title}</p>
          <Table>
            <TableHeader><TableRow>
              <TableHead>{t('resultStage')}</TableHead><TableHead>{t('resultCandidate')}</TableHead>
              <TableHead>{t('resultSummary')}</TableHead><TableHead>{t('resultActions')}</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map((row, index) => <TableRow key={index}>
              <TableCell>{row.stage}</TableCell>
              <TableCell><code className="results-sha">{row.candidate}</code></TableCell>
              <TableCell><p className="results-summary">{row.summary}</p></TableCell>
              <TableCell>{row.actions?.includes('return-empty-pr') && <Button variant="outline" onClick={() => {
                setReturnRow(row); setReason(''); setSaveError(false)
              }}>{t('returnForCompletion')}</Button>}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>}
      </section>
    })}
    <Dialog open={!!returnRow} onOpenChange={open => { if (!open && !saving) setReturnRow(undefined) }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t('returnForCompletion')}</DialogTitle><DialogDescription>{t('returnDescription')}</DialogDescription></DialogHeader>
        <Label htmlFor="return-reason">{t('returnReason')}</Label>
        <Textarea id="return-reason" value={reason} maxLength={3000} disabled={saving} onChange={event => setReason(event.target.value)} />
        {saveError && <p role="alert">{t('resultsFailed')}</p>}
        <DialogFooter><Button variant="outline" disabled={saving} onClick={() => setReturnRow(undefined)}>{t('cancel')}</Button>
          <Button disabled={saving || reason.trim().length < 10} onClick={() => void returnForCompletion()}>{t('confirmReturn')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </main>
}
createRoot(document.getElementById('root')!).render(<RemoteI18nProvider i18n={i18n}><App /></RemoteI18nProvider>)
