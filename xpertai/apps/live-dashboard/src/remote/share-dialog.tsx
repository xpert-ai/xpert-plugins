import * as React from 'react'
import { z } from 'zod/v3'
import type { ArtifactPresentationOpenRequest } from '@xpert-ai/contracts'
import { Button, Input, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Checkbox } from '@xpert-ai/plugin-shadcn-ui'
import { requestHost, captureViewScope } from './bridge'
import { messages } from './i18n'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@xpert-ai/plugin-shadcn-ui'
import { GroupGrantPanel } from './group-grant-panel'
import { ShareRecipients } from './share-recipients'
import { TokenSharePanel } from './token-share-panel'

const stateSchema = z.object({ published: z.object({ versionId: z.string(), versionNumber: z.number(), title: z.string().nullish() }).nullable(),
  issues: z.array(z.object({ code: z.string(), bindingId: z.string().optional() })),
  link: z.object({ status: z.string(), versionMode: z.enum(['latest', 'version']), versionId: z.string().nullish(), url: z.string().url().optional(),
    accessMode: z.enum(['organization_all', 'custom_principals']).default('organization_all'), userIds: z.array(z.string()).default([]), expiresAt: z.string().nullish() }).nullable() })
const responseSchema = z.object({ success: z.literal(true), data: stateSchema })
type Props = { artifactId: string; versionId?: string; versions: Array<{ versionId?: string | null; versionNumber?: number }>; t: ReturnType<typeof messages>; onClose(): void }

