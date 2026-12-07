import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { VideoSubject } from '../src/lib/adapters.js'

const context = { projectId: randomUUID(), actor: { tenantId: randomUUID(), userId: randomUUID() } }
const version = { resolverRef: 'video.subject@1', objectKey: randomUUID(), version: '1', digest: 'a'.repeat(64) }

test('only a confirmed source change makes a video subject obsolete', async () => {
  const subject = new VideoSubject({ get: async () => ({}), version: () => version } as never)
  assert.equal(await subject.checkCurrent(context, version), true)
  assert.equal(await subject.checkCurrent(context, { ...version, version: '2' }), false)
})

test('an unavailable or unauthorized video subject remains uncertain', async () => {
  for (const code of ['VIDEO_PROJECT_NOT_FOUND', 'DATABASE_UNAVAILABLE']) {
    const error = new Error(code)
    const subject = new VideoSubject({ get: async () => { throw error } } as never)
    await assert.rejects(subject.checkCurrent(context, version), candidate => candidate === error)
  }
})
