import { EvidenceApp } from './evidence-app'
import { openDashboardTab } from './open-dashboard-tab'
import { LibraryApp } from './library-app'
import { waitForDashboardSave } from './save-progress'
import { createDashboardQuerySession } from '../lib/query-session'
import { toDataAnalyticsPayload } from '../lib/renderer'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { z } from 'zod/v3'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, Button, Input, Textarea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, RefreshCw, Save, Badge, Database, MousePointer2 } from '@xpert-ai/plugin-shadcn-ui'
import { dashboardSchema, type DashboardManifest } from '../lib/dashboard.schema'
import { dashboardSummarySchema as summarySchema, dashboardSavedSchema as savedSchema, dashboardViewDataSchema as listSchema } from '../lib/dashboard-view.schema'
import { startBridge, requestHost, selectDashboard, navigateDashboard, onPrepareClose, isViewVisible } from './bridge'
import { messages, i18n } from './i18n'
import { RemoteI18nProvider } from '@xpert-ai/plugin-shadcn-ui/i18n'
import { dashboardNavigationSchema, dashboardNavigationKey } from '../lib/dashboard-navigation'
import type { DashboardMode } from '../lib/project'
import './style.css'
import { HtmlDashboard, type HtmlDashboardHandle } from './html-dashboard'
import { StandardDashboard } from './standard-dashboard'
import { SourcesPanel, type SourceSelection } from './sources-panel'
import { dashboardComponents } from '../lib/dashboard-sources'
import { reduceSourceExecutions, renderDatasetSchema, type SourceExecution, type SourceEvent } from '../lib/source-executions'
import { ToolbarMenu } from './toolbar-menu'
import { DashboardPicker } from './dashboard-picker'
import { ImportDialog } from './import-dialog'
import { ShareDialog } from './share-dialog'
import { DashboardStarter } from './dashboard-starter'
import { installArtifactDocumentFramePolicy } from '@xpert-ai/plugin-sdk/artifact-document'

installArtifactDocumentFramePolicy(document)

declare global { interface Window { __ANALYTICS_RENDERER_HTML__: string; __DASHBOARD_READ_ONLY__?: boolean; __DASHBOARD_SINGLE__?: boolean; __DASHBOARD_PAGE__?: 'explore' | 'templates' | 'data' | 'evidence' } }
const singleDashboard = window.__DASHBOARD_SINGLE__ === true
const readOnly = window.__DASHBOARD_READ_ONLY__ === true
const actionSchema = z.object({ success: z.literal(true), data: z.unknown() })

type Summary = z.infer<typeof summarySchema>
type Saved = z.infer<typeof savedSchema>
type ControlValue = string | number | boolean | null

