import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { z } from 'zod/v3'
import * as XLSX from 'xlsx'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  Table, TableBody, TableRow, TableCell } from '@xpert-ai/plugin-shadcn-ui'
import { RemoteI18nProvider } from '@xpert-ai/plugin-shadcn-ui/i18n'
import { command, connect } from './bridge'
import { t, i18n, useLocale } from './i18n'

const snapshot = z.object({ blob: z.instanceof(Blob) })
const maxRows = 200, maxColumns = 100

// Only show stored values. Do not instantiate the editor, evaluate formulas, or follow links.
function displayRows(sheet: XLSX.WorkSheet) {
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1')
  range.e.r = Math.min(range.e.r, maxRows - 1)
  range.e.c = Math.min(range.e.c, maxColumns - 1)
  return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, range, raw: false, defval: '' })
}

function Preview() {
  useLocale()
  const [workbook, setWorkbook] = useState<XLSX.WorkBook>()
  const [index, setIndex] = useState('0')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let generation = 0
    const disconnect = connect(() => {
      const current = ++generation
      setWorkbook(undefined)
      setFailed(false)
      setIndex('0')
      void command('workbench.office.preview.read', {})
        .then(result => snapshot.parse(result).blob.arrayBuffer())
        .then(buffer => {
          if (current !== generation) return
          const book = XLSX.read(buffer, { type: 'array', sheetRows: maxRows, cellFormula: false, cellHTML: false, bookVBA: false })
          book.SheetNames = book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden)
          if (!book.SheetNames.length || book.SheetNames.length > 256) throw new Error('sheet_count')
          setWorkbook(book)
        })
        .catch(() => { if (current === generation) setFailed(true) })
    })
    return () => { generation++; disconnect() }
  }, [])
  const sheet = workbook?.Sheets[workbook.SheetNames[Number(index)]]
  const rows = useMemo(() => sheet && displayRows(sheet), [sheet])
  if (failed) return <p role="alert">{t('preview.failed')}</p>
  if (!workbook || !rows) return <p role="status">{t('sheet.loading')}</p>
  return <main className="file-editor">
    <header className="toolbar">
      <Select value={index} onValueChange={setIndex}>
        <SelectTrigger aria-label={t('preview.sheet')}><SelectValue /></SelectTrigger>
        <SelectContent>{workbook.SheetNames.map((name, i) =>
          <SelectItem key={name} value={String(i)}>{name}</SelectItem>)}</SelectContent>
      </Select>
      <span>{t('preview.range')}</span>
    </header>
    <section style={{overflow:'auto', flex:1}}>
      <Table><TableBody>{rows.map((row,i) => <TableRow key={i}>
        {row.map((value,j) => <TableCell key={j}>{value}</TableCell>)}
      </TableRow>)}</TableBody></Table>
    </section>
  </main>
}

createRoot(document.getElementById('root')!).render(<RemoteI18nProvider i18n={i18n}><Preview /></RemoteI18nProvider>)
