import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NestFactory } from '@nestjs/core'
import plugin from '../dist/index.js'
import { CodexComputerRuntimeStrategy } from '../dist/lib/codex-computer.strategy.js'
import { QwenComputerRuntimeStrategy } from '../dist/lib/qwen-computer.strategy.js'
import { managedTarget } from './managed-fixture.mjs'
import { target, supervisedReceipt, exitEvidence } from './completion-fixture.mjs'

const workspaceId = '11111111-1111-4111-a111-111111111111'
const options = {
  type: 'codex',
  version: 1,
  authentication: 'native',
  modelSize: 'large',
  modelSizeMap: { large: 'model-a' }
}
const definition = { reference: 'codex-large', version: '1', title: 'Large', options }
function requestFor(preset) {
  const target = managedTarget('codex-computer')
  return {
    target: {
      ...target,
      reference: preset.reference,
      configuration: { ...target.configuration, providerOptions: structuredClone(preset.configuration) }
    },
    input: { prompt: 'test' }
  }
}
function fixture(versions = { codex: [1] }) {
  const calls = []
  const context = {
    invocationId: workspaceId,
    scope: { workspaceId },
    checkpoint: async (value) => calls.push({ checkpoint: value }),
    capabilities: {
      require: () => ({
        providerConfigurationVersions: versions,
        start: async () => {
          calls.push('start')
          return { id: 'fixture' }
        },
        request: async () => {
          calls.push('request')
        }
      })
    }
  }
  return { calls, context }
}

test('empty installation retains legacy Codex behavior and exposes the native preset', async () => {
  assert.deepEqual(plugin.config.schema.parse({}), { codexPresets: [] })
  const strategy = new CodexComputerRuntimeStrategy()
  assert.deepEqual(
    strategy.managedProfiles.map((p) => p.reference),
    ['managed-codex-computer', 'managed-codex-native']
  )
  const native = strategy.managedProfiles[1]
  assert.deepEqual(native.configuration, {
    type: 'codex',
    version: 1,
    authentication: 'native',
    reasoningEffort: 'high'
  })
  const { context, calls } = fixture(null)
  await strategy.start({ target: managedTarget('codex-computer'), input: { prompt: 'legacy' } }, context)
  assert.equal(calls.filter((c) => c === 'start').length, 1)
})

test('provider uses accepted options and profile version after installation presets change', async () => {
  const original = new CodexComputerRuntimeStrategy([definition])
  const pinned = requestFor(original.managedProfiles.find((p) => p.reference === definition.reference))
  const updated = new CodexComputerRuntimeStrategy([
    { ...definition, version: '2', options: { ...options, modelSizeMap: { large: 'model-b' } } }
  ])
  const { context, calls } = fixture()
  const result = await updated.start(pinned, context)
  assert.equal(result.handle.metadata.profileVersion, '1')
  assert.equal(pinned.target.configuration.providerOptions.modelSizeMap.large, 'model-a')
  assert.equal(
    updated.managedProfiles.find((p) => p.reference === definition.reference).configuration.modelSizeMap.large,
    'model-b'
  )
  assert.equal(calls.filter((c) => c === 'start').length, 1)
})

test('Codex validates installation and snapshot options before any Computer launch', () => {
  const strategy = new CodexComputerRuntimeStrategy([definition])
  const pinned = requestFor(strategy.managedProfiles.find((p) => p.reference === definition.reference))
  for (const providerOptions of [
    null,
    { ...options, token: 'secret' },
    { ...options, command: 'shell' },
    { ...options, model: 'conflict' },
    { ...options, authentication: 'platform' }
  ]) {
    const { context, calls } = fixture()
    assert.throws(() =>
      strategy.start(
        { ...pinned, target: { ...pinned.target, configuration: { ...pinned.target.configuration, providerOptions } } },
        context
      )
    )
    assert.deepEqual(calls, [])
    assert.throws(() => new CodexComputerRuntimeStrategy([{ ...definition, options: providerOptions }]))
    assert.throws(() => plugin.register({ config: { codexPresets: [{ ...definition, options: providerOptions }] } }))
  }
  assert.throws(() => new CodexComputerRuntimeStrategy([definition, definition]))
  assert.throws(() => new CodexComputerRuntimeStrategy([{ ...definition, reference: 'managed-codex-native' }]))
  const { context, calls } = fixture()
  assert.throws(
    () =>
      strategy.start(
        { ...pinned, target: { ...pinned.target, configuration: managedTarget('codex-computer').configuration } },
        context
      ),
    /persisted provider options/
  )
  assert.deepEqual(calls, [])
})

test('a native preset rejects hosts without explicit option enforcement before launch', () => {
  const strategy = new CodexComputerRuntimeStrategy()
  const pinned = requestFor(strategy.managedProfiles.find((p) => p.reference === 'managed-codex-native'))
  for (const versions of [null, { codex: [2] }, { qwen: [1] }]) {
    const { context, calls } = fixture(versions)
    assert.throws(() => strategy.start(pinned, context), /does not support Codex/)
    assert.deepEqual(calls, [])
  }
})

test('removed presets cannot start and saved custom-preset receipts recover without relaunch', async () => {
  const strategy = new CodexComputerRuntimeStrategy([definition])
  const pinned = requestFor(strategy.managedProfiles.find((p) => p.reference === definition.reference))
  const { context, calls } = fixture()
  assert.throws(() => new CodexComputerRuntimeStrategy().start(pinned, context), /unavailable/)
  const receipt = supervisedReceipt({ tool: { id: 'codex', version: '0.159.2' } })
  const previous = {
    sessionId: 'saved-session',
    runId: receipt.invocationId,
    runner: receipt,
    metadata: {
      workspaceId,
      profileId: definition.reference,
      profileVersion: '1',
      managedRuntime: { type: 'builtin', version: '1' }
    }
  }
  const updated = new CodexComputerRuntimeStrategy([{ ...definition, version: '2' }])
  const result = await updated.start(
    { ...pinned, previous },
    {
      ...context,
      invocationId: receipt.invocationId,
      executionTarget: target,
      settlement: { status: 'succeeded', result: { text: 'saved result' } },
      capabilities: {
        require: () => ({
          stop: async () => {
            calls.push('stop')
            return { state: 'exited', completion: exitEvidence(receipt) }
          }
        })
      }
    }
  )
  assert.equal(result.status, 'succeeded')
  assert.equal(result.result.text, 'saved result')
  assert.equal(result.handle.metadata.profileVersion, '1')
  assert.deepEqual(calls, ['stop'])
})

test('real Nest registration injects presets only into the Codex Computer provider', async () => {
  const otherBefore = new QwenComputerRuntimeStrategy().managedProfiles
  const app = await NestFactory.createApplicationContext(plugin.register({ config: { codexPresets: [definition] } }), {
    logger: false
  })
  try {
    const codex = app.get(CodexComputerRuntimeStrategy)
    assert.deepEqual(codex.managedProfiles.find((p) => p.reference === definition.reference).configuration, options)
    assert.deepEqual(app.get(QwenComputerRuntimeStrategy).managedProfiles, otherBefore)
    assert.equal(
      new CodexComputerRuntimeStrategy().managedProfiles.some((p) => p.reference === definition.reference),
      false
    )
  } finally {
    await app.close()
  }
})
