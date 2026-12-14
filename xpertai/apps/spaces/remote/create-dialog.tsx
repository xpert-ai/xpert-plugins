import { MarkdownText } from './markdown'
import { FolderTree } from './folder-tree'
import { t, useLocale } from './i18n'
import React, { useState } from 'react'
import { Button, Input, Label, Tabs, TabsList, TabsTrigger, TabsContent, DialogFooter, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, LockKeyhole, Check, ClipboardList, Users, CalendarDays, Card, CardContent, Popover, PopoverTrigger, PopoverContent, Folder, ChevronDown } from '@xpert-ai/plugin-shadcn-ui'
import { action } from './bridge'
import { itemSchema, type Item } from './model'

// Single-line inputs silently strip newlines and truncate pasted document text.
export function fitsPageName(text: string, input: Pick<HTMLInputElement, 'value' | 'maxLength' | 'selectionStart' | 'selectionEnd'>) {
  const replaced = (input.selectionEnd ?? 0) - (input.selectionStart ?? 0)
  return !/[\r\n]/.test(text.trim()) && input.value.length - replaced + text.length <= input.maxLength
}

const getTemplates = () => [
  { icon: ClipboardList, title: t('templates.project.title'), description: t('templates.project.description'), content: t('templates.project.content') },
  { icon: Users, title: t('templates.meeting.title'), description: t('templates.meeting.description'), content: t('templates.meeting.content') },
  { icon: CalendarDays, title: t('templates.weekly.title'), description: t('templates.weekly.description'), content: t('templates.weekly.content') }
]
export function FolderSelect({ items, value, onChange, disabled, excludedId }: { items: Item[]; disabled?: boolean; value: string; onChange: (value: string) => void; excludedId?: string }) {
  useLocale()
  const [open, setOpen] = useState(false), [known, setKnown] = useState<Item[]>([])
  const selected = [...known, ...items].find(item => item.id === value)
  return <div className="form-field"><Label htmlFor="folder-location">{t('folder.location')}</Label>
    <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><Button id="folder-location" type="button" variant="outline" disabled={disabled} className="w-full justify-between">
      <span className="truncate">{selected?.filePath ?? selected?.title ?? t('folder.root')}</span><ChevronDown />
    </Button></PopoverTrigger><PopoverContent className="max-h-[50vh] overflow-y-auto">
      <Button type="button" variant={!value ? 'secondary' : 'ghost'} className="w-full justify-start" onClick={() => { onChange(''); setOpen(false) }}><Folder />{t('folder.root')}</Button>
      <FolderTree selected={value || null} excludedId={excludedId} onSelect={item => { setKnown(previous => [...previous, item]); onChange(item.id); setOpen(false) }}
        onItems={rows => setKnown(previous => [...new Map([...previous, ...rows].map(item => [item.id, item])).values()])} />
    </PopoverContent></Popover>
  </div>
}
export function CreateDialog({ root, items, initialParent, kind, editors, editing, onClose, onDone, run, busy }: {
  root: Item; items: Item[]; initialParent: string; kind: string;
  editors: Array<{ key: string; title: string }>; editing?: Item;
  onClose: () => void; onDone: (item: Item) => Promise<void>; run: (work: () => Promise<void>) => Promise<void>; busy: boolean
}) {
  useLocale()
  const templates = getTemplates()
  const [selection, setSelection] = useState<number>()
  const template = selection ?? 0
  const [blank, setBlank] = useState(false)
  const [name, setName] = useState<string | undefined>(editing?.title)
  const title = name ?? (selection !== undefined && !blank ? templates[template].title : '')
  const [parent, setParent] = useState(editing?.parentId ?? initialParent)
  const isPage = kind === 'page' && !editing
  const [pasteRejected, setPasteRejected] = useState(false)
  const checkPageName = (event: React.ClipboardEvent<HTMLInputElement>) => {
    if (!fitsPageName(event.clipboardData.getData('text/plain'), event.currentTarget)) {
      event.preventDefault()
      setPasteRejected(true)
    }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}><DialogContent className={isPage ? 'space-dialog template-dialog' : 'space-dialog'}>
    <DialogHeader><DialogTitle>{editing ? t('create.renameMove') : isPage ? t('create.page') : kind === 'folder' ? t('create.folder') : t('create.document')}</DialogTitle>
      <DialogDescription>{isPage ? t('create.pageDescription') : t('library.storageNote')}</DialogDescription></DialogHeader>
    {isPage && <Tabs value={blank ? 'blank' : 'templates'} onValueChange={(value) => setBlank(value === 'blank')}>
      <TabsList aria-label={t('create.startingPoint')}><TabsTrigger value="templates">{t('create.templates')}</TabsTrigger><TabsTrigger value="blank">{t('create.blank')}</TabsTrigger></TabsList>
      <TabsContent value="templates" className="template-picker">
        <div className="template-grid">
          {templates.map(({ icon: Icon, title }, index) => <Button key={index} type="button" variant={template === index ? 'default' : 'outline'}
            aria-pressed={template === index} onClick={() => setSelection(index)}>
            <Icon />{title}{template === index && <Check />}
          </Button>)}
        </div>
        <Card size="sm">
          <CardContent>
            <p className="muted">{templates[template].description}</p>
            <div className="template-preview">
              <MarkdownText>{templates[template].content}</MarkdownText>
            </div>
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="blank"><p className="muted">{t('create.blankDescription')}</p></TabsContent></Tabs>}
    <form className="create-form" onSubmit={(event) => { event.preventDefault(); void run(async () => {
      const editor = editors.find((entry) => entry.key === kind)
      const raw = editing ? await action('item.edit', { itemId: editing.id, expectedVersion: editing.version, title, parentId: parent || null })
        : await action(editor ? 'editor.create' : 'item.create', { spaceId: root.id, parentId: parent || null, title,
          ...(editor ? { editorKey: editor.key } : { kind, ...(isPage ? { content: blank ? '' : templates[template].content } : {}) }) })
      await onDone(itemSchema.parse(raw)); onClose()
    }) }}>
      <div className="form-columns"><Label>{isPage ? t('create.pageName') : t('common.name')}<Input required autoFocus maxLength={200} value={title}
          onPaste={isPage ? checkPageName : undefined}
          onChange={(e) => { setName(e.target.value); setPasteRejected(false) }} placeholder={t('create.namePlaceholder')} /></Label>
        <FolderSelect excludedId={editing?.id} items={items.filter((item) => item.id !== editing?.id)} value={parent} onChange={setParent} /></div>
      {isPage && pasteRejected && <p role="alert" className="text-sm text-destructive">{t('create.pageNamePaste')}</p>}
      <DialogFooter className="space-footer"><span className="inline-note muted"><LockKeyhole />{t('create.permissions')}</span><Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button disabled={busy}>{editing ? t('common.save') : isPage ? t('create.createPage') : t('common.create')}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>
}
