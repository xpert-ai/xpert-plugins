import React, { useState } from 'react'
import {
  BarChart3, Banknote, Bookmark, Bot, Building2, CalendarDays, Check, ChevronDown, ClipboardList, Code2, Coffee,
  Database, Files, Film, Folder, Globe, Image, Layers3, MapPin, MessagesSquare, Music2, Network, Palette, Pencil,
  Rocket, Search, Shapes, ShieldCheck, Sparkles, Star, Sun, Target, Users, Workflow, Wrench,
  Button, Input, InputGroup, InputGroupAddon, InputGroupInput, Label, Popover, PopoverContent, PopoverTrigger
} from '@xpert-ai/plugin-shadcn-ui'
import { spaceColors, spaceIcons, type SpaceAppearance } from '../src/appearance'
import { action } from './bridge'
import { t, useLocale, useMessage } from './i18n'
import { errorText, type SpaceRoot } from './model'

const icons = {
  layers: Layers3, folder: Folder, files: Files, bookmark: Bookmark, pencil: Pencil, palette: Palette, code: Code2, bot: Bot,
  music: Music2, film: Film, image: Image, shapes: Shapes, coffee: Coffee, sun: Sun, star: Star, sparkles: Sparkles,
  building: Building2, chart: BarChart3, finance: Banknote, calendar: CalendarDays, tasks: ClipboardList, target: Target,
  globe: Globe, rocket: Rocket, tools: Wrench, database: Database, network: Network, workflow: Workflow,
  team: Users, messages: MessagesSquare, pin: MapPin, shield: ShieldCheck
} satisfies Record<SpaceAppearance['icon'], typeof Layers3>

// User-selected icon inks have a light and dark value. Controls retain the host theme.
const colors = {
  neutral: 'var(--foreground)', red: 'light-dark(#dc363e, #ff8282)', orange: 'light-dark(#d65812, #ff994f)',
  amber: 'light-dark(#c18200, #ffcd42)', green: 'light-dark(#059350, #42da8d)', blue: 'light-dark(#1377e6, #64adff)',
  violet: 'light-dark(#8051de, #b298ff)', pink: 'light-dark(#d33888, #ff87bf)'
} satisfies Record<SpaceAppearance['color'], string>

const defaults: SpaceAppearance = { icon: 'layers', color: 'neutral' }

function SpaceMark({ appearance = defaults }: { appearance?: SpaceAppearance }) {
  const Icon = icons[appearance.icon]
  return <span className="space-mark" style={{ color: colors[appearance.color] }} aria-hidden="true"><Icon className="size-5" /></span>
}

export function SpaceIdentity({ root, editable, onChanged }: {
  root: SpaceRoot | null; editable: boolean; onChanged: () => Promise<void>
}) {
  useLocale()
  const [editing, setEditing] = useState(false)
  const name = root?.title || t('space.title')
  const identity = <><SpaceMark appearance={root?.appearance ?? undefined} /><span className="truncate">{name}</span></>
  if (!root || !editable) return <h2 className="space-label" title={name}>{identity}</h2>
  return <Popover open={editing} onOpenChange={setEditing}>
    <PopoverTrigger asChild>
      <Button variant="ghost" className="space-label" title={name} aria-label={t('space.customize', { title: name })}>
        {identity}<ChevronDown className="ml-auto" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" collisionPadding={8} className="space-settings" aria-label={t('space.settings')}>
      <AppearanceForm root={root} onChanged={onChanged} close={() => setEditing(false)} />
    </PopoverContent>
  </Popover>
}

function AppearanceForm({ root, onChanged, close }: {
  root: SpaceRoot; onChanged: () => Promise<void>; close: () => void
}) {
  const [version] = useState(root.version)
  const [name, setName] = useState(root.title)
  const [appearance, setAppearance] = useState(root.appearance ?? defaults)
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useMessage('')
  const filter = query.trim().toLowerCase()
  const matches = spaceIcons.filter(icon => icon.includes(filter) || t(`space.icon.${icon}`).toLowerCase().includes(filter))
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving || !name.trim()) return
    setError('')
    setSaving(true)
    try {
      await action('space.update', { spaceId: root.id, expectedVersion: version, title: name.trim(), appearance })
      await onChanged()
      close()
    } catch (error) {
      setError(errorText(error))
      setSaving(false)
    }
  }
  return <form className="space-settings-form" onSubmit={save}>
    <Label htmlFor="space-title">{t('space.settings')}</Label>
    <div className="flex items-center gap-2">
      <SpaceMark appearance={appearance} />
      <Input id="space-title" required maxLength={200} autoComplete="off" aria-label={t('space.name')}
        placeholder={t('space.name')} value={name} onChange={event => setName(event.target.value)} />
    </div>
    <InputGroup>
      <InputGroupAddon><Search /></InputGroupAddon>
      <InputGroupInput aria-label={t('space.searchIcons')} placeholder={t('space.searchIcons')} value={query}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
    </InputGroup>
    <div className="space-options" role="group" aria-label={t('space.colors')}>
      {spaceColors.map(color => {
        const label = t(`space.color.${color}`)
        const active = appearance.color === color
        return <Button key={color} type="button" size="icon" variant={active ? 'secondary' : 'ghost'}
          title={label} aria-label={label} aria-pressed={active} onClick={() => setAppearance({ ...appearance, color })}>
          <span className="space-swatch" style={{ backgroundColor: colors[color] }}>
            {active && <Check className="size-4" aria-hidden="true" />}
          </span>
        </Button>
      })}
    </div>
    <div className="space-options" role="group" aria-label={t('space.icons')}>
      {matches.map(icon => {
        const Icon = icons[icon]
        const label = t(`space.icon.${icon}`)
        const active = appearance.icon === icon
        return <Button type="button" key={icon} size="icon" variant={active ? 'secondary' : 'ghost'}
          title={label} aria-label={label} aria-pressed={active} onClick={() => setAppearance({ ...appearance, icon })}>
          <Icon aria-hidden="true" className="size-5" style={active ? { color: colors[appearance.color] } : undefined} />
        </Button>
      })}
      {!matches.length && <p className="muted col-span-full">{t('space.noIcons')}</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" onClick={close} disabled={saving}>{t('common.cancel')}</Button>
      <Button type="submit" disabled={saving || !name.trim()}>{t('common.save')}</Button>
    </div>
  </form>
}
