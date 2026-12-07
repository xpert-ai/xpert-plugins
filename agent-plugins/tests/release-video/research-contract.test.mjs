import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import test from 'node:test';

const platform = process.env.XPERT_PLATFORM_ROOT;
const packageRoot = new URL('../../release-video/', import.meta.url);

test('release video exchanges ordinary files and uses existing task acceptance', { skip: !platform }, async t => {
  const require = createRequire(new URL('../../package.json', import.meta.url));
  const { createJiti } = require('jiti');
  const root = resolve(platform);
  const jiti = createJiti(import.meta.url, { fsCache: false, alias: { '@xpert-ai/contracts': join(root, 'packages/contracts/src/index.ts') } });
  const { parseAgentPlugin } = await jiti.import(join(root, 'packages/server-ai/src/agent-plugin/packages/agent-plugin-parser.ts'));
  const plugin = await parseAgentPlugin(packageRoot.pathname);
  assert.deepEqual(plugin.diagnostics, []);
  const app = plugin.projectApps[0];
  await t.test('imports a complete application with no input or output schemas', async () => {
    assert.deepEqual(Object.keys(app.declaration.stages), ['plan', 'produce']);
    assert.equal('metadataSchema' in app, false);
    assert.equal('resultSchemas' in app, false);
    assert.equal('receiptSchemas' in app, false);
    const pipeline = JSON.parse(await readFile(new URL('xpertai/pipeline.json', packageRoot), 'utf8'));
    assert.deepEqual(pipeline.template.nodes.filter(n => n.kind === 'work').map(n => n.key), ['plan', 'produce']);
    assert.equal(pipeline.template.roundPolicy.entryNodeKey, 'plan');
    const gate = pipeline.template.nodes.find(n => n.kind === 'human_gate');
    assert.equal(gate.policyRef, 'platform.file-stage-approval@1');
    assert.deepEqual(pipeline.binding.roleBindings.approver.approval, { projectRoles: ['owner'] });
    assert.deepEqual(pipeline.template.edges.filter(e => e.to === 'produce'), [{ from: 'approve_plan', to: 'produce', outcome: 'approved' }]);
    for (const outcome of ['rework', 'cancelled']) {
      assert.deepEqual(pipeline.template.edges.find(e => e.outcome === outcome), { from: 'approve_plan', to: outcome, outcome });
      assert.equal(pipeline.template.nodes.find(n => n.key === outcome).kind, 'terminal');
    }
    assert.deepEqual(pipeline.template.nodes.find(n => n.key === 'produce').inputBindings.previous, { from: 'node_output', nodeKey: 'plan', port: 'result' });
    assert.ok(!(await readdir(new URL('xpertai/', packageRoot))).includes('schemas'));
    const markdown = await readFile(new URL(app.document.template, packageRoot), 'utf8');
    assert.ok(markdown.startsWith('# 视频需求'));
    assert.match(markdown, /项目负责人在流水线待办中审批/);
    const skill = await readFile(new URL('skills/release-video/SKILL.md', packageRoot), 'utf8');
    assert.doesNotMatch(skill, /context.json|context.upstream|context.outputFiles|context.outputDirectory/);
  });
  await t.test('only production requires an independent execution review', async () => {
    assert.equal(app.declaration.stages.plan.requireExecutionReview, false);
    assert.equal(app.declaration.stages.produce.requireExecutionReview, true);
    for (const stage of Object.values(app.declaration.stages)) {
      assert.ok(stage.files.length);
      const instructions = await readFile(new URL(stage.instructions, packageRoot), 'utf8');
      assert.match(stage.instructions, /^skills\/release-video\/references\/stages\//);
      assert.match(instructions, /requirementsFile/);
      assert.doesNotMatch(instructions, /context.json|context.upstream|context.outputFiles/);
      assert.match(instructions, /formal acceptance/);
      assert.doesNotMatch(instructions, /stage-result|payload.schema|context.requirements.metadata|context.rules/);
      for (const name of stage.files) assert.ok(instructions.includes(name));
    }
  });
  await t.test('uses ordinary file presentation without a delivery gate', async () => {
    assert.equal('delivery' in app.declaration, false);
    assert.ok(app.declaration.stages.produce.files.includes('video.mp4'));
    assert.ok(app.declaration.stages.produce.files.includes('poster.png'));
    assert.deepEqual(app.declaration.stages.plan.files, ['proposal.md', 'research.md', 'sources.md', 'storyboard.md']);

    const skill = await readFile(new URL('skills/release-video/SKILL.md', packageRoot), 'utf8');
    assert.match(skill, /present_files/);
    assert.match(skill, /before review or acceptance/);
  });
});
