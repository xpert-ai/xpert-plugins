import 'reflect-metadata'
import { PNG } from 'pngjs'
import { randomUUID } from 'node:crypto'
import type { RuntimeCapabilityResolver } from '@xpert-ai/plugin-sdk'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { requireShareManager } from './canvas-project-access.js'
import { flattenPng } from './canvas-board-image.js'
import { libraryManifest, libraryScope } from './canvas-project-view.js'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, name: string) => namespace + '_' + name,
  ProjectAccessRuntimeCapability: 'project', XPERT_RUNTIME_CAPABILITIES_TOKEN: 'runtime'
}))
jest.mock('./canvas-snapshot.validation.js', () => ({}))

const actor = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
const scope = { ...actor, projectId: randomUUID() }
const doc = { ...scope, title: 'Board', createdById: actor.userId }
const access = { role: 'owner', canManage: true, archived: false, projectId: scope.projectId }
const assertManage = jest.fn(async () => access)
const runtime = { get: () => ({ assertManage }) } as RuntimeCapabilityResolver

it('only advertises an on-demand project editor and puts publication actions behind manage access', () => {
  const manifest = libraryManifest()
  expect(manifest.workbench).toMatchObject({ openMode: 'on-demand', menu: { enabled: false } })
  expect(manifest.actions?.map(action => [action.key, action.requiredHostAccess])).toEqual([
    ['open_document', 'read'], ['board.publish', 'manage'], ['board.revoke', 'manage'], ['board.publication', 'manage']
  ])
  expect(manifest).not.toHaveProperty('access.publicVisitor', 'allow')
  const project = { ...actor, hostType: 'project', hostId: scope.projectId } as XpertResolvedViewHostContext
  expect(libraryScope(project)).toEqual({ actor, projectId: scope.projectId })
  expect(() => libraryScope({ ...project, hostState: { restricted: true } })).toThrow()
  expect(() => libraryScope({ ...project, hostType: 'agent' })).toThrow()
})

it.each(['owner', 'manager'])('accepts active %s without requiring the original creator', async role => {
  assertManage.mockResolvedValueOnce({ ...access, role })
  await requireShareManager(runtime, scope, { ...doc, createdById: randomUUID() })
  expect(assertManage).toHaveBeenCalledWith({ actor, projectId: scope.projectId })
})

it.each([{ role: 'editor' }, { role: 'member' }, { role: 'assistant' }, { canManage: false },
  { archived: true }, { projectId: randomUUID() }])('rejects an ineligible project membership %j', async overrides => {
  assertManage.mockResolvedValueOnce({ ...access, ...overrides })
  await expect(requireShareManager(runtime, scope, doc)).rejects.toThrow('canvas.share_denied')
})

it('denies an unscoped caller, a different project and a missing runtime', async () => {
  await expect(requireShareManager(runtime, actor, doc)).rejects.toThrow()
  await expect(requireShareManager(runtime, { ...scope, projectId: randomUUID() }, doc)).rejects.toThrow()
  await expect(requireShareManager(undefined, scope, doc)).rejects.toThrow()
})

it('re-encodes only PNG pixels and bounds dimensions before decoding', () => {
  const source = new PNG({ width: 2, height: 1 })
  source.data.fill(123)
  const bytes = PNG.sync.write(source)
  const sanitized = flattenPng(bytes)
  expect(PNG.sync.read(sanitized).data.equals(source.data)).toBe(true)
  expect(() => flattenPng(Buffer.concat([bytes, Buffer.from('trailing-data')]))).toThrow('canvas.invalid_png')
  expect(() => flattenPng(Buffer.from('<script>'))).toThrow('canvas.invalid_png')
  bytes.writeUInt32BE(65536, 16)
  expect(() => flattenPng(bytes)).toThrow('canvas.invalid_png')
})
