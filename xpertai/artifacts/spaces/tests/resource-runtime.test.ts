import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  CollaborationRuntimeCapability, ContentEditorsRuntimeCapability, ContentResourcesRuntimeCapability,
  DefaultRuntimeCapabilityRegistry, ProjectAccessRuntimeCapability, ProjectFilesRuntimeCapability,
  WorkspaceFilesRuntimeCapability
} from '@xpert-ai/plugin-sdk'
import { SpaceAccess } from '../src/access.js'
import { SpaceDocuments, contentHash } from '../src/documents.js'
import { SpaceFileCollaboration } from '../src/file-collaboration.js'
import { SpaceFiles } from '../src/files.js'
import { SpaceItemCatalog } from '../src/item-catalog.js'
import { SpacesResourceProvider } from '../src/resource-provider.js'
import { permissions } from '../src/permissions.js'
import type { ResourceReader } from '../src/domain.js'

test('foreign editor callbacks keep the supplied reader through authorization, file CAS and collaboration', async () => {
  const actor = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const projectId = randomUUID(), space = { id: randomUUID(), projectId }
  const item = { id: randomUUID(), spaceId: space.id, kind: 'file', filePath: 'file.bin', version: 1 }
  const input = { actor, projectId, sourceResourceId: item.id }
  const repo = {
    findOneOrFail: async ({ where }: { where: { id: string } }) => where.id === space.id ? space : item,
    update: async (_: string, patch: object) => Object.assign(item, patch)
  }
  const items = {
    findOneBy: async () => item, findOneByOrFail: async () => item,
    manager: { transaction: (run: (manager: object) => unknown) => run({ getRepository: () => repo }) }
  }
  const unexpected = () => assert.fail('callback used the injected editor registry')
  const ambient = { get: unexpected, require: unexpected } as never
  const access = new SpaceAccess({ findOneBy: async () => space } as never, items as never, ambient)
  const catalog = new SpaceItemCatalog(access, {} as never, ambient)
  const documents = new SpaceDocuments(access, ambient)
  const sessions = new SpaceFileCollaboration(access, ambient)
  const runtime = new DefaultRuntimeCapabilityRegistry()
  const snapshots: Buffer[] = [], notifications: string[] = []
  let bytes = Buffer.from('first'), revoked = false
  runtime.register(ContentResourcesRuntimeCapability.id, { identities: { principal: async () => actor } })
    .register(ProjectAccessRuntimeCapability.id, {
      listReadable: async () => revoked ? [] : [{ role: 'editor' }], assertEdit: async () => {}
    })
    .register(ContentEditorsRuntimeCapability.id, { list: async () => [{ kind: 'file', key: 'test', extension: 'bin' }] })
    .register(ProjectFilesRuntimeCapability.id, {
      read: async () => ({ buffer: bytes, sha256: contentHash(bytes) }),
      write: async ({ expectedHash, buffer }: { expectedHash: string; buffer: Buffer }) => {
        assert.equal(expectedHash, contentHash(bytes))
        bytes = buffer
      }
    })
    .register(WorkspaceFilesRuntimeCapability.id, {
      uploadBuffer: async (request: { buffer: Buffer }) => {
        snapshots.push(request.buffer)
        return { filePath: 'snapshot' }
      }
    })
    .register(CollaborationRuntimeCapability.id, {
      ensureDocument: async () => ({ id: item.id }),
      createSession: async (request: object) => request,
      notifyRevision: async ({ resourceId }: { resourceId: string }) => notifications.push(resourceId)
    })
  const knowledge = { sync: async (...args: unknown[]) => assert.equal(args[3], runtime) }
  const versions = { create: (v: object) => v, save: async (v: object) => v }
  const files = new SpaceFiles(access, {} as never, {} as never, documents, knowledge as never, versions as never, ambient, sessions)
  const provider = new SpacesResourceProvider(access, documents, knowledge as never, {} as never, {} as never, files, catalog, sessions)
  // The published SDK still declares single-argument callbacks.
  const run = <I, T>(fn: (data: I, reader?: ResourceReader) => T, data: I) => fn(data, runtime)
  const editor = provider.editor
  assert.equal((await run(editor.describe, input)).editorKey, 'test')
  assert.equal(await run(catalog.catalog.resolveFile!, { actor, projectId, path: item.filePath }), item.id)
  const original = await run(editor.files!.read, input)
  const save = { ...input, expectedRevision: original.revision, buffer: Buffer.from('second') }
  await run(editor.files!.write, save)
  assert.deepEqual(snapshots, [original.buffer, save.buffer])
  assert.deepEqual(notifications, [item.id])
  assert.deepEqual(await run(editor.createSession!, input), { documentId: item.id, access: 'read' })
  assert.deepEqual(permissions.find(p => p.capability === CollaborationRuntimeCapability.id)?.operations,
    ['createSession', 'ensureDocument', 'notifyRevision'])
  await assert.rejects(run(editor.files!.write, save), /version_conflict/)
  revoked = true
  await assert.rejects(run(editor.files!.read, input))
  await assert.rejects(run(editor.createSession!, input))
  assert.equal(snapshots.length, 2)
})