export function ShareDialog({ artifactId, versionId, versions, t, onClose }: Props) {
  const [tab, setTab] = React.useState('link')
  const [state, setState] = React.useState<z.infer<typeof stateSchema> | null>(null)
  const [mode, setMode] = React.useState<'latest' | 'version'>('latest')
  const [accessMode, setAccessMode] = React.useState<'organization_all' | 'custom_principals'>('organization_all')
  const [userIds, setUserIds] = React.useState<string[]>([])
  const [expiresAt, setExpiresAt] = React.useState<string | null>(new Date(Date.now() + 7 * 86400000).toISOString())
  const [selected, setSelected] = React.useState(versionId ?? versions[0]?.versionId ?? '')
  const [busy, setBusy] = React.useState(false), [error, setError] = React.useState(''), [copied, setCopied] = React.useState(false)
  const linkInput = React.useRef<HTMLInputElement>(null), sequence = React.useRef(0), initialized = React.useRef(false)
  async function request(actionKey: string) {
    const current = ++sequence.current, assertScope = captureViewScope()
    setBusy(true); setError(''); setCopied(false)
    try {
      const result = responseSchema.parse(await requestHost('executeAction', { actionKey, input: {
        artifactId, ...(actionKey === 'share' ? { versionMode: mode, accessMode, userIds: accessMode === 'custom_principals' ? userIds : [], expiresAt } : {}),
        ...(actionKey !== 'revoke-share' && mode === 'version' && selected ? { versionId: selected } : {})
      } })).data
      assertScope()
      if (current === sequence.current) {
        setState(result)
        if (!initialized.current) {
          initialized.current = true
          if (result.link?.status === 'active') {
            setMode(result.link.versionMode)
            setAccessMode(result.link.accessMode); setUserIds(result.link.userIds); setExpiresAt(result.link.expiresAt ?? null)
            if (result.link.versionId) setSelected(result.link.versionId)
          }
        }
      }
    } catch { if (current === sequence.current) setError(t.error) }
    finally { if (current === sequence.current) setBusy(false) }
  }
  React.useEffect(() => { void request('share-status'); return () => { ++sequence.current } }, [artifactId, mode, selected])
  const link = state?.link?.status === 'active' && (!state.link.expiresAt || Date.parse(state.link.expiresAt) > Date.now()) ? state.link : null
  function copyLink() {
    setCopied(false); setError('')
    let success = false
    try {
      const input = linkInput.current
      if (input && input.value === link?.url) {
        input.focus(); input.select()
        // Keep the copy in the sandbox's user gesture, and never copy an unrelated selection.
        success = input.ownerDocument.activeElement === input && input.selectionStart === 0 &&
          input.selectionEnd === input.value.length && input.ownerDocument.execCommand('copy')
      }
    } catch { /* Leave the URL selectable for manual copying. */ }
    setCopied(success)
    if (!success) setError(t.copyLinkFailed)
  }
  const matches = link && link.versionMode === mode && (mode === 'latest' || link.versionId === selected) && link.accessMode === accessMode &&
    (accessMode === 'organization_all' || [...link.userIds].sort().join() === [...userIds].sort().join()) &&
    (link.expiresAt ? Date.parse(link.expiresAt) : null) === (expiresAt ? Date.parse(expiresAt) : null)
  const expiryInvalid = expiresAt !== null && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())
  const invalid = accessMode === 'custom_principals' && !userIds.length || expiryInvalid
  const issueText = (code: string) => code === 'DASHBOARD_PUBLISH_BEFORE_SHARING' ? t.publishBeforeShare :
    code === 'WORKSPACE_SCRIPT_PRIVATE_DEPENDENCIES' ? t.privateScriptPublication :
    code === 'ANALYTICS_DEFINITION_PRIVATE' ? t.publishDefinitionAudience :
    code === 'DASHBOARD_PRIVATE_DEPENDENCY' ? t.privateDependencies : t.sourceUnavailable
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent className="w-[min(42rem,calc(100%-2rem))] max-h-[85dvh] overflow-y-auto sm:max-w-[42rem]"><DialogHeader><DialogTitle>{t.share}</DialogTitle><DialogDescription>{t.shareHint}</DialogDescription></DialogHeader>
      <Tabs value={tab} onValueChange={setTab}><TabsList><TabsTrigger value="group">{t.groupGrantTitle}</TabsTrigger><TabsTrigger value="link">{t.shareLink}</TabsTrigger><TabsTrigger value="token">{t.tokenShareTitle}</TabsTrigger></TabsList>
      <TabsContent value="group"><GroupGrantPanel artifactId={artifactId} versionId={versionId} versions={versions} t={t}/></TabsContent>
      <TabsContent value="token"><TokenSharePanel artifactId={artifactId} versionId={versionId} versions={versions} t={t}/></TabsContent>
      <TabsContent value="link">
      <div className="grid gap-4 py-2">
        <label className="grid gap-2 text-sm">{t.shareAudience}<Select value={accessMode} disabled={busy} onValueChange={value => setAccessMode(value === 'custom_principals' ? 'custom_principals' : 'organization_all')}>
          <SelectTrigger aria-label={t.shareAudience}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="organization_all">{t.shareOrganization}</SelectItem><SelectItem value="custom_principals">{t.shareSpecificPeople}</SelectItem></SelectContent>
        </Select></label>
        {accessMode === 'custom_principals' && <ShareRecipients artifactId={artifactId} userIds={userIds} disabled={busy} onChange={setUserIds} t={t}/>}
        <label className="grid gap-2 text-sm">{t.shareVersion}
          <Select value={mode} disabled={busy} onValueChange={value => setMode(value === 'version' ? 'version' : 'latest')}>
            <SelectTrigger aria-label={t.shareVersion}><SelectValue/></SelectTrigger>
            <SelectContent><SelectItem value="latest">{t.shareLatest}</SelectItem><SelectItem value="version">{t.shareFixed}</SelectItem></SelectContent>
          </Select>
        </label>
        {mode === 'version' && <Select value={selected} disabled={busy} onValueChange={setSelected}>
          <SelectTrigger aria-label={t.version}><SelectValue placeholder={t.version}/></SelectTrigger><SelectContent>
            {versions.filter(item => item.versionId).map(item => <SelectItem key={item.versionId} value={item.versionId!}>{t.version} {item.versionNumber}</SelectItem>)}
          </SelectContent>
        </Select>}
        {state?.published && <p className="text-sm text-muted-foreground">{state.published.title} · {t.version} {state.published.versionNumber}</p>}
        {!!state?.issues.length && <ul className="grid gap-2 text-sm text-destructive" role="alert">{state.issues.map((issue, index) => <li key={index}>{issueText(issue.code)}{issue.bindingId ? ` (${issue.bindingId})` : ''}</li>)}</ul>}
        <p className="text-xs text-muted-foreground">{t.sharePermissions}</p>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={!expiresAt} disabled={busy} onCheckedChange={checked => setExpiresAt(checked ? null : new Date(Date.now() + 7 * 86400000).toISOString())}/>{t.shareNoExpiry}</label>
        {expiresAt !== null && <label className="grid gap-2 text-sm">{t.shareExpiresAt}<Input type="datetime-local" disabled={busy} value={localDateTime(expiresAt)} onChange={event => {
          const date = new Date(event.target.value); setExpiresAt(Number.isFinite(date.getTime()) ? date.toISOString() : '')
        }}/></label>}
        {expiryInvalid && <p role="alert" className="text-sm text-destructive">{t.shareExpiryInvalid}</p>}
        {link?.url && <div className="grid gap-2"><label htmlFor="dashboard-share-url" className="text-sm">{t.shareLink}</label>
          <p className="text-xs text-muted-foreground">{t.shareActivePolicy} · {link.accessMode === 'custom_principals' ? t.shareSpecificPeople : t.shareOrganization}{link.expiresAt ? ` · ${new Date(link.expiresAt).toLocaleString()}` : ` · ${t.shareNoExpiry}`}</p>
          <Input id="dashboard-share-url" ref={linkInput} readOnly value={link.url} onFocus={event => event.target.select()}/>
          <div className="flex gap-2"><Button variant="outline" disabled={busy} onClick={copyLink}>{copied ? t.copied : t.copyLink}</Button>
          <Button variant="outline" onClick={async () => {
            if (!link.url) return
            setError('')
            try {
              z.object({ success: z.literal(true) }).parse(await requestHost('invokeClientCommand', {
                commandKey: 'artifact.presentation.open', payload: { url: link.url } satisfies ArtifactPresentationOpenRequest
              }))
            } catch { setError(t.error) }
          }}>{t.openShared}</Button></div>
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <DialogFooter>
        {link && <Button variant="outline" disabled={busy} onClick={() => void request('revoke-share')}>{t.revokeShare}</Button>}
        <Button variant="outline" disabled={busy} onClick={onClose}>{t.cancel}</Button>
        <Button disabled={busy || !state || !!state.issues.length || !!matches || invalid} onClick={() => void request('share')}>{link ? t.updateShare : t.enableShare}</Button>
      </DialogFooter>
      </TabsContent></Tabs>
    </DialogContent>
  </Dialog>
}

function localDateTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
}
