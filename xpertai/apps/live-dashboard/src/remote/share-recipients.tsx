import * as React from 'react'
import { z } from 'zod/v3'
import { Button, Input, Checkbox } from '@xpert-ai/plugin-shadcn-ui'
import { requestHost, captureViewScope } from './bridge'
import type { messages } from './i18n'

const recipient = z.object({ userId: z.string(), name: z.string(), email: z.string() })
const response = z.object({ success: z.literal(true), data: z.object({ items: z.array(recipient), nextOffset: z.number().nullable() }) })
type Props = { artifactId: string; userIds: string[]; disabled: boolean; onChange(ids: string[]): void; t: ReturnType<typeof messages> }

export function ShareRecipients({ artifactId, userIds, disabled, onChange, t }: Props) {
  const [search, setSearch] = React.useState(''), [items, setItems] = React.useState<z.infer<typeof recipient>[]>([])
  const [known, setKnown] = React.useState<Map<string, z.infer<typeof recipient>>>(new Map())
  const [next, setNext] = React.useState<number | null>(null), [busy, setBusy] = React.useState(false), [error, setError] = React.useState(false)
  const sequence = React.useRef(0), appliedSearch = React.useRef('')
  async function load(more = false) {
    const current = ++sequence.current, assertScope = captureViewScope()
    setBusy(true); setError(false)
    if (!more) appliedSearch.current = search
    try {
      const data = response.parse(await requestHost('executeAction', { actionKey: 'share-recipients', input: {
        artifactId, search: appliedSearch.current, offset: more ? next ?? 0 : 0
      } })).data
      const selected = !more && userIds.length ? response.parse(await requestHost('executeAction', {
        actionKey: 'share-recipients', input: { artifactId, userIds, limit: 50 }
      })).data.items : []
      assertScope(); if (current !== sequence.current) return
      setItems(old => more ? [...old, ...data.items] : data.items); setNext(data.nextOffset)
      setKnown(old => new Map([...old, ...data.items.map(item => [item.userId, item] as const), ...selected.map(item => [item.userId, item] as const)]))
    } catch { if (current === sequence.current) setError(true) }
    finally { if (current === sequence.current) setBusy(false) }
  }
  React.useEffect(() => { void load(); return () => { ++sequence.current } }, [artifactId])
  return <div className="grid gap-2">
    <div className="flex gap-2"><Input aria-label={t.shareSearchPeople} placeholder={t.shareSearchPeople} value={search} disabled={disabled || busy} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void load() } }}/>
      <Button variant="outline" disabled={disabled || busy} onClick={() => void load()}>{t.shareSearch}</Button></div>
    <div className="grid max-h-44 gap-2 overflow-y-auto">{items.map(item => <label key={item.userId} className="flex items-center gap-2 text-sm">
      <Checkbox checked={userIds.includes(item.userId)} disabled={disabled || busy || userIds.length >= 50 && !userIds.includes(item.userId)} onCheckedChange={checked => onChange(checked ? [...new Set([...userIds, item.userId])] : userIds.filter(id => id !== item.userId))}/>
      <span>{item.name}{item.email && item.email !== item.name ? ` · ${item.email}` : ''}</span>
    </label>)}</div>
    {!busy && !items.length && <p className="text-sm text-muted-foreground">{t.shareNoPeople}</p>}
    {userIds.filter(id => !items.some(item => item.userId === id)).map(id => <label key={id} className="flex items-center gap-2 text-sm">
      <Checkbox checked disabled={disabled || busy} onCheckedChange={() => onChange(userIds.filter(value => value !== id))}/><span>{known.get(id)?.name ?? t.shareUnavailablePerson}</span>
    </label>)}
    {next !== null && <Button variant="outline" disabled={disabled || busy} onClick={() => void load(true)}>{t.groupGrantMore}</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{t.sharePeopleError}</p>}
  </div>
}
