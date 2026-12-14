import { createHash } from 'node:crypto'
import { BadRequestException } from '@nestjs/common'
import { z } from 'zod/v3'
import type { Repository } from 'typeorm'
import type { FileContentEditorRegistration } from '@xpert-ai/contracts'
import type { SpaceItem } from './entities.js'
import { id, scoped, type SpaceActor } from './domain.js'
import type { ContentPathCoverage } from './content-coverage.js'

export const listQuery = z.object({
  trash: z.boolean().default(false), search: z.string().max(200).default(''),
  parentId: id.nullable().optional(), kind: z.enum(['folder', 'page', 'file']).optional(),
  typeId: z.string().min(1).max(200).optional(),
  cursor: z.string().max(1000).optional(), pageSize: z.number().int().min(1).max(100).default(50),
  page: z.number().int().min(1).max(100000).default(1)
}).strict()
export type ListQuery = z.infer<typeof listQuery>
const cursorSchema = z.object({ key: z.string(), at: z.string().datetime(), id }).strict()

// Keep direct reads, title search and pagination on the same active folder and logical
// page tree. Orphaned children, deleted ancestors and cycles are unreachable.
const publishedItems = `item.id IN (WITH RECURSIVE folders AS (
      SELECT id FROM plugin_spaces_item WHERE "tenantId" = :tenantId AND "organizationId" = :organizationId
        AND "spaceId" = :spaceId AND "parentId" IS NULL AND kind = 'folder' AND deleted = false
        AND split_part(COALESCE("filePath", ''), '/', 1) NOT IN ('.xpert', '.space-history', '.space-trash')
      UNION ALL
      SELECT child.id FROM plugin_spaces_item child JOIN folders parent ON child."parentId" = parent.id
      WHERE child."tenantId" = :tenantId AND child."organizationId" = :organizationId AND child."spaceId" = :spaceId
        AND child.kind = 'folder' AND child.deleted = false
    ), pages AS (
      SELECT id, "parentPageId" FROM plugin_spaces_item WHERE "tenantId" = :tenantId AND "organizationId" = :organizationId
        AND "spaceId" = :spaceId AND deleted = false AND kind = 'page' AND "syncStatus" = 'ready'
        AND "editorKey" = 'markdown.tiptap' AND "filePath" IS NOT NULL
        AND split_part("filePath", '/', 1) NOT IN ('.xpert', '.space-history', '.space-trash')
        AND ("parentId" IS NULL OR "parentId" IN (SELECT id FROM folders))
    ), published AS (
      SELECT id FROM pages WHERE "parentPageId" IS NULL
      UNION ALL
      SELECT child.id FROM pages child JOIN published parent ON child."parentPageId" = parent.id
    ) SELECT id FROM folders UNION ALL SELECT id FROM published)`

/** SQL reaches only roots and their same-space descendants. Orphans/cycles cannot
 * enter the result, and a deleted ancestor hides active descendants. No per-row ACL cache. */
