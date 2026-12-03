import 'reflect-metadata'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { PROVIDER } from '../src/lib/constants.js'
import { configuration } from '../src/lib/pipeline.js'
import { releaseVideoTemplate, releaseVideoTemplates } from '../src/lib/template.js'

test('the generic Pipeline carries no Coding configuration or capability', () => {
  assert.equal(configuration.template.hostRequirements?.features['pipeline.coding_defaults'], undefined)
  assert.equal('codingDefaults' in configuration.template, false)
  assert.equal('codingDefaults' in configuration.binding, false)
  assert.ok(configuration.template.stages.every((stage) => !('codingDefaults' in stage)))
})
test('templates reference a provider preset without extending Xpert options', () => {
  for (const item of releaseVideoTemplates) {
    const dsl = JSON.parse(item.dslContent!)
    assert.equal('codingDefaults' in dsl.team.options, false)
  }
  const assistant = JSON.parse(releaseVideoTemplate.dslContent!)
  const middleware = assistant.nodes.find(
    (node: { entity: { provider?: string } }) => node.entity.provider === PROVIDER
  )
  assert.deepEqual(middleware.entity.options.runtime, { provider: 'codex-computer', reference: 'managed-codex-native' })
})
test('the visible entry can ask users and manage requirements files through the bundled skill', () => {
  const entry = JSON.parse(releaseVideoTemplate.dslContent!)
  const providers = entry.nodes.map((node: { entity: { provider?: string } }) => node.entity.provider)
  assert.ok(providers.includes('RequestUserInputMiddleware'))
  assert.ok(providers.includes('ReleaseVideoRequirementsMiddleware'))
  const browser = entry.nodes.find((node: { entity: { provider?: string } }) => node.entity.provider === 'ProComputer')
  assert.equal(browser.entity.options.structuredDesktop, true)
  assert.match(releaseVideoTemplate.dslContent!, /requirements-intake\.md/)
  assert.match(JSON.stringify(releaseVideoTemplate), /release-video/)
})

test('the portable installation has one Assistant with all intake and execution capabilities directly attached', async () => {
  const profile = JSON.parse(await readFile(new URL('../profiles/release-video.json', import.meta.url), 'utf8'))
  assert.deepEqual(profile.roles, [])
  assert.deepEqual(profile.orchestrator.externalRoleKeys, [])
  assert.equal(releaseVideoTemplates.length, 1)
  assert.equal(profile.orchestrator.templateKey, releaseVideoTemplate.key)
  const dsl = JSON.parse(releaseVideoTemplate.dslContent!)
  assert.equal(dsl.team.agent.key, profile.orchestrator.primaryAgentKey)
  assert.equal(dsl.nodes.filter((node: { type: string }) => node.type === 'agent').length, 1)
  assert.equal(dsl.nodes.some((node: { type: string }) => node.type === 'xpert'), false)
  assert.deepEqual(dsl.team.options.workspaceScope.projectType, {
    applicationKey: '@xpert-ai/pipeline-release-video:release-video', projectTypeKey: 'release_video'
  })
  for (const provider of ['RequestUserInputMiddleware', 'ReleaseVideoRequirementsMiddleware', PROVIDER,
    'project-tasks', 'ProComputer', 'skillsMiddleware']) {
    const nodes = dsl.nodes.filter((node: { entity: { provider?: string } }) => node.entity.provider === provider)
    assert.equal(nodes.length, 1, provider)
    assert.equal(nodes[0].entity.required, true)
    assert.ok(dsl.connections.some((edge: { from: string; to: string; required?: boolean }) =>
      edge.from === dsl.team.agent.key && edge.to === nodes[0].key && edge.required), provider)
  }
})
