import { createSecureUuid } from '@xpert-ai/plugin-sdk/browser'
import React, { createElement as h, useEffect, useRef, useState } from 'react'
import { Tldraw, type Editor } from 'tldraw'
import * as Y from 'yjs'
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Avatar, AvatarFallback, AvatarGroup } from '@xpert-ai/plugin-shadcn-ui'
import { createRemoteI18n, RemoteI18nProvider, useRemoteLocale } from '@xpert-ai/plugin-shadcn-ui/i18n'
import en from '../../../../../remote/locales/en.json'
import zh from '../../../../../remote/locales/zh-Hans.json'
import zhHant from '../../../../../remote/locales/zh-Hant.json'
import { executeAction, getResponsePayload, invokeClientCommand, isObject, notify, onPrepareClose, requestData,
  type RemoteBridgeContext, type RemotePayloadObject, type RemotePayloadValue } from './runtime.js'
import { applyTldrawChangesToYDoc, hasCanvasYjsContent, readCanvasSnapshotFromYDoc,
  type CanvasCollaborationDescriptor, type CanvasPresenceState } from './collaboration.js'
import { boardImage, fitBoard } from './board-image.js'
import { BoardChanges, connectBoard, type BoardStatus } from './board-sync.js'

type Snapshot = ReturnType<Editor['store']['getStoreSnapshot']>
type Board = { documentId: string; contentId: string; title: string; licenseKey?: string }
type Props = {
  context: RemoteBridgeContext
  assets: React.ComponentProps<typeof Tldraw>['assetUrls']
  locale: string
  scheme: 'dark' | 'light'
  descriptor(value: RemotePayloadValue | undefined, id: string): CanvasCollaborationDescriptor
  apply(editor: Editor, snapshot: Snapshot): { applied: boolean; reason: string }
}
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const normalize = (n: number) => .5 + Math.atan(n / 4096) / Math.PI
const denormalize = (n: number) => 4096 * Math.tan((n - .5) * Math.PI)

async function action(board: Board, key: string, input: RemotePayloadObject = {}) {
  const { documentId, contentId } = board
  const result = getResponsePayload(await executeAction(key, documentId, { documentId, contentId, ...input }))
  if (!isObject(result) || result.success === false) throw new Error('canvas.failed')
  return isObject(result.data) ? result.data : result
}

