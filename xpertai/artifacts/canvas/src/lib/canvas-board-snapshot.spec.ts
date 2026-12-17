import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { PNG } from 'pngjs'
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { CanvasDocument } from './entities/index.js'
import { CanvasBoardSnapshotService } from './canvas-board-snapshot.service.js'
import { CanvasBoardSnapshotType } from './canvas-board-snapshot.type.js'
import { CanvasProjectViewerType } from './canvas-project-viewer.type.js'
import { boardSnapshotSource, BOARD_SHARE_KEY, CANVAS_CONTENT } from './constants.js'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  ArtifactTypeProvider: () => () => undefined,
  pluginArtifactTableName: (namespace: string, name: string) => namespace + '_' + name,
  ProjectAccessRuntimeCapability: 'project', XPERT_RUNTIME_CAPABILITIES_TOKEN: 'runtime',
  ArtifactsRuntimeCapability: 'artifacts', ArtifactContentRuntimeCapability: 'content',
  CollaborationRuntimeCapability: 'collaboration'
}))
jest.mock('./canvas-library.js', () => ({ LIBRARY_MODE: 'canvas.projectLibraryMode' }))
jest.mock('./canvas-yjs.js', () => ({
  decodeCanvasYDoc: () => ({ destroy: jest.fn() }),
  materializeCanvasYDoc: () => ({ store: { 'page:1': { typeName: 'page' } } })
}))

const documentId = randomUUID()
const scope = { userId: randomUUID(), tenantId: randomUUID(), organizationId: randomUUID(), projectId: randomUUID() }
const source = { ...scope, ...boardSnapshotSource(documentId), userId: null }
const input = {
  documentId, contentId: randomUUID(), requestId: randomUUID(), pageId: 'page:1',
  collaborationSchemaVersion: 2, previous: null, baseRevision: 17,
  accessMode: 'public_link', userConfirmedPublicLink: true, targetMode: 'version',
  png: PNG.sync.write(new PNG({ width: 1, height: 1, fill: true })).toString('base64')
}
const link = { id: randomUUID(), publicUrl: '/artifacts/share/example', version: { sourceVersionId: '17' } }

function fixture() {
  const documents = new Repository(CanvasDocument, undefined)
  const find = jest.spyOn(documents, 'findOne').mockResolvedValue({ ...scope, id: documentId, status: 'draft', title: 'ABC' })
  const getDocumentState = jest.fn().mockResolvedValue({ sequenceNumber: 17 })
  const assertManage = jest.fn().mockResolvedValue({ projectId: scope.projectId, canManage: true, role: 'manager' })
  const artifacts = {
    findArtifactBySource: jest.fn().mockResolvedValue(null),
    createArtifact: jest.fn().mockResolvedValue({ id: 'artifact' }),
    ensureArtifactVersion: jest.fn().mockResolvedValue({
      version: { id: 'version', sourceVersionId: '17', metadata: { pageId: input.pageId } }
    }),
    ensureArtifactShare: jest.fn().mockResolvedValue({ link }),
    getArtifactShare: jest.fn().mockResolvedValue(link),
    revokeArtifactLink: jest.fn()
  }
  const capabilities = new Map<string, unknown>([
    ['project', { assertManage }], ['artifacts', artifacts], ['collaboration', { getDocumentState }],
    ['content', { write: jest.fn().mockResolvedValue({ filePath: 'isolated.png' }) }]
  ])
  const runtime: RuntimeCapabilityRegistry = {
    register: jest.fn(), has: jest.fn(), get: jest.fn().mockImplementation(key => capabilities.get(key)),
    require: jest.fn().mockImplementation(key => capabilities.get(key))
  }
  const service = new CanvasBoardSnapshotService(documents, runtime, 'create')
  return { service, documents, find, assertManage, artifacts, getDocumentState }
}

