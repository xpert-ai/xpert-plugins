import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common'
import { SpaceFiles } from '../src/files.js'
import { SpaceEditors } from '../src/editors.js'
import { assertFileSize } from '../src/file-validation.js'
import { MAX_FILE_BYTES } from '../src/file-size.js'

test('empty and oversized uploads are rejected before resources, snapshots or importer work', async () => {
  const actor = { tenantId: 'tenant', organizationId: 'organization', userId: 'user', projectId: 'project' }
  const access = { resource: async () => ({ space: { id: 'space', projectId: 'project' }, item: { id: 'file' } }) }
  const unexpected = new Proxy({}, { get() { throw new Error('Unexpected side effect') } })
  const files = new SpaceFiles(access as never, unexpected as never, unexpected as never, unexpected as never, unexpected as never,
    unexpected as never, unexpected as never, unexpected as never)
  const editors = new SpaceEditors(access as never, unexpected as never, unexpected as never, unexpected as never)
  for (const [size, code] of [[0, 400], [MAX_FILE_BYTES + 1, 413]]) {
    const bytes = Buffer.alloc(size)
    const expected = (error: unknown) => (error instanceof BadRequestException || error instanceof PayloadTooLargeException) && error.getStatus() === code
    await assert.rejects(files.upload(actor, 'space', null, 'test.txt', 'text/plain', bytes), expected)
    if (size > MAX_FILE_BYTES) await assert.rejects(files.put(actor, 'file', bytes, 'test.txt', 'text/plain'), expected)
    await assert.rejects(editors.create(actor, 'space', null, 'test', 'office.xlsx', bytes), expected)
  }
  assert.doesNotThrow(() => assertFileSize(1))
  assert.doesNotThrow(() => assertFileSize(MAX_FILE_BYTES))
  assert.doesNotThrow(() => assertFileSize(0, { allowEmpty: true }))
})
