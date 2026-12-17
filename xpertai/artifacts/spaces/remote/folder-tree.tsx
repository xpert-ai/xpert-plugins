import React, { useEffect, useRef, useState } from 'react'
import { z } from 'zod/v3'
import { Button, ChevronRight, ChevronDown, Folder } from '@xpert-ai/plugin-shadcn-ui'
import { action } from './bridge'
import { itemSchema, errorText, type Item } from './model'
import { t } from './i18n'
const pageSchema = z.object({ items: z.array(itemSchema), hasMore: z.boolean(), nextCursor: z.string().optional() })

export function FolderTree({ parentId = null, selected, onSelect, onItems, disabled, depth = 0, excludedId, revision = 0, onEmpty }: {
  parentId?: string | null; selected: string | null; onSelect: (item: Item) => void;
  onItems: (items: Item[]) => void; disabled?: boolean; depth?: number; excludedId?: string; revision?: number; onEmpty?: () => void
}) {
  const [items, setItems] = useState<Item[]>([]), [cursor, setCursor] = useState<string>(), [more, setMore] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set()), [loading, setLoading] = useState(true), [error, setError] = useState<unknown>()
  const [leaves, setLeaves] = useState<Set<string>>(new Set())
  const generation = useRef(0)
  useEffect(() => {
    const current = ++generation.current
    setLoading(true); setError(undefined); setLeaves(new Set())
    const live = () => current === generation.current
    void action('folder.list', { parentId }).then(raw => {
      if (!live()) return
      const page = pageSchema.parse(raw)
      if (!page.hasMore && !page.items.some(item => item.id !== excludedId)) onEmpty?.()
      setItems(page.items); setCursor(page.nextCursor); setMore(page.hasMore); onItems(page.items)
    }).catch(error => { if (live()) setError(error) }).finally(() => { if (live()) setLoading(false) })
    return () => { generation.current++ }
  }, [parentId, revision, excludedId])
  return <div className="folder-tree">
    {items.filter(item => item.id !== excludedId).map(item => {
      const open = expanded.has(item.id) && !leaves.has(item.id)
      return <React.Fragment key={item.id}>
        <div className="folder-row" style={{ paddingInlineStart: `min(${depth * 1.125}rem, 40%)` }}>
          {leaves.has(item.id) ? <span aria-hidden="true" /> :
            <Button type="button" variant="ghost" size="icon-xs" aria-expanded={open} disabled={disabled}
              aria-label={t(open ? 'folder.collapse' : 'folder.expand', { title: item.title })}
              onClick={() => setExpanded(previous => {
                const next = new Set(previous)
                if (open) next.delete(item.id)
                else next.add(item.id)
                return next
              })}>
              {open ? <ChevronDown /> : <ChevronRight />}
            </Button>}
          <Button type="button" variant={selected === item.id ? 'secondary' : 'ghost'} aria-current={selected === item.id ? 'page' : undefined}
            className="min-w-0 justify-start" title={item.filePath ?? item.title} disabled={disabled} onClick={() => onSelect(item)}>
            <Folder /><span className="truncate">{item.title}</span>
          </Button>
        </div>
        {open && <FolderTree parentId={item.id} selected={selected} onSelect={onSelect} onItems={onItems} disabled={disabled}
          depth={depth + 1} excludedId={excludedId} revision={revision} onEmpty={() => setLeaves(previous => new Set(previous).add(item.id))} />}
      </React.Fragment>
    })}
    {loading && <p className="px-2 text-xs text-muted-foreground" role="status">{t('library.loading')}</p>}
    {error ? <p className="px-2 text-xs" role="alert">{String(errorText(error))}</p> : null}
    {more && <Button type="button" variant="ghost" disabled={loading || disabled} onClick={() => {
      const current = generation.current
      setLoading(true); setError(undefined)
      void action('folder.list', { parentId, cursor }).then(raw => { if (current !== generation.current) return; const page = pageSchema.parse(raw); setItems(previous => [...previous, ...page.items]); setCursor(page.nextCursor); setMore(page.hasMore); onItems(page.items) })
        .catch(error => { if (current === generation.current) setError(error) }).finally(() => { if (current === generation.current) setLoading(false) })
    }}>{t('catalog.more')}</Button>}
  </div>
}