export function ProjectBoard({ context, assets, locale, scheme, descriptor, apply }: Props) {
  const [i18n] = useState(() => createRemoteI18n({ en, 'zh-Hans': zh, 'zh-Hant': zhHant }, context.locale ?? 'en'))
  useRemoteLocale(i18n)
  const t = i18n.t
  const [board, setBoard] = useState<Board>()
  const [status, setStatus] = useState<BoardStatus>('connecting')
  const [canManage, setManage] = useState(false)
  const [people, setPeople] = useState<CanvasPresenceState[]>([])
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [editor, setEditor] = useState<Editor>()
  const [retry, setRetry] = useState(0)
  const [sharing, setSharing] = useState(false)
  const [share, setShare] = useState<RemotePayloadObject>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [changes] = useState(() => new BoardChanges())
  const [doc] = useState(() => new Y.Doc())
  const current = useRef<Editor>()
  const connection = useRef<ReturnType<typeof connectBoard>>()
  const revision = useRef(0)
  const writable = useRef(false)
  const composing = useRef(false)
  // Keep an initially empty board in view while the Assistant draws in batches.
  // Any local interaction gives control of the camera to the user.
  const fitIncoming = useRef(false)
  const keepCamera = () => { fitIncoming.current = false }
  const alive = useRef(true)
  const selected = context.initialQuery?.selectionId
  const contentId = context.initialQuery?.parameters?.contentId
  useEffect(() => { i18n.setLocale(context.locale) }, [context.locale, i18n])
  useEffect(() => { editor?.user.updateUserPreferences({ colorScheme: scheme, locale }) }, [editor, scheme, locale])
  useEffect(() => () => { alive.current = false; doc.destroy() }, [doc])

  async function flush() {
    const deadline = Date.now() + 8000
    while (composing.current && Date.now() < deadline) await wait(50)
    if (composing.current || !alive.current) return false
    current.current?.complete()
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    connection.current?.client.flush()
    while (alive.current && changes.dirty && Date.now() < deadline) await wait(40)
    return alive.current && !changes.dirty
  }
  useEffect(() => onPrepareClose(async id => id === selected && await flush()), [selected])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (changes.dirty || composing.current) { event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [changes])

  useEffect(() => {
    let disposed = false
    let renew: ReturnType<typeof setTimeout>
    let active: Board | undefined
    let session: CanvasCollaborationDescriptor | undefined
    let previous = ''
    function state(value: BoardStatus) {
      if (disposed) return
      writable.current = value === 'saved' || value === 'saving'
      const instance = current.current
      if (instance && instance.getInstanceState().isReadonly === writable.current)
        instance.updateInstanceState({ isReadonly: !writable.current })
      setStatus(value)
      if (active && previous !== value) {
        previous = value
        void invokeClientCommand('workbench.content.status', { resourceId: active.documentId,
          dirty: changes.dirty, title: active.title, label: i18n.t(`board.${value}`) }).catch(() => undefined)
      }
    }
    function fail() {
      if (disposed) return
      clearTimeout(renew)
      connection.current?.disconnect()
      connection.current = undefined
      setManage(false)
      setSharing(false)
      setShare(undefined)
      state('failed')
    }
    async function connect() {
      if (!active || disposed) return
      const result = await action(active, 'open_document')
      if (disposed) return
      const next = descriptor(result.collab, active.documentId)
      if (next.canvasDocumentId !== active.documentId || (session && session.documentId !== next.documentId) ||
          (changes.dirty && next.access !== 'write')) throw new Error('canvas.invalid_session')
      connection.current?.disconnect()
      session = next
      setManage(result.canManage === true)
      if (!result.canManage) { setSharing(false); setShare(undefined) }
      connection.current = connectBoard(doc, changes, next, {
        status: state, presence: setPeople, error: fail,
        revision: value => { revision.current = Math.max(revision.current, value) },
        render: () => {
          if (disposed || !hasCanvasYjsContent(doc)) throw new Error('canvas.invalid_state')
          const nextSnapshot = readCanvasSnapshotFromYDoc(doc) as unknown as Snapshot
          if (!current.current) setSnapshot(nextSnapshot)
          else {
            const result = apply(current.current, nextSnapshot)
            if (result.applied && fitIncoming.current) fitBoard(current.current)
            if (!result.applied && result.reason !== 'no_diff') throw new Error('canvas.render_failed')
          }
        }
      })
      renew = setTimeout(() => { void connect().catch(fail) }, Math.max(15000, next.expiresAt - Date.now() - 60000))
    }
    async function load() {
      if (typeof selected !== 'string') throw new Error('canvas.selection_required')
      const payload = getResponsePayload(await requestData({ selectionId: selected, parameters: context.initialQuery?.parameters }))
      if (disposed) return
      const data = isObject(payload) ? payload.meta : undefined
      if (!isObject(data) || data.documentId !== selected || typeof data.contentId !== 'string' ||
          typeof data.title !== 'string' || (contentId && data.contentId !== contentId)) throw new Error('canvas.invalid_binding')
      active = { documentId: selected, contentId: data.contentId, title: data.title,
        licenseKey: typeof data.tldrawLicenseKey === 'string' ? data.tldrawLicenseKey : undefined }
      setBoard(active)
      await connect()
    }
    state('connecting')
    void load().catch(fail)
    return () => {
      disposed = true
      clearTimeout(renew)
      connection.current?.disconnect()
      connection.current = undefined
    }
  }, [selected, contentId, doc, changes, retry])



  useEffect(() => {
    if (!editor) return
    let last = ''
    const timer = setInterval(() => {
      const pageId = editor.getCurrentPageId(), point = editor.inputs.getCurrentPagePoint()
      const presence = { pageId, mode: writable.current ? 'edit' : 'view',
        selection: { kind: 'elements' as const, elementIds: editor.getSelectedShapeIds().slice(0, 32) },
        pointer: { pageId, x: normalize(point.x), y: normalize(point.y), visible: editor.getInstanceState().isFocused } }
      const key = JSON.stringify(presence)
      if (key !== last) { connection.current?.client.setPresence(presence); last = key }
    }, 100)
    return () => clearInterval(timer)
  }, [editor, retry, status === 'connecting'])

  async function manage(operation: 'read' | 'publish' | 'revoke') {
    if (!board || busy) return
    setBusy(true)
    setFailed(false)
    try {
      if (operation === 'publish') {
        if (!editor || !await flush()) throw new Error('canvas.unsaved')
        const baseRevision = revision.current, pageId = editor.getCurrentPageId()
        const blob = await boardImage(editor, assets, board.licenseKey)
        const png = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1])
          reader.onerror = reject
          reader.readAsDataURL(blob)
        })
        if (!alive.current || changes.dirty || revision.current !== baseRevision || pageId !== editor.getCurrentPageId())
          throw new Error('canvas.version_conflict')
        setShare(await action(board, 'board.publish', { png, pageId, baseRevision, requestId: createSecureUuid(), previous: share?.publicationId ?? null,
          accessMode: 'public_link', targetMode: 'version', userConfirmedPublicLink: true }))
      } else if (operation === 'revoke') {
        setShare(await action(board, 'board.revoke', { previous: share?.publicationId }))
      } else {
        const latest = await action(board, 'board.publication')
        setShare(old => latest.publicationId && latest.publicationId === old?.publicationId ? old : latest)
      }
    } catch {
      setFailed(true)
      // A concurrent replacement or a lost reply requires a fresh read before further mutations.
      setShare(undefined)
      if (operation !== 'read') {
        try { setShare(await action(board, 'board.publication')) } catch { /* keep actions disabled */ }
      }
    } finally { setBusy(false) }
  }
  function copy(key: string, payload: RemotePayloadObject) {
    void invokeClientCommand(key, payload).then(result => {
      if (isObject(result.result) && result.result.success === false) throw new Error('canvas.copy_failed')
      notify('success', t('board.copied'))
    }).catch(() => notify('error', t('board.copyFailed')))
  }
  return <RemoteI18nProvider i18n={i18n}>
    <main className="cw-workspace" onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}>
      <header className="cw-toolbar">
        <div className="cw-toolbar-title">
          <Button size="sm" variant="ghost" onClick={async () => {
            if (await flush()) await invokeClientCommand('workbench.content.close', {})
            else notify('warning', t('board.unsaved'))
          }}>{t('board.back')}</Button>
          <strong className="cw-picker-title">{board?.title}</strong>
          <Badge variant="secondary" role="status">{t(`board.${status}`)}</Badge>
          {(status === 'failed' || status === 'disconnected') &&
            <Button variant="outline" size="sm" onClick={() => setRetry(v => v + 1)}>{t('board.retry')}</Button>}
        </div>
        <div className="cw-toolbar-actions">
          <AvatarGroup>{people.slice(0, 5).map(person => <Avatar key={person.clientId} title={person.displayName}>
            <AvatarFallback>{person.displayName.slice(0, 2)}</AvatarFallback></Avatar>)}</AvatarGroup>
          {board && <Button size="sm" variant="outline" onClick={() => copy('workbench.content.copyLink',
            { providerKey: 'platform.content.catalog', resourceId: board.contentId })}>{t('board.link')}</Button>}
          {canManage && <Button size="sm" onClick={() => { setSharing(true); void manage('read') }}>{t('board.public')}</Button>}
        </div>
      </header>
      <div className="cw-canvas" onPointerDownCapture={keepCamera} onWheelCapture={keepCamera} onKeyDownCapture={keepCamera}>
        {board && snapshot && <Tldraw assetUrls={assets} locale={locale} licenseKey={board.licenseKey} snapshot={snapshot}
          onMount={instance => {
            current.current = instance
            instance.updateInstanceState({ isReadonly: !writable.current })
            fitIncoming.current = !instance.getCurrentPageShapeIds().size
            fitBoard(instance)
            setEditor(instance)
            return instance.store.listen(entry => {
              if (writable.current) applyTldrawChangesToYDoc(doc, entry.changes)
            }, { source: 'user', scope: 'document' })
          }} />}
        {editor && <Pointers editor={editor} people={people} self={connection.current?.client.selfClientId} />}
      </div>
      <Dialog open={sharing} onOpenChange={open => { if (!busy) setSharing(open) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t('board.public')}</DialogTitle><DialogDescription>{t('board.explain')}</DialogDescription></DialogHeader>
          {share?.publicationId && !share.shareUrl && <p>{t('board.otherAccess')}</p>}
          {typeof share?.shareUrl === 'string' && <>
            <p>{t('board.published', { revision: String(share.revision) })}</p>
            <Input aria-label={t('board.linkPublic')} readOnly value={share.shareUrl} onFocus={event => event.target.select()} />
            <Button disabled={busy} variant="outline" onClick={() => copy('workbench.clipboard.write', { text: share.shareUrl })}>{t('board.copyPublic')}</Button>
          </>}
          {busy && <p role="status">{t('board.pending')}</p>}
          {failed && <p role="alert">{t('board.shareFailed')}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setSharing(false)}>{t('board.cancel')}</Button>
            {share?.publicationId && <Button variant="destructive" disabled={busy} onClick={() => void manage('revoke')}>{t('board.revoke')}</Button>}
            <Button disabled={busy || !share || !editor?.getCurrentPageShapeIds().size || status !== 'saved'} onClick={() => void manage('publish')}>{t('board.confirm')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  </RemoteI18nProvider>
}

function Pointers({ editor, people, self }: { editor: Editor; people: CanvasPresenceState[]; self?: string | null }) {
  const [, refresh] = useState(0)
  useEffect(() => editor.store.listen(() => refresh(n => n + 1), { scope: 'session' }), [editor])
  const bounds = editor.getViewportScreenBounds()
  return <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
    {people.filter(p => p.clientId !== self && p.pageId === editor.getCurrentPageId() && p.pointer?.visible).map(person => {
      const point = editor.pageToScreen({ x: denormalize(person.pointer!.x), y: denormalize(person.pointer!.y) })
      return <span key={person.clientId} style={{ position: 'absolute', top: point.y - bounds.y, left: point.x - bounds.x, color: person.color }}>
        ◤ {person.displayName} {person.selection?.elementIds?.length || ''}
      </span>
    })}
  </div>
}
