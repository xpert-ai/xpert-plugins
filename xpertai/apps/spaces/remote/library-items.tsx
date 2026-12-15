import React from 'react'
import {
  Badge, Button, Card, CardContent, Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@xpert-ai/plugin-shadcn-ui'
import { useCatalogLabel, type Implementation } from './catalog'
import { t } from './i18n'
import { ItemIcon } from './item-icon'
import { artifactTypeName, dateText, kindName, type Item } from './model'

type Props = {
  layout: 'list' | 'grid'
  visible: Item[]
  items: Item[]
  implementations: Implementation[]
  choose: (item: Item) => void
  actions: (item: Item) => React.ReactNode
}

export function itemSource(item: Item) {
  if (item.presentation?.kind === 'artifact') return t('artifact.referenceType')
  if (item.kind === 'resource') return t('catalog.resource')
  if (item.importOrigin) return t('source.copyType')
  if (item.kind === 'page') return t('library.spacePage')
  if (item.kind === 'artifact') return t('materials.assistantArtifacts')
  return t('library.projectFile')
}

function location(item: Item, byId: Map<string, Item>) {
  const parent = item.parentPageId && byId.get(item.parentPageId)
  if (parent && !parent.deleted) return t('library.subpage', { title: parent.title })
  const folder = item.parentId && byId.get(item.parentId)
  if (folder && folder.kind === 'folder') return folder.filePath || folder.title
  return item.filePath?.split('/').slice(0, -1).join(' / ') || t('folder.root')
}

function ItemState({ item }: { item: Item }) {
  const sync = item.sourceSync
  const access = item.presentation?.kind === 'artifact' ? t('artifact.referenceAccess')
    : item.canWrite === false ? t('catalog.readOnly') : t('catalog.projectAccess')
  return <div className="item-state" title={sync?.revision ? t('catalog.sourceRevision', { revision: sync.revision }) : access}>
    <Badge variant="outline"><span className="truncate">{access}</span></Badge>
    {sync && <Badge variant={sync.status === 'failed' ? 'destructive' : 'secondary'}>
      {t(({ synced: 'catalog.synced', pending: 'catalog.pending', failed: 'catalog.failed' } as const)[sync.status])}
    </Badge>}
  </div>
}

// Only display the outline supplied for the listed revision. Opening a grid never reads document bodies.
function Outline({ item }: { item: Item }) {
  if (!item.preview || item.preview.revision !== item.resourceRevision) return null
  const lines = item.preview.lines.filter(line => line.trim()).slice(0, 3)
  if (!lines.length) return null
  return <ol className="item-outline" aria-label={t('catalog.outlinePreview')}>
    {lines.map((line, index) => <li key={index} className="truncate" title={line}>{line}</li>)}
  </ol>
}

export function LibraryItems({ layout, visible, items, implementations, choose, actions }: Props) {
  const label = useCatalogLabel()
  const byId = new Map(items.map(item => [item.id, item]))
  const typeName = (item: Item) => {
    if (item.presentation?.kind === 'artifact') return artifactTypeName(item.presentation.type)
    if (!item.resourceTypeId) return kindName(item.kind)
    const type = implementations.find(type => type.typeId === item.resourceTypeId)
    return type ? label(type.title) : item.resourceTypeId
  }
  const title = (item: Item) => <Button type="button" variant="ghost" className="file-title" title={item.title} onClick={() => choose(item)}>
    <span className="file-symbol"><ItemIcon item={item} /></span><strong className="truncate font-medium">{item.title}</strong>
  </Button>
  if (layout === 'grid') return <div className="item-grid">
    {visible.map(item => <Card size="sm" className="min-w-0" key={item.id}>
      <CardContent className="item-card">
        <div className="item-card-name">{title(item)}{actions(item)}</div>
        <Outline item={item} />
        <div className="item-card-info">
          {item.presentation?.kind === 'artifact' && <Badge variant="secondary">{typeName(item)}</Badge>}
          <ItemState item={item} />
          <time dateTime={item.updatedAt}>{dateText(item.updatedAt, 'short')}</time>
        </div>
      </CardContent>
    </Card>)}
  </div>

  return <Table className="library-table">
    <TableHeader><TableRow>
      <TableHead>{t('common.name')}</TableHead>
      <TableHead className="item-type">{t('library.type')}</TableHead>
      <TableHead className="item-source">{t('library.source')}</TableHead>
      <TableHead className="item-date">{t('library.updated')}</TableHead>
      <TableHead className="item-access">{t('library.state')}</TableHead>
      <TableHead className="item-menu"><span className="sr-only">{t('library.actions')}</span></TableHead>
    </TableRow></TableHeader>
    <TableBody>{visible.map(item => {
      const path = location(item, byId)
      const type = typeName(item)
      const source = itemSource(item)
      const date = dateText(item.updatedAt, 'short')
      return <TableRow key={item.id}>
        <TableCell>
          {title(item)}
          <div className="item-details">
            <span className="truncate" title={path}>{path}</span>
            {date && <time dateTime={item.updatedAt}>{date}</time>}
          </div>
        </TableCell>
        <TableCell className="item-type"><span className="block truncate" title={type}>{type}</span></TableCell>
        <TableCell className="item-source"><span className="block truncate" title={source}>{source}</span></TableCell>
        <TableCell className="item-date"><time dateTime={item.updatedAt}>{date}</time></TableCell>
        <TableCell className="item-access"><ItemState item={item} /></TableCell>
        <TableCell className="item-menu">{actions(item)}</TableCell>
      </TableRow>
    })}</TableBody>
  </Table>
}
