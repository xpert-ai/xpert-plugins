import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import plugin from '../dist/index.js'
import { Contribution } from '../dist/pipeline.js'
import { Results } from '../dist/view.js'
import { projectPipelineContributionSchema } from '@xpert-ai/contracts'
const root = new URL('../', import.meta.url)
const pkg = JSON.parse(readFileSync(new URL('package.json', root)))
assert.equal(plugin.meta.name, pkg.name)
assert.equal(plugin.meta.version, pkg.version)
assert.equal(plugin.templates.length, 3)
const results = new Results({}, {}).getViewManifests({ hostType: 'agent' }, 'agent.workbench')[0]
assert.equal(results.view.type, 'remote_component')
assert.equal(results.view.component.isolation, 'iframe')
for (const name of ['settings', 'results']) for (const ext of ['js', 'css'])
  assert.ok(readFileSync(new URL('dist/remote/' + name + '.' + ext, root)).length > 0)
projectPipelineContributionSchema.parse(new Contribution())
const path = new URL('tsconfig.json', root).pathname
const parsed = ts.parseJsonConfigFileContent(
  ts.readConfigFile(path, ts.sys.readFile).config,
  ts.sys,
  root.pathname,
)
const program = ts.createProgram(parsed.fileNames, parsed.options)
program.emit(undefined, (file, source) =>
  assert.equal(readFileSync(file, 'utf8'), source, 'stale output: ' + file),
)
