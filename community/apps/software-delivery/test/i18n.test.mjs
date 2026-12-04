import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { localizedText, text } from '../dist/i18n.js'
import { nodeTitle } from '../dist/presentation.js'
import { configuration } from '../dist/pipeline.js'
import { templates, app } from '../dist/catalog.js'
import { Tools } from '../dist/tools.js'
import { describeXpertToolProvider, DecoratedAgentMiddlewareStrategy } from '@xpert-ai/plugin-sdk'

test('packaged catalogs have matching keys and interpolation parameters, with English fallback', async () => {
  const [en, zh] = await Promise.all(['en', 'zh-Hans'].map(async locale =>
    JSON.parse(await readFile(new URL(`../dist/locales/${locale}.json`, import.meta.url), 'utf8'))))
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  const parameters = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
  for (const key of Object.keys(en)) {
    assert.ok(en[key].trim() && zh[key].trim(), key)
    assert.deepEqual(parameters(en[key]), parameters(zh[key]), key)
    assert.equal(text(key), en[key])
    assert.equal(text(key, 'fr-FR'), en[key])
    assert.equal(text(key, 'en_US'), en[key])
    for (const locale of ['zh', 'zh-Hans', 'zh_Hans', 'zh-CN', 'zh-Hans-CN'])
      assert.equal(text(key, locale), zh[key])
  }
  assert.equal(text('results.reviewPass', 'en-US', { title: 'Original {round}', round: 2 }),
    'Original {round} · Round 2 · Passed')
  assert.equal(nodeTitle('external-node', '用户原文', 'zh-Hans'), '用户原文')
})

test('actual middleware adapter exposes localized display names for all eight stable tools', async () => {
  const instance = new Tools(undefined, undefined)
  const descriptor = describeXpertToolProvider(instance)
  const expected = {
    delivery_read_review_files: 'tools.readReviewCode',
    delivery_start: 'tools.startDelivery',
    delivery_assess: 'tools.recordAssessment',
    delivery_bind_development_task: 'tools.linkDevelopmentTask',
    delivery_submit_pr: 'tools.registerPrReceipt',
    delivery_get_submitter: 'tools.prepareSubmissionScript',
    delivery_submit_computer_pr: 'tools.registerComputerReceipt',
    delivery_review: 'tools.submitReview',
  }
  const seen = []
  for (const tool of descriptor.tools)
    assert.equal(tool.options.title, text(expected[tool.options.name]))
  for (const group of descriptor.options.middlewares) {
    const middleware = await new DecoratedAgentMiddlewareStrategy(instance, descriptor, group.provider)
      .createMiddleware({}, {})
    for (const tool of middleware.tools) {
      assert.deepEqual(tool.metadata.toolName, localizedText(expected[tool.name]))
      seen.push(tool.name)
    }
  }
  assert.deepEqual(seen.sort(), Object.keys(expected).sort())
})

test('localized application metadata and English scalar pipeline labels share the same catalog', () => {
  assert.deepEqual(app.displayName, localizedText('app.name'))
  for (const role of app.appConfig.assistantSuite.roles)
    assert.deepEqual(role.title, localizedText(`roles.${role.key}`))
  for (const template of templates) {
    assert.ok(template.title.en_US && template.title.zh_Hans)
    assert.ok(template.description.en_US && template.description.zh_Hans)
    const dsl = JSON.parse(template.dslContent)
    assert.equal(dsl.team.title, template.title.en_US)
    assert.equal(dsl.nodes.find(node => node.type === 'agent').entity.prompt, template.description.en_US)
  }
  const graph = configuration().template
  assert.equal(graph.nodes.filter(node => node.key === 'review').length, 1)
  assert.equal(graph.nodes.find(node => node.key === 'review').label, 'Independent review')
  assert.deepEqual(graph.nodes.find(node => node.key === 'attention').outcomeLabels, {
    rescope: 'Return for rescoping', stop: 'End delivery',
  })
  assert.equal(graph.roundPolicy.maxRounds, 3)
  for (const label of [graph.title, ...graph.nodes.map(node => node.label),
    ...graph.lanes.map(lane => lane.label), ...graph.stages.map(stage => stage.label),
    ...templates.flatMap(template => [template.title.en_US, template.description.en_US])]) {
    assert.equal(typeof label, 'string')
    assert.doesNotMatch(label, /\p{Script=Han}/u)
  }
})
