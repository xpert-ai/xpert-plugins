import 'reflect-metadata'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WorkspaceFilesRuntimeCapability, ProjectFilesRuntimeCapability, ActorTokenRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { permissions } from '../src/permissions.js'

test('the member library requests scoped file operations without raw credentials or factories', () => {
  const operations = (key: { id: string }) => permissions.find(p => p.capability === key.id)?.operations
  assert.equal(new Set(permissions.map(p => p.capability)).size, permissions.length)
  assert.ok(operations(ProjectFilesRuntimeCapability)?.includes('write'))
  assert.ok(operations(WorkspaceFilesRuntimeCapability)?.includes('uploadBuffer'))
  assert.equal(operations(ActorTokenRuntimeCapability), undefined)
  assert.ok(permissions.every(p => p.type === 'runtime' && !p.capability.endsWith('.factory')))
})
