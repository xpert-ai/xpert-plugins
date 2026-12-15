import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import plugin from '../dist/index.js'
import { RuntimeProfiles } from '../dist/lib/managed-profiles.js'
import { AgentInvocationMiddleware } from '../dist/lib/invocation.middleware.js'

const definition = {
  reference: 'sample-preset',
  version: '1',
  title: 'Sample',
  toolName: 'delegate_sample',
  environment: 'computer'
}
const workspaceId = '11111111-1111-4111-a111-111111111111'
const context = {
  scope: { workspaceId },
  capabilities: {
    require: () => {
      throw Error('unexpected launch')
    }
  }
}
const request = {
  target: {
    provider: 'sample-provider',
    reference: definition.reference,
    configuration: {
      profileVersion: '1',
      executionEnvironment: { type: 'computer' },
      managedRuntime: { type: 'builtin', version: '1' }
    }
  },
  input: { prompt: 'test' }
}

test('provider-owned declarations resolve without a global provider registry', () => {
  const profiles = new RuntimeProfiles('sample-provider', [definition])
  assert.deepEqual(profiles.managedProfiles, [definition])
  assert.equal(profiles.profile(request, context).executionEnvironment, 'computer')
  assert.throws(() => profiles.profile({ ...request, target: { ...request.target, configuration: {} } }, context))
  assert.throws(() => profiles.profile(request, { ...context, scope: {} }))
  assert.throws(() =>
    profiles.profile(
      {
        ...request,
        target: {
          ...request.target,
          configuration: {
            ...request.target.configuration,
            managedRuntime: { type: 'builtin', version: '2' }
          }
        }
      },
      context
    )
  )
})

test('plugin registration rejects undeclared launch configuration and unknown targets', () => {
  assert.throws(() => plugin.register({ config: { profiles: [{ id: 'old', command: 'untrusted' }] } }))
  const profiles = new RuntimeProfiles('sample-provider', [definition])
  assert.throws(() =>
    profiles.profile(
      { ...request, target: { ...request.target, reference: 'old', configuration: { profileVersion: '7' } } },
      context
    )
  )
  assert.throws(() =>
    profiles.profile(
      {
        ...request,
        target: {
          ...request.target,
          configuration: {
            ...request.target.configuration,
            managedRuntime: { type: 'legacy', version: '1' }
          }
        }
      },
      context
    )
  )
})

test('a persisted built-in receipt is recoverable only in its original workspace', () => {
  const profiles = new RuntimeProfiles('sample-provider', [definition])
  const handle = {
    metadata: {
      workspaceId,
      profileId: request.target.reference,
      profileVersion: '1',
      managedRuntime: { type: 'builtin', version: '1' }
    }
  }
  assert.equal(profiles.receiptProfile(handle, context).id, request.target.reference)
  assert.equal(profiles.receiptProfile(handle, { ...context, scope: { workspaceId: 'other' } }), undefined)
  assert.equal(
    profiles.receiptProfile({ metadata: { ...handle.metadata, managedRuntime: undefined } }, context),
    undefined
  )
})

test('zero-option middleware discovers runtimes, then resolves a binding only when its tool is called', async () => {
  const calls = []
  const selection = { provider: 'codex-computer', reference: 'managed-codex-computer' }
  const target = { bindingId: workspaceId }
  const task = { id: workspaceId, status: 'succeeded', request: {}, result: { text: 'done' } }
  const api = {
    listManaged: async () => {
      calls.push('list')
      return [{ ...selection, title: 'Codex', toolName: 'delegate_codex', description: 'Code task' }]
    },
    resolveManaged: async (value) => {
      assert.deepEqual(value, selection)
      calls.push('resolve')
      return target
    },
    start: async (value) => {
      assert.deepEqual(value.target, target)
      calls.push('start')
      return task
    },
    awaitResult: async () => task
  }
  const middleware = await new AgentInvocationMiddleware().createMiddleware(
    {},
    { runtime: { capabilities: { require: () => api } } }
  )
  assert.deepEqual(calls, [])
  assert.deepEqual(
    middleware.tools.map((tool) => tool.name),
    ['delegate_task', 'task_status', 'task_cancel']
  )
  await middleware.tools[0].invoke({ prompt: 'test' }, { configurable: { tool_call_id: 'one' } })
  assert.deepEqual(calls, ['list', 'resolve', 'start'])
  api.resolveManaged = async () => {
    throw Error('revoked')
  }
  await assert.rejects(
    middleware.tools[0].invoke({ prompt: 'test' }, { configurable: { tool_call_id: 'two' } }),
    /revoked/
  )
  assert.equal(calls.filter((call) => call === 'start').length, 1)
})

test('declarations cannot be mutated through discovery and target providers remain isolated', () => {
  const declarations = [structuredClone(definition)]
  const profiles = new RuntimeProfiles('sample-provider', declarations)
  declarations[0].reference = 'mutated-input'
  profiles.managedProfiles[0].reference = 'mutated-result'
  assert.equal(profiles.profile(request, context).id, definition.reference)
  const other = new RuntimeProfiles('other-provider', [definition])
  assert.throws(() => other.profile(request, context), /unavailable/)
  assert.equal(
    other.profile({ ...request, target: { ...request.target, provider: 'other-provider' } }, context).provider,
    'other-provider'
  )
})
