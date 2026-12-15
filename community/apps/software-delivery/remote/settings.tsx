import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { z } from 'zod'
import {
  Button,
  Input,
  Checkbox,
  Label,
  Badge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@xpert-ai/plugin-shadcn-ui'
import { createRemoteI18n, RemoteI18nProvider, useRemoteLocale } from '@xpert-ai/plugin-shadcn-ui/i18n'
import { installShadcnThemeVars } from '@xpert-ai/plugin-shadcn-ui/theme'
import { connect, request } from '@xpert-ai/plugin-sdk/remote-component'
import { GitBranch, RefreshCw, Plus } from '@xpert-ai/plugin-shadcn-ui'
import en from './locales/en.json'
import zh from './locales/zh-Hans.json'
import './styles.css'
const i18n = createRemoteI18n({ en, 'zh-Hans': zh }, 'en'),
  t = i18n.t
const grantSchema = z.object({
  id: z.string().uuid().optional(),
  revision: z.number(),
  connection: z.string(),
  repository: z.string(),
  base: z.string(),
  environment: z.string(),
  enabled: z.boolean(),
  projectIds: z.array(z.string()).nullable()
})
const dataSchema = z.object({
  item: z.object({
    kind: z.literal('grants'),
    grants: z.array(grantSchema),
    connections: z.array(z.object({ key: z.string(), environments: z.array(z.string()) })),
    projects: z.array(z.object({ id: z.string(), name: z.string() }))
  })
})
type Grant = z.infer<typeof grantSchema>
type Data = z.infer<typeof dataSchema>['item']
function Choice({
  label,
  value,
  items,
  onChange,
  disabled
}: {
  label: keyof typeof en
  value: string
  items: { value: string; label: string }[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <div className="field">
      <Label>{t(label)}</Label>
      <Select
        value={value || '__unset__'}
        onValueChange={(v) => onChange(v === '__unset__' ? '' : v)}
        disabled={disabled}
      >
        <SelectTrigger aria-label={t(label)}>
          <SelectValue placeholder={t('select')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__unset__">{t('select')}</SelectItem>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
function Grants({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const [form, setForm] = useState<Grant | null>(null),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false)
  const connection = data.connections.find((c) => c.key === form?.connection)
  function set<K extends keyof Grant>(key: K, value: Grant[K]) {
    setForm((previous) => (previous ? { ...previous, [key]: value } : null))
  }
  function create() {
    setFailed(false)
    setForm({
      revision: 0,
      connection: data.connections[0]?.key ?? '',
      repository: '',
      base: 'main',
      environment: data.connections[0]?.environments[0] ?? '',
      enabled: true,
      projectIds: []
    })
  }
  async function save() {
    if (!form || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const response = z
        .object({ success: z.boolean() })
        .parse(await request('executeAction', { actionKey: 'save', input: form }))
      if (!response.success) throw Error('save_failed')
      await reload()
      setForm(null)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const projectNames = (ids: string[] | null) =>
    ids === null ? t('all') : ids.map((id) => data.projects.find((p) => p.id === id)?.name ?? id).join(', ')
  return (
    <>
      <div className="section-toolbar">
        <h2>{t('grantList')}</h2>
        <Button onClick={create} disabled={!data.connections.length}>
          <Plus aria-hidden="true" />
          {t('new')}
        </Button>
      </div>
      {!data.connections.length && <p>{t('noConnections')}</p>}
      {data.grants.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              {(['repository', 'branch', 'environment', 'scope', 'status', 'edit'] as const).map((key) => (
                <TableHead key={key}>{t(key)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.grants.map((g) => (
              <TableRow key={g.id}>
                <TableCell>{g.repository}</TableCell>
                <TableCell>{g.base}</TableCell>
                <TableCell>{g.environment}</TableCell>
                <TableCell>{projectNames(g.projectIds)}</TableCell>
                <TableCell>
                  <Badge variant={g.enabled ? 'secondary' : 'outline'}>{t(g.enabled ? 'enabled' : 'disabled')}</Badge>
                </TableCell>
                <TableCell>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setFailed(false)
                      setForm({ ...g })
                    }}
                  >
                    {t('edit')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p>{t('noGrants')}</p>
      )}
      <Dialog
        open={!!form}
        onOpenChange={(open) => {
          if (!open && !busy) setForm(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(form?.id ? 'editGrant' : 'new')}</DialogTitle>
            <DialogDescription>{t('grantHelp')}</DialogDescription>
          </DialogHeader>
          {form && (
            <form
              className="grant-form"
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              <div className="fields">
                <Choice
                  label="connection"
                  value={form.connection}
                  items={data.connections.map((c) => ({
                    value: c.key,
                    label: c.key
                  }))}
                  disabled={!!form.id || busy}
                  onChange={(value) =>
                    setForm((previous) => (previous ? { ...previous, connection: value, environment: '' } : null))
                  }
                />
                <div className="field">
                  <Label htmlFor="grant-repository">{t('repository')}</Label>
                  <Input
                    id="grant-repository"
                    required
                    value={form.repository}
                    disabled={!!form.id || busy}
                    onChange={(e) => set('repository', e.target.value)}
                  />
                </div>
                <div className="field">
                  <Label htmlFor="grant-branch">{t('branch')}</Label>
                  <Input
                    id="grant-branch"
                    required
                    value={form.base}
                    disabled={!!form.id || busy}
                    onChange={(e) => set('base', e.target.value)}
                  />
                </div>
                <Choice
                  label="environment"
                  value={form.environment}
                  items={(connection?.environments ?? []).map((value) => ({
                    value,
                    label: value
                  }))}
                  disabled={!!form.id || busy}
                  onChange={(value) => set('environment', value)}
                />
                <Choice
                  label="scope"
                  value={form.projectIds === null ? 'all' : 'selected'}
                  items={(['selected', 'all'] as const).map((value) => ({
                    value,
                    label: t(value)
                  }))}
                  disabled={busy}
                  onChange={(value) => set('projectIds', value === 'all' ? null : [])}
                />
              </div>
              {form.projectIds !== null && (
                <div className="project-choices">
                  {data.projects.map((project) => (
                    <Label key={project.id} className="project-choice">
                      <Checkbox
                        checked={form.projectIds?.includes(project.id)}
                        disabled={busy}
                        onCheckedChange={(checked) =>
                          set(
                            'projectIds',
                            checked === true
                              ? [...(form.projectIds ?? []), project.id]
                              : (form.projectIds ?? []).filter((id) => id !== project.id)
                          )
                        }
                      />
                      {project.name}
                    </Label>
                  ))}
                </div>
              )}
              <Label className="project-choice">
                <Checkbox
                  checked={form.enabled}
                  disabled={busy}
                  onCheckedChange={(checked) => set('enabled', checked === true)}
                />
                {t('enabled')}
              </Label>
              {failed && <p role="alert">{t('failed')}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setForm(null)}>
                  {t('cancel')}
                </Button>
                <Button
                  type="submit"
                  disabled={
                    busy ||
                    !form.connection ||
                    !form.repository ||
                    !form.base ||
                    !form.environment ||
                    form.projectIds?.length === 0
                  }
                >
                  {t('saveGrant')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
function App() {
  useRemoteLocale(i18n)
  const [data, setData] = useState<Data>(),
    [error, setError] = useState(false),
    [loading, setLoading] = useState(false)
  const sequence = useRef(0),
    initialized = useRef(false)
  async function load() {
    const version = ++sequence.current
    setLoading(true)
    setError(false)
    try {
      const next = dataSchema.parse(await request('requestData', { query: {} }))
      if (version === sequence.current) setData(next.item)
    } catch {
      if (version === sequence.current) setError(true)
    } finally {
      if (version === sequence.current) setLoading(false)
    }
  }
  useEffect(
    () =>
      connect(
        (init, changed) => {
          i18n.setLocale(init.locale)
          const theme = init.theme
          document.documentElement.classList.toggle('dark', theme?.mode === 'dark')
          for (const [key, value] of Object.entries(theme?.tokens ?? {}))
            document.documentElement.style.setProperty(
              key.startsWith('--xui-') ? key : '--xui-' + key.replace(/[A-Z]/g, (l) => '-' + l.toLowerCase()),
              String(value)
            )
          installShadcnThemeVars({ density: theme?.density ?? 'default' })
          if (changed || !initialized.current) {
            initialized.current = true
            void load()
          }
        },
        () => {
          setData(undefined)
          void load()
        }
      ),
    []
  )
  return (
    <main className="delivery-page">
      <header className="delivery-header">
        <div className="header-top">
          <div className="header-heading">
            <div className="header-icon">
              <GitBranch aria-hidden="true" />
            </div>
            <div>
              <p>{t('configuration')}</p>
              <h1>{t('grants')}</h1>
            </div>
          </div>
          <Button variant="ghost" className="text-foreground" disabled={loading} onClick={() => void load()}>
            <RefreshCw aria-hidden="true" />
            {t('refresh')}
          </Button>
        </div>
        {data && (
          <dl className="header-meta">
            <div>
              <dt>{t('connectionCount')}</dt>
              <dd>{data.connections.length}</dd>
            </div>
            <div>
              <dt>{t('grantCount')}</dt>
              <dd>{data.grants.length}</dd>
            </div>
            <div>
              <dt>{t('projectCount')}</dt>
              <dd>{data.projects.length}</dd>
            </div>
          </dl>
        )}
      </header>
      <section className="delivery-content">
        {error && <p role="alert">{t('failed')}</p>}
        {data ? <Grants data={data} reload={load} /> : <p role="status">{t('loading')}</p>}
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(
  <RemoteI18nProvider i18n={i18n}>
    <App />
  </RemoteI18nProvider>
)
