import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveVideoRuntime } from '../src/lib/runtime.js'

test('template preset resolution returns the authorized binding and exposes no provider settings', async () => {
  const selection = { provider: 'codex-computer' as const, reference: 'codex-large' }
  const target = {
    bindingId: 'binding',
    provider: selection.provider,
    reference: selection.reference,
    revision: 'revision',
    configuration: { providerOptions: { type: 'codex', version: 1, authentication: 'native', model: 'model-id' } }
  }
  const result = await resolveVideoRuntime(
    { runtime: selection },
    {
      resolveManaged: async (input) => {
        assert.deepEqual(input, selection)
        return target
      }
    }
  )
  assert.deepEqual(result, { bindingId: 'binding', ...selection, revision: 'revision' })
})
test('missing or denied preset fails without selecting an alternative', async () => {
  let calls = 0
  await assert.rejects(
    resolveVideoRuntime(
      {},
      {
        resolveManaged: async () => {
          calls++
          throw new Error('Denied')
        }
      }
    ),
    /Denied/
  )
  assert.equal(calls, 1)
  await assert.rejects(resolveVideoRuntime({}, {}), /managed runtime presets/)
})