export async function listItems(repo: Repository<SpaceItem>, actor: SpaceActor, spaceId: string,
  input: ListQuery, coverage: ContentPathCoverage[], formats: FileContentEditorRegistration[] = [],
  projection?: { published: true; itemId?: string }) {
  const codecs = formats.map(format => ({ key: format.key, suffix: `.${format.extension.replace(/^\./, '').toLowerCase()}`,
    typeId: format.resourceType?.typeId ?? null })).sort((a, b) => a.key.localeCompare(b.key))
  const key = createHash('sha256').update(JSON.stringify([actor, spaceId, input.trash, input.search, input.parentId, input.kind,
    input.typeId, ...(projection ? [projection] : []), ...(input.typeId ? [codecs] : [])])).digest('hex')
  let after: z.infer<typeof cursorSchema> | undefined
  if (input.cursor) {
    try { after = cursorSchema.parse(JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8'))) }
    catch { throw new BadRequestException('spaces.invalid_cursor') }
    if (after.key !== key) throw new BadRequestException('spaces.invalid_cursor')
  }
  const query = repo.createQueryBuilder('item').where({ ...scoped(actor), spaceId, deleted: input.trash })
    .select(projection ? ['item.id', 'item.parentId', 'item.title', 'item.kind', 'item.version', 'item.updatedAt'] :
      ['item.id', 'item.spaceId', 'item.parentId', 'item.parentPageId', 'item.title', 'item.kind', 'item.version',
      'item.deleted', 'item.filePath', 'item.updatedAt', 'item.editorKey', 'item.file', 'item.importOrigin', 'item.syncStatus'])
    .andWhere(projection ? publishedItems : `item.id IN (WITH RECURSIVE visible AS (
      SELECT id FROM plugin_spaces_item WHERE "tenantId" = :tenantId AND "organizationId" = :organizationId
        AND "spaceId" = :spaceId AND "parentId" IS NULL ${input.trash ? '' : 'AND deleted = false'}
      UNION ALL
      SELECT child.id FROM plugin_spaces_item child JOIN visible parent ON child."parentId" = parent.id
      WHERE child."tenantId" = :tenantId AND child."organizationId" = :organizationId AND child."spaceId" = :spaceId
        ${input.trash ? '' : 'AND child.deleted = false'}
    ) SELECT id FROM visible)`, { ...scoped(actor), spaceId })
    // JSON dates have millisecond precision; use the same precision in SQL ordering
    // and seeking so a microsecond database default cannot strand equal-time rows.
    .orderBy("date_trunc('milliseconds', item.updatedAt)", 'DESC').addOrderBy('item.id', 'ASC').take(input.pageSize + 1)
    .skip(input.cursor ? 0 : (input.page - 1) * input.pageSize)
  if (projection?.itemId) query.andWhere('item.id = :itemId', { itemId: projection.itemId })
  if (input.parentId !== undefined) {
    query.andWhere(input.parentId === null ? 'item.parentId IS NULL' : 'item.parentId = :parentId', { parentId: input.parentId })
  }
  if (input.kind) query.andWhere(input.kind === 'file' ? 'item.kind IN (:...kinds)' : 'item.kind = :kind', { kind: input.kind, kinds: ['file', 'artifact'] })
  // Match fileFormat's registry-based rules BEFORE paging. A stored binding wins;
  // an unbound file needs exactly one matching codec, including codecs of other types.
  // Keep these rows in the native item lane so folder placement and ACLs stay intact.
  if (input.typeId) query.andWhere(`item.kind IN ('file', 'artifact') AND item.filePath IS NOT NULL AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(CAST(:fileCodecs AS jsonb)) AS codec
    WHERE codec->>'typeId' = :fileTypeId AND (
      item.editorKey = codec->>'key' OR (NULLIF(item.editorKey, '') IS NULL
        AND RIGHT(LOWER(item.filePath), LENGTH(codec->>'suffix')) = codec->>'suffix'
        AND (SELECT COUNT(*) FROM jsonb_array_elements(CAST(:fileCodecs AS jsonb)) AS candidate
          WHERE RIGHT(LOWER(item.filePath), LENGTH(candidate->>'suffix')) = candidate->>'suffix') = 1)
    )
  )`, { fileCodecs: JSON.stringify(codecs), fileTypeId: input.typeId })
  if (input.search && projection) query.andWhere('POSITION(LOWER(:search) IN LOWER(item.title)) > 0', { search: input.search })
  else if (input.search) query.andWhere('POSITION(LOWER(:search) IN LOWER(item.title || \' \' || COALESCE(item.filePath, \'\'))) > 0', { search: input.search })
  // Date parameters use the driver's timestamp conversion, matching UpdateDateColumn.
  // Passing an ISO string directly loses timezone conversion for timestamp-without-zone columns.
  if (after) query.andWhere("(date_trunc('milliseconds', item.updatedAt) < :at OR (date_trunc('milliseconds', item.updatedAt) = :at AND item.id > :id))", { id: after.id, at: new Date(after.at) })
  if (!input.trash && !projection) query.andWhere(`(item.filePath IS NULL OR (
    split_part(item.filePath, '/', 1) NOT IN ('.xpert', '.space-history', '.space-trash') AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(CAST(:coverage AS jsonb)) AS covered
      WHERE item.filePath = covered->>'path' OR ((covered->>'recursive')::boolean
        AND LEFT(item.filePath, LENGTH(covered->>'path') + 1) = (covered->>'path') || '/')
    )))`, { coverage: JSON.stringify(coverage) })
  const rows = await query.getMany(), items = rows.slice(0, input.pageSize), last = items.at(-1)
  return { items, hasMore: rows.length > input.pageSize,
    ...(rows.length > input.pageSize && last ? { nextCursor: Buffer.from(JSON.stringify({ key, at: last.updatedAt.toISOString(), id: last.id })).toString('base64url') } : {}) }
}
