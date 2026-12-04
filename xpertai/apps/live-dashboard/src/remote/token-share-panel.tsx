import * as React from 'react'
import { z } from 'zod/v3'
import { ARTIFACT_TOKEN_SHARE_MANAGE_COMMAND, type ArtifactTokenShareRequest } from '@xpert-ai/contracts'
import { Button, Input, Checkbox, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription,
  AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from '@xpert-ai/plugin-shadcn-ui'
import { requestHost, captureViewScope } from './bridge'
import type { messages } from './i18n'

const linkSchema = z.object({ id: z.string(), slug: z.string(), versionId: z.string(), expiresAt: z.string().nullable(),
  status: z.enum(['active', 'expired']), url: z.string().url() })
const inspectionSchema = z.object({ artifactId: z.string(), versionId: z.string(), versionNumber: z.number(), title: z.string(),
  canShare: z.boolean(), datasets: z.array(z.object({ key: z.string(), title: z.string(), fields: z.array(z.string()), controls: z.array(z.string()) })),
  link: linkSchema.nullable() })
const responseSchema = z.object({ success: z.literal(true), data: z.unknown() })
async function manage(payload: ArtifactTokenShareRequest) {
  return responseSchema.parse(await requestHost('invokeClientCommand', { commandKey: ARTIFACT_TOKEN_SHARE_MANAGE_COMMAND, payload })).data
}
type Props = { artifactId: string; versionId?: string; versions: Array<{ versionId?: string | null; versionNumber?: number }>; t: ReturnType<typeof messages> }

export function TokenSharePanel({ artifactId, versionId, versions, t }: Props) {
  const [selected, setSelected] = React.useState(versionId ?? versions.find(version => version.versionId)?.versionId ?? '')
  const [state, setState] = React.useState<z.infer<typeof inspectionSchema>>()
  const [expiresAt, setExpiresAt] = React.useState<string | null>(new Date(Date.now() + 90 * 86400000).toISOString())
  const [confirmed, setConfirmed] = React.useState(false), [busy, setBusy] = React.useState(false), [error, setError] = React.useState(false)
  const [url, setUrl] = React.useState(''), [copied, setCopied] = React.useState(false), [revoking, setRevoking] = React.useState(false)
  const [rotating, setRotating] = React.useState(false)
  const sequence = React.useRef(0), linkInput = React.useRef<HTMLInputElement>(null), initialized = React.useRef('')
  React.useEffect(() => {
    const current = ++sequence.current, assertScope = captureViewScope()
    setState(undefined); setConfirmed(false); setRotating(false); setRevoking(false); setUrl(''); setCopied(false); setError(false)
    if (!selected) return
    setBusy(true)
    manage({ action: 'inspect', artifactId, versionId: selected }).then(data => {
      assertScope(); if (sequence.current !== current) return
      const next = inspectionSchema.parse(data)
      setState(next)
      if (initialized.current !== artifactId) {
        initialized.current = artifactId
        setExpiresAt(next.link ? next.link.expiresAt : new Date(Date.now() + 90 * 86400000).toISOString())
      }
    }).catch(() => { if (sequence.current === current) setError(true) })
      .finally(() => { if (sequence.current === current) setBusy(false) })
    return () => { ++sequence.current }
  }, [artifactId, selected])
  async function submit(revoke = false) {
    if (!state || (revoke && !state.link) || (!revoke && !confirmed)) return
    const current = sequence.current, assertScope = captureViewScope()
    setBusy(true); setError(false); setCopied(false); setUrl('')
    try {
      const result = await manage(revoke
        ? { action: 'revoke', artifactId, expectedLinkId: state.link!.id }
        : { action: 'create', artifactId, versionId: selected, expectedLinkId: state.link?.id ?? null, expiresAt, confirmed: true })
      assertScope(); if (current !== sequence.current) return
      if (revoke) { setState({ ...state, link: null }); setRevoking(false); setConfirmed(false) }
      else {
        const created = z.object({ link: linkSchema, url: z.string().url() }).parse(result)
        setState({ ...state, link: created.link }); setUrl(created.url); setConfirmed(false); setRotating(false)
      }
    } catch { if (current === sequence.current) setError(true) }
    finally { if (current === sequence.current) setBusy(false) }
  }
  function copy() {
    setCopied(false)
    const input = linkInput.current
    if (!input || input.value !== url) return
    input.focus(); input.select()
    try { setCopied(input.selectionStart === 0 && input.selectionEnd === url.length && input.ownerDocument.execCommand('copy')) }
    catch { setError(true) }
  }
  const expiryInvalid = expiresAt !== null && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())
  const currentVersion = versions.find(version => version.versionId === state?.link?.versionId)?.versionNumber
  const consent = <label className="flex items-start gap-2 text-sm"><Checkbox disabled={busy || !state?.canShare} checked={confirmed} onCheckedChange={value => setConfirmed(value === true)}/><span>{t.tokenShareConsent}</span></label>
  const datasets = state && <ul className="grid max-h-52 gap-3 overflow-y-auto text-sm">{state.datasets.map(dataset => <li key={dataset.key} className="border-b pb-2">
    <p className="font-medium">{dataset.title}</p><p className="break-words text-muted-foreground">{t.analysisFields}：{dataset.fields.join(' · ')}</p>
    {!!dataset.controls.length && <p className="break-words text-muted-foreground">{t.tokenApprovedControls}：{dataset.controls.join(' · ')}</p>}
  </li>)}</ul>
  return <div className="grid gap-4 py-2">
    <p className="text-sm text-muted-foreground">{t.tokenShareHint}</p>
    {state?.link && <p className="text-sm text-muted-foreground">{t.tokenShareSettingsHint}</p>}
    <label className="grid gap-2 text-sm">{t.shareFixed}<Select value={selected} disabled={busy} onValueChange={setSelected}>
      <SelectTrigger aria-label={t.version}><SelectValue placeholder={t.publishBeforeShare}/></SelectTrigger><SelectContent>
        {versions.filter(version => version.versionId).map(version => <SelectItem key={version.versionId} value={version.versionId!}>{t.version} {version.versionNumber}</SelectItem>)}
      </SelectContent></Select></label>
    {state && <><p className="text-sm">{state.title} · {t.version} {state.versionNumber}</p>
      {!state.canShare && <p role="alert" className="text-sm text-destructive">{t.tokenSourceUnavailable}</p>}
      {datasets}
      <label className="flex items-center gap-2 text-sm"><Checkbox disabled={busy} checked={expiresAt === null} onCheckedChange={checked => setExpiresAt(checked ? null : new Date(Date.now() + 90 * 86400000).toISOString())}/>{t.shareNoExpiry}</label>
      {expiresAt !== null && <label className="grid gap-2 text-sm">{t.shareExpiresAt}<Input type="datetime-local" disabled={busy} value={localDateTime(expiresAt)} onChange={event => {
        const date = new Date(event.target.value); setExpiresAt(Number.isFinite(date.getTime()) ? date.toISOString() : '')
      }}/></label>}
      {expiryInvalid && <p role="alert" className="text-sm text-destructive">{t.shareExpiryInvalid}</p>}
      {!state.link && consent}
      {state.link && <div className="grid gap-2 border-t pt-3 text-sm">
        <p role="status">{state.link.status === 'expired' ? t.tokenShareExpired : t.tokenShareAuthorized}{currentVersion !== undefined ? ` · ${t.version} ${currentVersion}` : ''} · {state.link.expiresAt ? new Date(state.link.expiresAt).toLocaleString() : t.shareNoExpiry}</p>
        <p className="text-muted-foreground">{url ? t.tokenShareSave : t.tokenShareHidden}</p>
        {url && <><Input aria-label={t.tokenShareUrl} ref={linkInput} readOnly value={url} onFocus={event => event.target.select()}/>
          <div><Button variant="outline" onClick={copy}>{copied ? t.copied : t.copyLink}</Button></div></>}
      </div>}
      <div className="flex flex-wrap justify-end gap-2">{state.link && <Button variant="outline" disabled={busy} onClick={() => setRevoking(true)}>{t.revokeShare}</Button>}
        <Button disabled={busy || !state.canShare || (!state.link && !confirmed) || expiryInvalid} onClick={() => {
          if (state.link) { setConfirmed(false); setRotating(true) } else void submit()
        }}>{busy ? t.loading : state.link ? t.tokenShareRotate : t.tokenShareCreate}</Button></div>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{t.tokenShareError}</p>}
    <AlertDialog open={rotating} onOpenChange={value => { if (!busy) { setRotating(value); setConfirmed(false) } }}><AlertDialogContent className="max-h-[85dvh] overflow-y-auto"><AlertDialogHeader>
      <AlertDialogTitle>{t.tokenShareRotate}</AlertDialogTitle><AlertDialogDescription>{t.tokenShareRotateHint}</AlertDialogDescription>
    </AlertDialogHeader><div className="grid gap-4">
      <p className="text-sm">{state?.title} · {t.version} {state?.versionNumber} · {expiresAt ? new Date(expiresAt).toLocaleString() : t.shareNoExpiry}</p>
      {datasets}{consent}
      {error && <p role="alert" className="text-sm text-destructive">{t.tokenShareError}</p>}
    </div><AlertDialogFooter><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel>
      <AlertDialogAction disabled={busy || !confirmed || !state?.canShare || expiryInvalid} onClick={event => { event.preventDefault(); void submit() }}>{t.tokenShareRotateConfirm}</AlertDialogAction>
    </AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={revoking} onOpenChange={value => { if (!busy) setRevoking(value) }}><AlertDialogContent><AlertDialogHeader>
      <AlertDialogTitle>{t.revokeShare}</AlertDialogTitle><AlertDialogDescription>{t.tokenRevokeHint}</AlertDialogDescription>
    </AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel>
      <AlertDialogAction disabled={busy} onClick={event => { event.preventDefault(); void submit(true) }}>{t.revokeShare}</AlertDialogAction>
    </AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}
function localDateTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
}