function App() {
  const [t, setMessages] = React.useState(() => messages('en-US'))
  const [pickerOpen, setPickerOpen] = React.useState(false)
  const pickerNavigation = React.useRef(false)
  const [list, setList] = React.useState<Summary[]>([])
  const [selectedDashboard, setSelectedDashboard] = React.useState<Summary | null>(null)
  const [access, setAccess] = React.useState({ project: false, archived: false, canReadDraft: false, canEdit: false, canManage: false })
  const [currentProject, setCurrentProject] = React.useState<z.infer<typeof listSchema>['meta']['currentProject']>(null)
  const [mode, setMode] = React.useState<DashboardMode>('published')
  const modeRef = React.useRef<DashboardMode>()
  const [savedReceipt, setSavedReceipt] = React.useState<string | null>(null)
  const [openingDocument, setOpeningDocument] = React.useState(false)
  const documentTransition = React.useRef<number>()
  const [notice, setNotice] = React.useState('')
  const [pagination, setPagination] = React.useState({ page: 1, pageSize: 50, hasMore: false })
  const canEdit = !readOnly && access.canEdit
  const canManage = !readOnly && access.canManage
  const [sources, setSources] = React.useState<z.infer<typeof listSchema>['meta']['sources']>([])
  const [saved, setSaved] = React.useState<Saved | null>(null)
  const [versions, setVersions] = React.useState<Summary[]>([])
  const [controls, setControls] = React.useState<Record<string, ControlValue>>({})
  const [html, setHtml] = React.useState('')
  const [busy, setBusy] = React.useState(true)
  const [saveProgress, setSaveProgress] = React.useState('')
  const [error, setError] = React.useState('')
  const [status, setStatus] = React.useState('')
  const [refreshSeconds, setRefreshSeconds] = React.useState('off')
  const [cacheSeconds, setCacheSeconds] = React.useState('off')
  const cacheSecondsRef = React.useRef(cacheSeconds)
  cacheSecondsRef.current = cacheSeconds
  const [editor, setEditor] = React.useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = React.useState<(Summary & { projectId?: string }) | null>(null)
  const [deleteError, setDeleteError] = React.useState('')
  const [deleting, setDeleting] = React.useState(false)
  const [confirmPublish, setConfirmPublish] = React.useState<Saved | null>(null)
  const [confirmRestore, setConfirmRestore] = React.useState<{ artifactId: string; versionId: string; expectedRevision: number; expectedCurrentVersionId: string | null } | null>(null)
  const [partial, setPartial] = React.useState(false)
  const [unavailableDatasets, setUnavailableDatasets] = React.useState<string[]>([])
  const [importing, setImporting] = React.useState(false)
  const [download, setDownload] = React.useState<{url: string; fileName: string} | null>(null)
  const [sourceSelection, setSourceSelection] = React.useState<SourceSelection | null>(null)
  const [inspect, setInspect] = React.useState(false)
  const [executions, setExecutions] = React.useState<Record<string, SourceExecution>>({})
  React.useEffect(() => {
    if (!inspect) return
    const exit = (event: KeyboardEvent) => { if (event.key === 'Escape') setInspect(false) }
    window.addEventListener('keydown', exit)
    return () => window.removeEventListener('keydown', exit)
  }, [inspect])
  const sourcesButton = React.useRef<HTMLButtonElement>(null)
  const onExecution = React.useCallback((event: SourceEvent) => setExecutions(current => reduceSourceExecutions(current, event)), [])
  React.useEffect(() => {
    if (!saved?.manifest.presentation) return
    setUnavailableDatasets(saved.manifest.bindings.filter(binding => executions[binding.id]?.state === 'failed').map(binding => binding.output.datasetId))
    setPartial(Object.values(executions).some(execution => execution.state === 'succeeded' && execution.result?.completeness.truncated))
  }, [executions, saved?.manifest])
  function inspectComponent(id: string | null) {
    const component = saved && dashboardComponents(saved.manifest).find(item => item.id === id)
    setSourceSelection({ componentId: id, ...(component?.sources.length === 1 ? { bindingId: component.sources[0].bindingId } : {}) })
  }
  function closeSources() { setSourceSelection(null); sourcesButton.current?.focus() }
  const [sharing, setSharing] = React.useState(false)
  const requestSequence = React.useRef(0), operationSequence = React.useRef(0)
  const listSequence = React.useRef(0)
  const activeArtifactId = React.useRef<string>()
  const navigationTarget = React.useRef<z.infer<typeof listSchema>['meta']['navigationTarget']>()
  const navigationKey = React.useRef<string>()
  const appliedControls = React.useRef<Record<string, ControlValue>>({})
  const standardSession = React.useRef<ReturnType<typeof createDashboardQuerySession>>()
  const standardKey = React.useRef('')
  const saveObserver = React.useRef<AbortController>()
  React.useEffect(() => () => { standardSession.current?.dispose(); saveObserver.current?.abort() }, [])
  const htmlDashboard = React.useRef<HtmlDashboardHandle>(null)

  const editRef = React.useRef({ dirty: false, resourceId: '' })
  const isDirty = editor !== null && editor !== JSON.stringify(saved?.manifest, null, 2)
  editRef.current = { dirty: isDirty || busy && editor !== null, resourceId: saved?.artifactId ?? '' }
  const reportDirty = (dirty: boolean) => { if (saved) void requestHost('invokeClientCommand', { commandKey: 'workbench.content.status', payload: { resourceId: saved.artifactId, title: saved.title, dirty } }).catch(() => undefined) }
  React.useEffect(() => { reportDirty(isDirty || busy && editor !== null) }, [isDirty, busy, editor === null, saved?.artifactId, saved?.title])
  React.useEffect(() => onPrepareClose(id => id !== editRef.current.resourceId || !editRef.current.dirty), [])
  function clearDocument() {
    documentTransition.current = undefined; setOpeningDocument(false); setSavedReceipt(null)
    modeRef.current = undefined; setMode('published')
    saveObserver.current?.abort(); setSaveProgress('')
    standardSession.current?.dispose(); standardSession.current = undefined; standardKey.current = ''
    activeArtifactId.current = undefined
    setNotice(''); setHtml(''); setUnavailableDatasets([]); setSaved(null); setSelectedDashboard(null); setEditor(null); setVersions([])
    setSharing(false); setConfirmRestore(null); setConfirmPublish(null); setConfirmDelete(null); setDeleteError('')
    setControls({}); setStatus(''); setPartial(false)
    setSourceSelection(null); setInspect(false); setExecutions({}); setDownload(null); setImporting(false)
  }
  function selectEditorTarget(target: Parameters<typeof selectDashboard>[0]) {
    return selectDashboard(target)
  }
  async function load(artifactId?: string, versionId?: string, requestedMode = modeRef.current, page = 1, draftRevision?: number) {
    const sequence = requestSequence.current
    const listRequest = ++listSequence.current
    const result = listSchema.parse(await requestHost('requestData', { query: { page, pageSize: 50, parameters: { ...(draftRevision ? { draftRevision } : {}), ...(artifactId ? { artifactId } : {}), ...(versionId ? { versionId } : {}), ...(requestedMode ? { mode: requestedMode } : {}) } } })).meta
    if (sequence === requestSequence.current && listRequest === listSequence.current) { setList(previous => page === 1 ? result.dashboards : [...previous, ...result.dashboards.filter(item => !previous.some(old => old.artifactId === item.artifactId))]); setSources(result.sources); navigationTarget.current = result.navigationTarget; setCurrentProject(result.currentProject ?? null); if (result.access) setAccess(result.access); if (result.pagination) setPagination(result.pagination) }
    return result
  }
  function setSavedDocument(target: Saved, selectedMode: DashboardMode) {
    // Catalog refreshes must never change the mode of the selected document.
    modeRef.current = selectedMode; setMode(selectedMode); setSaved(target)
  }
  function beginDocumentTransition() {
    const sequence = ++requestSequence.current
    documentTransition.current = sequence; setOpeningDocument(true)
    return sequence
  }
  function finishDocumentTransition(sequence: number) {
    if (documentTransition.current === sequence) { documentTransition.current = undefined; setOpeningDocument(false) }
  }
  async function query(target: Saved, values: Record<string, ControlValue>, force = false, only?: string[]) {
    if (!target.versionId && !target.draftRevision) throw new Error('Missing saved definition')
    const key = JSON.stringify([target.artifactId, target.versionId, target.draftRevision])
    let initial = false
    if (!standardSession.current || standardKey.current !== key) {
      standardSession.current?.dispose()
      standardKey.current = key
      initial = true
      standardSession.current = createDashboardQuerySession(target.manifest, async input =>
        renderDatasetSchema.parse(actionSchema.parse(await requestHost('executeAction', { actionKey: 'query-binding',
          input: { artifactId: target.artifactId, versionId: target.versionId ?? undefined,
            ...(target.isDraft ? { draftRevision: target.draftRevision } : {}), ...input } })).data),
        (datasets, failures) => {
          setUnavailableDatasets(failures)
          setHtml(datasets.length ? rendererHtml(toDataAnalyticsPayload(target.manifest, datasets)) : '')
          setPartial(datasets.some(dataset => dataset.completeness.truncated))
          setStatus(datasets.map(dataset => dataset.freshness.sourceFetchedAt).sort()[0] ?? '')
        }, onExecution, setBusy, () => cacheSecondsRef.current === 'off' ? 0 : Number(cacheSecondsRef.current) * 1000)
    }
    if (!only) appliedControls.current = { ...values }
    await standardSession.current.query(values, force ? 'refresh' : initial ? 'initial' : 'interactive', only)
  }
  async function retrySource(bindingId: string) {
    const current = autoRefresh.current
    if (!current.saved) return
    if (current.saved.manifest.presentation) htmlDashboard.current?.refresh(bindingId)
    else await query(current.saved, appliedControls.current, true, [bindingId])
  }
  async function open(artifactId: string, versionId?: string, reflectNavigation = true, requestedMode = modeRef.current, draftRevision?: number) {
    // A document tab never changes identity to another dashboard.
    if (!readOnly && singleDashboard && activeArtifactId.current && activeArtifactId.current !== artifactId) {
      await openDashboardTab(artifactId, versionId, requestedMode); return
    }
    clearDocument()
    const sequence = beginDocumentTransition()
    activeArtifactId.current = artifactId
    try {
      const result = await load(artifactId, versionId, requestedMode, 1, draftRevision), target = result.saved
      if (sequence !== requestSequence.current) return
      if (!readOnly && !singleDashboard && result.currentProject && result.access?.project) {
        // Consume the legacy collection selection before handing off. Reopening the
        // same message card must produce a fresh selection; the collection stays a directory.
        await requestHost('invokeClientCommand', { commandKey: 'workbench.navigation.open', payload: { ...result.navigationTarget, parameters: {} } })
        if (sequence !== requestSequence.current) return
        await openDashboardTab(artifactId, versionId, result.mode)
        if (sequence === requestSequence.current) activeArtifactId.current = undefined
        return
      }
      setSelectedDashboard(result.selectedDashboard ?? result.dashboards.find(item => item.artifactId === artifactId) ?? null)
      if (result.notice === 'not_published') {
        setNotice(t.notPublished)
        if (!readOnly) { await selectEditorTarget(null); if (sequence === requestSequence.current && reflectNavigation) await navigateDashboard(result.navigationTarget, artifactId, undefined, result.mode) }
        return
      }
      if (!target || !target.versionId && !target.draftRevision) throw new Error('Dashboard is unavailable')
      const defaults = Object.fromEntries(target.manifest.controls.filter((control) => control.defaultValue !== undefined).map((control) => [control.controlId, control.defaultValue ?? null]))
      setSavedDocument(target, result.mode ?? 'published'); setVersions(result.versions ?? []); setControls(defaults); setStatus(''); setPartial(false)
      if (!readOnly && reflectNavigation) {
        navigationKey.current = dashboardNavigationKey({ artifactId, versionId, mode: result.mode })
        await navigateDashboard(result.navigationTarget, artifactId, versionId, result.mode)
        if (sequence !== requestSequence.current) return
      }
      if (!readOnly) await selectEditorTarget({ artifactId: target.artifactId,
        ...(result.mode === 'published' ? { versionId: target.versionId ?? undefined } : { draftRevision: target.draftRevision }) })
      if (sequence !== requestSequence.current) return
      if (!target.manifest.presentation && target.manifest.bindings.length) await query(target, defaults)
    } finally { finishDocumentTransition(sequence) }
  }
  async function edit() {
    const target = autoRefresh.current.saved
    if (!target) return
    const sequence = beginDocumentTransition()
    try {
      const result = await load(target.artifactId, undefined, 'draft')
      if (sequence !== requestSequence.current) return
      if (!result.saved) throw new Error(t.error)
      await selectEditorTarget({ artifactId: result.saved.artifactId, draftRevision: result.saved.draftRevision })
      if (sequence !== requestSequence.current) return
      setSavedDocument(result.saved, 'draft'); setVersions(result.versions ?? []); setEditor(JSON.stringify(result.saved.manifest, null, 2))
    } finally { finishDocumentTransition(sequence) }
  }
  async function run(work: () => Promise<void>) {
    const operation = ++operationSequence.current
    setBusy(true); setError('')
    try { await work() } catch (error) { if (operation === operationSequence.current) setError(error instanceof Error && error.message === 'DASHBOARD_DRAFT_ACCESS_DENIED' ? t.draftAccessDenied : error instanceof Error ? error.message : t.error) } finally { if (operation === operationSequence.current) setBusy(false) }
  }
  const autoRefresh = React.useRef({ saved, controls, busy, editor, confirmDelete, confirmRestore, confirmPublish })
  autoRefresh.current = { saved, controls, busy, editor, confirmDelete, confirmRestore, confirmPublish }
  async function refreshSaved() {
    if (documentTransition.current !== undefined) return
    const current = autoRefresh.current
    if (!current.saved) { await openPicker(); return }
    if (editRef.current.dirty || current.editor !== null) return
    const previous = current.saved, sequence = ++requestSequence.current
    const selectedMode = modeRef.current
    const result = await load(previous.artifactId, selectedMode === 'draft' ? undefined : previous.versionId ?? undefined, selectedMode)
    if (sequence !== requestSequence.current || activeArtifactId.current !== previous.artifactId || editRef.current.dirty || autoRefresh.current.editor !== null) return
    setSelectedDashboard(result.selectedDashboard ?? result.dashboards.find(item => item.artifactId === previous.artifactId) ?? null)
    const target = result.saved
    if (!target) { clearDocument(); throw new Error('Dashboard is unavailable') }
    if (target.draftRevision !== previous.draftRevision || target.versionId !== previous.versionId) { setExecutions({}); setSourceSelection(null); setInspect(false); setDownload(null) }
    setSavedDocument(target, result.mode ?? selectedMode ?? 'published'); setVersions(result.versions ?? [])
    if (!readOnly) await selectEditorTarget({ artifactId: target.artifactId,
      ...(result.mode === 'draft' ? { draftRevision: target.draftRevision } : { versionId: target.versionId ?? undefined }) })
    if (sequence !== requestSequence.current || editRef.current.dirty || autoRefresh.current.editor !== null) return
    if (!target.manifest.presentation) await query(target, appliedControls.current, true)
    else if (target.draftRevision === previous.draftRevision && target.versionId === previous.versionId) htmlDashboard.current?.refresh()
    // A new HTML revision remounts with its exact bindings and dependency snapshot.
  }
  React.useEffect(() => {
    if (refreshSeconds === 'off') return
    let stopped = false, pending = false
    const refresh = async () => {
      const current = autoRefresh.current
      if (stopped || !isViewVisible() || pending || current.busy || current.confirmDelete || current.confirmRestore || current.confirmPublish || current.editor !== null || !current.saved?.manifest.bindings.length) return
      pending = true
      try {
        await refreshSaved()
      } catch { if (!stopped) setError(t.error) }
      finally { pending = false }
    }
    const interval = Math.max(Number(refreshSeconds) * 1000, (saved?.manifest.bindings.length ?? 0) * 2000)
    const timer = window.setInterval(() => void refresh(), interval)
    document.addEventListener('visibilitychange', refresh)
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [refreshSeconds, saved?.artifactId, t.error])
  async function openPicker(explicitNew = false) {
    const sequence = ++requestSequence.current
    clearDocument()
    const result = await load(undefined, undefined, explicitNew ? 'draft' : undefined)
    if (sequence !== requestSequence.current) return
    // A share response already resolves one authorized immutable target; it is not a picker fallback.
    if (readOnly && result.saved) {
      await open(result.saved.artifactId, result.saved.versionId ?? undefined, false)
      return
    }
    if (explicitNew && !readOnly) await selectEditorTarget(null)
  }
  React.useEffect(() => startBridge((locale, query) => {
    setMessages(messages(locale))
    const parsed = dashboardNavigationSchema.safeParse(query ?? {})
    if (!parsed.success) {
      ++requestSequence.current; navigationKey.current = undefined; clearDocument()
      void run(async () => { throw new Error('DASHBOARD_NAVIGATION_INVALID') })
      return
    }
    const target = parsed.data, key = dashboardNavigationKey(target)
    if (key === navigationKey.current) return
    navigationKey.current = key
    pickerNavigation.current = !!target.picker
    setPickerOpen(!!target.picker)
    void run(() => target.artifactId ? open(target.artifactId, target.versionId, false, target.mode, target.draftRevision) : openPicker(target.newDashboard))
  },
    (artifactId) => {
      if (activeArtifactId.current !== artifactId) {
        if (!singleDashboard) void load().catch(() => undefined)
        return
      }
      setSavedReceipt(artifactId)
    }, () => { ++requestSequence.current; ++operationSequence.current; ++listSequence.current; setBusy(false); setList([]); setCurrentProject(null); modeRef.current = undefined; navigationKey.current = undefined; clearDocument() }, () => {
      const target = autoRefresh.current.saved
      if (!readOnly && target) void selectEditorTarget({ artifactId: target.artifactId, ...(modeRef.current === 'draft' ? { draftRevision: target.draftRevision } : { versionId: target.versionId ?? undefined }) }).catch(() => undefined)
    }), [])

  React.useEffect(() => {
    // Coalesce receipts until navigation/editing settles, then use the committed selection.
    if (!savedReceipt || openingDocument || busy || editor !== null || editRef.current.dirty) return
    setSavedReceipt(null)
    if (activeArtifactId.current === savedReceipt && saved?.artifactId === savedReceipt && mode === 'draft') void run(refreshSaved)
    else if (!singleDashboard) void load().catch(() => undefined)
  }, [savedReceipt, openingDocument, busy, editor, saved, mode])

  async function exportDashboard() {
    if (!saved) return
    const fileKey = saved.isDraft ? `archive/${saved.artifactId}/draft/${saved.draftRevision}` : `archive/${saved.artifactId}/version/${saved.versionId}`
    const file = z.object({ url: z.string().url(), fileName: z.string() }).parse(await requestHost('requestFileAccess', { fileKey, purpose: 'download' }))
    setDownload(file)
    const link = document.createElement('a')
    link.href = file.url; link.download = file.fileName; link.rel = 'noopener'
    document.body.append(link); link.click(); link.remove()
  }
  async function save() {
    saveObserver.current?.abort()
    const observer = new AbortController(); saveObserver.current = observer
    const manifest = dashboardSchema.parse(JSON.parse(editor ?? ''))
    const expectedVersionId = saved?.manifest.id === manifest.id ? saved.versionId ?? null : null
    const value = actionSchema.parse(await requestHost('executeAction', { actionKey: 'save', input: { manifest, expectedVersionId, expectedRevision: saved?.manifest.id === manifest.id ? saved.draftRevision ?? 0 : 0 } })).data
    const result = await waitForDashboardSave(value, progress => setSaveProgress(i18n.t('saveProgress', { requestId: progress.requestId, completed: progress.completed, total: progress.total, stage: i18n.t(`saveStage${progress.stage}` as keyof typeof t) })), observer.signal)
    if (observer.signal.aborted) return
    setSaveProgress('')
    await open(result.artifactId, undefined, true, 'draft')
  }
  async function prepareRestore() {
    if (!saved?.versionId || saved.isDraft) return
    const current = listSchema.parse(await requestHost('requestData', {
      query: { parameters: { artifactId: saved.artifactId, mode: 'draft' } }
    })).meta.saved
    if (!current) throw new Error(t.error)
    setConfirmRestore({ artifactId: saved.artifactId, versionId: saved.versionId,
      expectedRevision: current.draftRevision ?? 0, expectedCurrentVersionId: current.baseVersionId ?? current.versionId ?? null })
  }
  async function restoreVersion() {
    if (!confirmRestore) return
    const target = confirmRestore
    actionSchema.parse(await requestHost('executeAction', { actionKey: 'restore-version', input: target }))
    setConfirmRestore(null)
    await open(target.artifactId, undefined, true, 'draft')
    setNotice(t.restoredDraft)
  }
  async function publish() {
    if (!confirmPublish?.draftRevision) return
    const result = summarySchema.parse(actionSchema.parse(await requestHost('executeAction', { actionKey: 'publish', input: {
      artifactId: confirmPublish.artifactId, expectedRevision: confirmPublish.draftRevision, expectedCurrentVersionId: confirmPublish.baseVersionId ?? confirmPublish.versionId ?? null, confirmed: true
    } }).catch(error => {
      if (error instanceof Error && error.message === 'DASHBOARD_PUBLISH_SHARE_BLOCKED') {
        setConfirmPublish(null)
        throw new Error(t.publishShareBlocked)
      }
      throw error
    })).data)
    setConfirmPublish(null)
    await open(result.artifactId, result.versionId ?? undefined, true, 'published')
  }
  async function deleteDashboard() {
    const target = confirmDelete
    if (deleting || !target?.canDelete || !target.draftRevision) return
    setDeleteError(''); setDeleting(true)
    try {
      const receipt = z.object({ artifactId: z.literal(target.artifactId) }).parse(actionSchema.parse(await requestHost('executeAction', {
        actionKey: 'delete', input: { artifactId: target.artifactId, expectedRevision: target.draftRevision, confirmed: true, ...(target.projectId ? { projectId: target.projectId } : {}) }
      })).data)
      setConfirmDelete(null)
      setList(items => items.filter(item => item.artifactId !== receipt.artifactId))
      // Include a pending reopen of this dashboard, but preserve navigation to another one.
      if (activeArtifactId.current === receipt.artifactId) {
        ++requestSequence.current
        clearDocument()
        navigationKey.current = dashboardNavigationKey({ artifactId: undefined, versionId: undefined })
        await selectEditorTarget(null)
        if (singleDashboard) {
          await requestHost('invokeClientCommand', { commandKey: 'workbench.content.close', payload: {} })
          return
        }
        await navigateDashboard(navigationTarget.current)
      }
      await load()
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : t.error)
      throw error
    } finally { setDeleting(false) }
  }
  function requestDelete(target: Summary, projectId?: string) {
    if (readOnly || !target.canDelete || !target.draftRevision) return
    setPickerOpen(false)
    setDeleteError(''); setConfirmDelete({ ...target, ...(projectId ? { projectId } : {}) })
  }
  async function switchProject(projectId: string, artifactId?: string, newDashboard = false, requestedMode?: DashboardMode) {
    if (projectId === currentProject?.id) return
    const result = await requestHost('invokeClientCommand', { commandKey: 'workbench.navigation.open', payload: {
      target: 'assistant.project', projectId, viewKey: 'live-dashboard__live-dashboard',
      ...(artifactId ? { selectionId: artifactId } : {}), parameters: newDashboard ? { newDashboard: true } : { ...(requestedMode ? { mode: requestedMode } : {}) }
    } })
    if (!z.object({ success: z.literal(true) }).safeParse(result).success) throw new Error(t.projectSwitchFailed)
  }
  function togglePicker(open: boolean) {
    setPickerOpen(open)
    if (!open && pickerNavigation.current) {
      pickerNavigation.current = false
      navigationKey.current = dashboardNavigationKey({ artifactId: undefined, versionId: undefined })
      void requestHost('invokeClientCommand', { commandKey: 'workbench.navigation.open', payload: { ...navigationTarget.current, parameters: {} } }).catch(() => undefined)
    }
  }
  const filters = saved && !saved.manifest.presentation && !!saved.manifest.controls.length && <section className="dashboard-filters flex flex-wrap items-end gap-3 px-4 pb-3" onKeyDown={event => {
    // Artifact frames disallow native form submission; keep Enter local to text inputs.
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      if (!busy) void run(() => query(saved, controls))
    }
  }}>
    {saved.manifest.controls.map((control) => <Filter key={control.controlId} control={control} value={controls[control.controlId] ?? null} disabled={busy} onChange={(value) => setControls((current) => ({ ...current, [control.controlId]: value }))}/>)}
    <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => query(saved, controls))}>{t.apply}</Button>
  </section>
  const toolbar = <header className="dashboard-header border-b">
    <div className="dashboard-toolbar">
      <div className="toolbar-heading">
      <h1 title={readOnly || singleDashboard ? saved?.title ?? t.title : undefined} className={readOnly || singleDashboard ? 'toolbar-title text-base font-semibold' : 'sr-only'}>{readOnly || singleDashboard ? saved?.title ?? t.title : t.title}</h1>
      {!readOnly && !singleDashboard && <DashboardPicker value={saved?.artifactId ?? ''} selectedTitle={saved?.title} project={currentProject ?? null} disabled={busy || deleting || editor !== null}
        open={pickerOpen} onOpenChange={togglePicker} t={t} onDelete={requestDelete}
        onShared={referenceId => { void run(async () => {
          const result = await requestHost('invokeClientCommand', { commandKey: 'workbench.resource.open', payload: { kind: 'group-reference', id: referenceId } })
          if (!z.object({ success: z.literal(true) }).safeParse(result).success) throw new Error(t.discoveryOpenFailed)
          setPickerOpen(false); pickerNavigation.current = false
        }) }}
        onChange={(id, projectId, requestedMode) => { setPickerOpen(false); pickerNavigation.current = false; void run(() => projectId && projectId !== currentProject?.id ? switchProject(projectId, id, false, requestedMode) : open(id, undefined, true, requestedMode)) }}
        onNew={projectId => { setPickerOpen(false); pickerNavigation.current = false; void run(async () => {
          if (projectId && projectId !== currentProject?.id) { await switchProject(projectId, undefined, true); return }
          await openPicker(true); navigationKey.current = dashboardNavigationKey({ artifactId: undefined, versionId: undefined, newDashboard: true }); await navigateDashboard(navigationTarget.current)
        }) }}/ >}
      {saved && <Badge variant="secondary" className="toolbar-version" role="status">{saved.isDraft ? i18n.t('draftRevision', { revision: saved.draftRevision ?? '—' }) : i18n.t('publishedVersion', { version: saved.versionNumber ?? '—' })}</Badge>}
      </div>
      <div className="toolbar-actions">
        {canEdit && saved?.versionId && !saved.isDraft && <Button variant="outline" disabled={busy || editor !== null} onClick={() => void run(async () => {
          await requestHost('invokeClientCommand', { commandKey: 'workbench.navigation.open', payload: { target: 'workbench.view', viewKey: 'live-dashboard-evidence__analysis-evidence', parameters: { artifactId: saved.artifactId, versionId: saved.versionId, controls, title: saved.title } } })
        })}>{t.evidenceCapture}</Button>}
        {canEdit && saved && editor === null && <>
          <Button variant={inspect ? 'secondary' : 'ghost'} size="icon" aria-label={t.inspect} title={t.inspect} aria-pressed={inspect} onClick={() => setInspect(value => !value)}><MousePointer2/></Button>
          <Button ref={sourcesButton} variant={sourceSelection ? 'secondary' : 'ghost'} aria-label={t.sources} aria-expanded={!!sourceSelection} onClick={() => sourceSelection ? closeSources() : setSourceSelection({})}><Database/><span className="hidden lg:inline">{t.sources}</span><span className="hidden sm:inline">{saved.manifest.bindings.length}</span></Button>
        </>}
        {canManage && saved?.isDraft && <Button disabled={busy || editor !== null || !saved.manifest.bindings.length} onClick={() => setConfirmPublish(saved)} aria-label={t.publish} title={t.publish}><Save/><span>{t.publish}</span></Button>}
        {!readOnly && <Button variant="ghost" size="icon" disabled={busy || editor !== null} aria-label={t.refresh} title={t.refresh} onClick={() => void run(refreshSaved)}>
          <RefreshCw className={busy ? 'motion-safe:animate-spin' : undefined}/>
        </Button>}
        <ToolbarMenu t={t} label={readOnly ? t.dashboardMenu : undefined} onRefresh={readOnly ? () => void run(refreshSaved) : undefined}
          disabled={busy || deleting || editor !== null} canEdit={canEdit} hasDashboard={!!saved} canShare={canManage && !!saved}
          canDelete={canManage && !!selectedDashboard?.canDelete && !!selectedDashboard.draftRevision} versions={versions} version={saved ? mode === 'draft' ? 'draft' : saved.versionId ?? undefined : undefined}
          onVersion={!readOnly && access.canReadDraft && saved ? id => void run(() => open(saved.artifactId, id === 'draft' ? undefined : id, true, id === 'draft' ? 'draft' : 'published')) : undefined}
          onRestore={canEdit && saved?.versionId && !saved.isDraft ? () => void run(prepareRestore) : undefined}
          onEdit={() => void run(edit)}
          onImport={() => setImporting(true)} onExport={() => void run(exportDashboard)} onShare={() => setSharing(true)}
          onDelete={() => { if (selectedDashboard) requestDelete(selectedDashboard) }}
          refreshSeconds={refreshSeconds} onRefreshSeconds={setRefreshSeconds} updatedAt={status}
          cacheSeconds={cacheSeconds} onCacheSeconds={saved?.manifest.presentation ? undefined : setCacheSeconds}/>
      </div>
    </div>
    {editor === null && filters}
    </header>
  const noQueryableData = !html && !saved?.manifest.presentation && unavailableDatasets.length > 0
  const unavailableViews = unavailableDatasets.flatMap(id => {
    const views = [...(saved?.manifest.charts ?? []), ...(saved?.manifest.tables ?? [])].filter(view => view.datasetId === id)
    return views.length ? views.map(view => view.title) : [id]
  })
  return <main className="dashboard-shell" data-read-only={readOnly || undefined}>
    {toolbar}
    {canEdit && importing && <ImportDialog t={t} onClose={() => setImporting(false)} onImported={async id => { setImporting(false); await run(() => open(id, undefined, true, 'draft')) }}/ >}
    {download && <p className="border-b px-4 py-2 text-sm"><a className="underline underline-offset-4" href={download.url} download={download.fileName} rel="noopener">{t.exportReady}</a></p>}
    {canManage && sharing && saved && <ShareDialog artifactId={saved.artifactId} versionId={saved.versionId ?? undefined} versions={versions} t={t} onClose={() => setSharing(false)}/>}
    <AlertDialog open={!!confirmDelete} onOpenChange={open => { if (!open && !busy && !deleting) setConfirmDelete(null) }}>
      <AlertDialogContent><AlertDialogTitle>{t.deleteDashboard}</AlertDialogTitle>
        <AlertDialogDescription>{i18n.t('confirmDeleteDashboard', { title: confirmDelete?.title ?? confirmDelete?.artifactId ?? '' })}</AlertDialogDescription>
        <p className="break-all text-xs text-muted-foreground">{confirmDelete?.artifactId}</p>
        {deleteError && <p role="alert" className="text-destructive">{deleteError}</p>}
        <AlertDialogFooter><AlertDialogCancel disabled={busy || deleting}>{t.cancel}</AlertDialogCancel>
          <Button variant="destructive" disabled={busy || deleting} onClick={() => void run(deleteDashboard)}>{deleting ? t.deleting : t.deleteDashboard}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={!!confirmRestore} onOpenChange={open => { if (!open && !busy) setConfirmRestore(null) }}>
      <AlertDialogContent><AlertDialogTitle>{t.restoreDraft}</AlertDialogTitle>
        <AlertDialogDescription>{t.confirmRestoreDraft}</AlertDialogDescription>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel>
          <Button disabled={busy} onClick={() => void run(restoreVersion)}>{t.restoreDraft}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={!!confirmPublish} onOpenChange={open => { if (!open && !busy) setConfirmPublish(null) }}>
      <AlertDialogContent><AlertDialogTitle>{t.publish}</AlertDialogTitle>
        <AlertDialogDescription>{t.confirmPublish} {confirmPublish?.manifest.title} · r{confirmPublish?.draftRevision}</AlertDialogDescription>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel>
          <Button disabled={busy} onClick={() => void run(publish)}>{t.confirm}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {notice && <p role="status" className="border-b px-4 py-3 text-muted-foreground">{notice}</p>}
    {saveProgress && <p role="status" className="border-b px-4 py-2 text-sm">{saveProgress}</p>}
    {error && <div role="alert" className="border-b px-4 py-3 text-destructive">{error}</div>}
    {editor !== null ? <section className="editor-panel p-4">
      <label className="text-sm font-medium" htmlFor="definition">{t.definition}</label>
      <Textarea id="definition" className="min-h-0 flex-1 font-mono text-xs" value={editor} onChange={(event) => { editRef.current.dirty = true; reportDirty(true); setEditor(event.target.value) }} disabled={busy}/>
      <details className="text-xs"><summary>{t.sources}</summary><pre className="max-h-32 overflow-auto">{JSON.stringify(sources, null, 2)}</pre></details>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setEditor(null)} disabled={busy}>{t.cancel}</Button><Button onClick={() => void run(save)} disabled={busy || !editor.trim()}><Save/>{t.save}</Button></div>
    </section> : <>
      {unavailableDatasets.length > 0 && !noQueryableData && <div role="alert" className="flex shrink-0 flex-wrap items-start gap-3 border-b px-4 py-3 pr-16 text-sm">
        <div className="min-w-0 flex-1"><p>{t.bindingUnavailable}</p><ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto break-words text-muted-foreground">{unavailableViews.map((title, index) => <li key={index}>{title}</li>)}</ul></div>
        <Button variant="outline" disabled={busy} onClick={() => void run(refreshSaved)}>{t.reloadData}</Button>
      </div>}
      {partial && <p role="status" className="px-4 py-2 text-sm">{t.partial}</p>}
      {inspect && <p role="status" className="border-b px-4 py-2 text-sm text-muted-foreground">{t.inspectHint}</p>}
      <div className="dashboard-workspace">
      <section className="canvas-panel" aria-busy={busy}>
        {busy && !html && !saved?.manifest.presentation && <div role="status" className="flex h-full items-center justify-center gap-2 p-6 text-muted-foreground"><RefreshCw aria-hidden="true" className="size-4 motion-safe:animate-spin"/>{t.loading}</div>}
        {!busy && noQueryableData && <div className="flex h-full min-h-0 flex-col overflow-y-auto px-6 py-12">
          <section role="alert" className="m-auto grid w-full max-w-xl gap-4">
            <p className="break-words text-sm text-muted-foreground">{saved?.title}</p>
            <h2 className="text-xl font-semibold">{t.dashboardDataUnavailable}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{t.dashboardDataUnavailableHint}</p>
            <div className="grid gap-2 text-sm"><p className="font-medium">{t.affectedViews}</p>
              <ul className="max-h-40 list-inside list-disc overflow-y-auto break-words text-muted-foreground">{unavailableViews.map((title, index) => <li key={index}>{title}</li>)}</ul>
            </div>
            <div><Button disabled={busy} onClick={() => void run(refreshSaved)}><RefreshCw aria-hidden="true"/>{t.reloadData}</Button></div>
          </section>
        </div>}
        {!busy && !html && !saved?.manifest.presentation && !error && !unavailableDatasets.length && (!saved && canEdit
          ? <DashboardStarter t={t} onStart={text => run(async () => {
            await selectEditorTarget(null)
            await requestHost('invokeClientCommand', { commandKey: 'assistant.chat.send_message', payload: { text } })
          })}/>
          : <p className="p-6 text-muted-foreground">{t.empty}</p>)}
        {saved?.manifest.presentation && <HtmlDashboard ref={htmlDashboard} artifactId={saved.artifactId} versionId={saved.versionId ?? undefined} draftRevision={saved.isDraft ? saved.draftRevision : undefined}
          manifest={saved.manifest} dependencies={saved.dependencies ?? []} inspect={canEdit && inspect} onInspect={inspectComponent} onInspectExit={() => setInspect(false)} onExecution={onExecution} onBusy={setBusy} onError={setError} onResult={result => { setError(''); setPartial(result.partial); setStatus(result.fetchedAt) }}/ >}
        {html && saved && <StandardDashboard html={html} manifest={saved.manifest} inspect={canEdit && inspect} onInspect={inspectComponent} onExit={() => setInspect(false)}/>}
      </section>
      {canEdit && saved && sourceSelection && <SourcesPanel busy={busy} manifest={saved.manifest} selection={sourceSelection} executions={executions} onSelect={setSourceSelection} onClose={closeSources} onRetry={id => void retrySource(id).catch(error => setError(String(error)))} t={t}/>}
      </div>
    </>}
  </main>
}
function Filter({ control, value, onChange, disabled }: { control: DashboardManifest['controls'][number]; value: ControlValue; onChange: (value: ControlValue) => void; disabled: boolean }) {
  return <div className="grid gap-1.5"><label htmlFor={control.controlId} className="text-xs text-muted-foreground">{control.label}</label>
    {control.allowedValues ? <Select value={JSON.stringify(value)} onValueChange={(value) => onChange(z.union([z.string(), z.number(), z.boolean(), z.null()]).parse(JSON.parse(value)))} disabled={disabled}>
      <SelectTrigger id={control.controlId} className="w-44"><SelectValue/></SelectTrigger><SelectContent>{control.allowedValues.map((value) => <SelectItem key={JSON.stringify(value)} value={JSON.stringify(value)}>{String(value ?? '—')}</SelectItem>)}</SelectContent>
    </Select> : control.type === 'boolean' ? <Select value={String(value)} onValueChange={(value) => onChange(value === 'true')} disabled={disabled}>
      <SelectTrigger id={control.controlId} className="w-44"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="true">true</SelectItem><SelectItem value="false">false</SelectItem></SelectContent>
    </Select> : <Input id={control.controlId} className="w-44" disabled={disabled} type={control.type === 'date' ? 'date' : control.type === 'number' ? 'number' : 'text'} value={value === null ? '' : String(value)} onChange={(event) => onChange(event.target.value === '' ? null : control.type === 'number' ? Number(event.target.value) : event.target.value)}/>}
  </div>
}
function rendererHtml(payload: unknown) {
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
  // The renderer's default fetch shim assumes an HTTP origin. srcDoc is opaque, so provide its
  // three read-only in-memory endpoints before the unchanged renderer bundle initializes.
  const setup = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"><script>window.__DATASCIENCE_ARTIFACT_HOSTING__={mode:'site_creator',readOnly:true,controls:{edit:false,exportHostedLink:false,hostedLink:false}};window.xpertai={toolOutput:${json(payload)},toolResponseMetadata:${json(payload)},availableDisplayModes:['inline','fullscreen'],displayMode:'fullscreen',hostContext:{availableDisplayModes:['inline','fullscreen'],displayMode:'fullscreen'}};
  window.__datascienceArtifactFetchShimInstalled=true;
  window.fetch=async function(input,init){const path=new URL(typeof input==='string'?input:input.url,'https://renderer.invalid').pathname;const payload=window.xpertai.toolOutput;const data={'/api/manifest':payload.manifest,'/api/snapshot':payload.snapshot,'/api/package':{manifestPath:'live dashboard',snapshotPath:'live query'}};const ok=(!init||!init.method||init.method==='GET')&&Object.prototype.hasOwnProperty.call(data,path);return new Response(JSON.stringify(ok?data[path]:{error:'Unavailable in live read-only view'}),{status:ok?200:404,headers:{'Content-Type':'application/json'}})};<\/script>`
  return window.__ANALYTICS_RENDERER_HTML__.replace(/<head(\s[^>]*)?>/i, (head) => `${head}${setup}`)
}
createRoot(document.getElementById('root')!).render(<RemoteI18nProvider i18n={i18n}><>{window.__DASHBOARD_PAGE__ === 'evidence' ? <EvidenceApp/> : window.__DASHBOARD_PAGE__ ? <LibraryApp page={window.__DASHBOARD_PAGE__}/> : <App/>}</></RemoteI18nProvider>)
