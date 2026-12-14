import { BadRequestException } from '@nestjs/common'
import type { XpertResolvedViewHostContext, XpertViewQuery } from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import type { SpaceAccess } from './access.js'
import type { SpaceContent } from './content.js'
import { actorSchema, denied, id, scoped } from './domain.js'
import { spaceAppearance } from './appearance.js'
import { listItems, listQuery } from './list-page.js'

const filters = listQuery.pick({ parentId: true, cursor: true, search: true }).extend({ kind: z.literal('page').optional() })
const folders = filters.pick({ cursor: true }).extend({ parentId: id.nullable() })

/** Scoped by the host. Never initialize a workspace, refresh a catalog or open an editor on this path. */
export function libraryReader(context: XpertResolvedViewHostContext, access: SpaceAccess, content: SpaceContent) {
  if (context.hostType !== 'project' || context.hostState?.restricted !== true ||
      context.runtimeScope?.projectId && context.runtimeScope.projectId !== context.hostId) throw denied()
  const actor = actorSchema.extend({ projectId: id }).parse({ ...context, projectId: context.hostId, assistantId: undefined })
  const space = () => access.spaces.findOneBy({ ...scoped(actor), projectId: actor.projectId, deleted: false })
  async function list(input: z.input<typeof listQuery>, itemId?: string) {
    const root = await space()
    const page = root ? await listItems(access.items, actor, root.id, listQuery.parse(input), [], [],
      { published: true, itemId }) : { items: [], hasMore: false }
    const title = root?.title ?? ''
    return {
      root: { id: root?.id ?? actor.projectId, title, appearance: spaceAppearance.safeParse(root?.appearance).data, version: 1 }, project: { id: actor.projectId, title },
      role: 'viewer', canWrite: false, canManage: false, assistantAvailable: false,
      ...page, items: page.items.map(({ id, title, kind, parentId, updatedAt, version }) =>
        ({ id, title, kind, parentId, updatedAt, version, canWrite: false }))
    }
  }
  return {
    async data(query: XpertViewQuery) {
      const parsed = filters.safeParse(query.parameters ?? {})
      if (!parsed.success || query.selectionId || query.page || query.pageSize) throw new BadRequestException('spaces.invalid_input')
      return { items: [], meta: await list(parsed.data) }
    },
    async action(key: string, input: unknown) {
      if (key === 'folder.list') return list({ ...folders.parse(input), kind: 'folder' })
      if (key !== 'page.read') throw denied()
      const { itemId } = z.object({ itemId: id }).strict().parse(input)
      const page = await list({ kind: 'page' }, itemId)
      if (page.items[0]?.id !== itemId) throw denied()
      const state = await content.api().get(content.scope(actor, itemId))
      if (state.canWrite || state.document.id !== itemId || state.document.projectId !== actor.projectId) throw denied()
      return { markdown: state.markdown }
    }
  }
}
