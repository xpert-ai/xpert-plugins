import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROVIDER } from '../src/lib/constants.js'
import { configuration } from '../src/lib/pipeline.js'
import { releaseVideoCoordinatorTemplate, releaseVideoEntryTemplate } from '../src/lib/template.js'

test('the generic Pipeline carries no Coding configuration or capability', () => {
  assert.equal(configuration.template.hostRequirements?.features['pipeline.coding_defaults'], undefined)
  assert.equal('codingDefaults' in configuration.template, false)
  assert.equal('codingDefaults' in configuration.binding, false)
  assert.ok(configuration.template.stages.every((stage) => !('codingDefaults' in stage)))
})
test('templates reference a provider preset without extending Xpert options', () => {
  for (const item of [releaseVideoCoordinatorTemplate, releaseVideoEntryTemplate]) {
    const dsl = JSON.parse(item.dslContent!)
    assert.equal('codingDefaults' in dsl.team.options, false)
  }
  const coordinator = JSON.parse(releaseVideoCoordinatorTemplate.dslContent!)
  const middleware = coordinator.nodes.find(
    (node: { entity: { provider?: string } }) => node.entity.provider === PROVIDER
  )
  assert.deepEqual(middleware.entity.options.runtime, { provider: 'codex-computer', reference: 'managed-codex-native' })
})
test('the visible entry can ask users and manage requirements files through the bundled skill', () => {
  const entry = JSON.parse(releaseVideoEntryTemplate.dslContent!)
  const providers = entry.nodes.map((node: { entity: { provider?: string } }) => node.entity.provider)
  assert.ok(providers.includes('RequestUserInputMiddleware'))
  assert.ok(providers.includes('ReleaseVideoRequirementsMiddleware'))
  assert.match(releaseVideoEntryTemplate.dslContent!, /requirements-intake\.md/)
  assert.match(JSON.stringify(releaseVideoEntryTemplate), /release-video/)
})
