import 'reflect-metadata'
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { BadRequestException, UnauthorizedException } from '@nestjs/common'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { VideoController } from '../src/lib/controller.js'
const id = '11111111-1111-4111-a111-111111111111'
test('HTTP boundary returns 400 for invalid body and IDs without invoking service', () => {
  mock.method(RequestContext, 'currentUserId', () => id)
  mock.method(RequestContext, 'currentTenantId', () => id)
  mock.method(RequestContext, 'getOrganizationId', () => null)
  let calls = 0
  const controller = new VideoController({
    start: async () => {
      calls++
      throw new Error('must not execute')
    },
    get: async () => {
      calls++
      throw new Error('must not execute')
    }
  })
  const bad = (error: unknown) => error instanceof BadRequestException && error.getStatus() === 400
  assert.throws(() => controller.start(id, { extra: 'unsupported' }), bad)
  assert.throws(() => controller.start('invalid', {}), bad)
  assert.throws(() => controller.get(id, 'invalid'), bad)
  assert.equal(calls, 0)
  mock.restoreAll()
})
test('HTTP boundary rejects missing authenticated actor before accessing service', () => {
  mock.method(RequestContext, 'currentUserId', () => undefined)
  mock.method(RequestContext, 'currentTenantId', () => undefined)
  const controller = new VideoController({
    start: async () => {
      throw new Error('must not execute')
    },
    get: async () => {
      throw new Error('must not execute')
    }
  })
  assert.throws(
    () => controller.get(id, id),
    (error) => error instanceof UnauthorizedException && error.getStatus() === 401
  )
  mock.restoreAll()
})