it('binds one immutable share to the project, page, request and last observed link', async () => {
  const { service, artifacts } = fixture()
  const previous = randomUUID()
  await expect(service.publish(scope, documentId, { ...input, previous })).resolves.toEqual({
    publicationId: link.id, shareUrl: link.publicUrl, revision: 17
  })
  expect(artifacts.createArtifact).toHaveBeenCalledWith(expect.objectContaining({
    source: boardSnapshotSource(documentId), scope: { projectId: scope.projectId, userId: null },
    authorizationProviderKey: CANVAS_CONTENT, kind: 'image'
  }))
  expect(artifacts.ensureArtifactVersion).toHaveBeenCalledWith(expect.objectContaining({
    setCurrent: false, sourceVersionId: '17', idempotencyKey: input.requestId, mimeType: 'image/png',
    metadata: { pageId: input.pageId, revision: 17 }
  }))
  expect(artifacts.ensureArtifactShare).toHaveBeenCalledWith({
    artifactId: 'artifact', artifactVersionId: 'version', versionMode: 'version', shareKey: BOARD_SHARE_KEY,
    expectedActiveLinkId: previous, access: { mode: 'public_link', userConfirmedPublicLink: true },
    presentation: { disposition: 'inline', allowDownload: false }
  })
})

it('rechecks the authoritative collaboration revision after writing the PNG', async () => {
  const { service, artifacts, getDocumentState } = fixture()
  getDocumentState.mockResolvedValueOnce({ sequenceNumber: 17 }).mockResolvedValueOnce({ sequenceNumber: 18 })
  await expect(service.publish(scope, documentId, input)).rejects.toThrow('canvas.version_conflict')
  expect(artifacts.ensureArtifactVersion).toHaveBeenCalledTimes(1)
  expect(artifacts.ensureArtifactShare).not.toHaveBeenCalled()
})

it('rejects missing pages, confirmation and stale management permissions', async () => {
  const { service, artifacts, assertManage } = fixture()
  await expect(service.publish(scope, documentId, { ...input, pageId: 'page:missing' })).rejects.toThrow('canvas.invalid_page')
  await expect(service.publish(scope, documentId, { ...input, userConfirmedPublicLink: false })).rejects.toThrow()
  assertManage.mockResolvedValue({ role: 'editor', projectId: scope.projectId, canManage: false })
  await expect(service.status(scope, documentId)).rejects.toThrow('canvas.share_denied')
  await expect(service.publish(scope, documentId, input)).rejects.toThrow('canvas.share_denied')
  await expect(service.revoke(scope, documentId, link.id)).rejects.toThrow('canvas.share_denied')
  expect(artifacts.findArtifactBySource).not.toHaveBeenCalled()
})

it('revokes only the active link observed by a manager', async () => {
  const { service, artifacts } = fixture()
  artifacts.findArtifactBySource.mockResolvedValue({ id: 'artifact', status: 'active' })
  await expect(service.status(scope, documentId)).resolves.toEqual({
    publicationId: link.id, shareUrl: link.publicUrl, revision: 17
  })
  await expect(service.revoke(scope, documentId, randomUUID())).rejects.toThrow('canvas.version_conflict')
  expect(artifacts.revokeArtifactLink).not.toHaveBeenCalled()
  await service.revoke(scope, documentId, link.id)
  expect(artifacts.revokeArtifactLink).toHaveBeenCalledWith(link.id)
})

it('requires an available project original for anonymous reads and blocks public HTML', async () => {
  const { documents, find } = fixture()
  const snapshot = new CanvasBoardSnapshotType(documents, 'view')
  await snapshot.assertLink(source)
  await expect(new CanvasBoardSnapshotType(documents, 'off').assertLink(source)).rejects.toThrow()
  await expect(snapshot.assertLink({ ...source, userId: scope.userId })).rejects.toThrow()
  const viewer = new CanvasProjectViewerType(documents)
  expect(viewer.definition.sharing.accessModes).toEqual(['organization_all', 'workspace_all'])
  expect(viewer.definition.sharing.mutableLinks).toBe(false)
  find.mockResolvedValueOnce({ id: documentId, status: 'archived', title: 'ABC' })
  await expect(snapshot.assertLink(source)).rejects.toThrow()
  find.mockResolvedValueOnce(null)
  await expect(snapshot.assertLink(source)).rejects.toThrow()
})
