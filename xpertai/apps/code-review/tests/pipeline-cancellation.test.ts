import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { projectPipelineCancelSchema, type ProjectPipelineCancel } from '@xpert-ai/contracts'
import { DefaultRuntimeCapabilityRegistry, ProjectPipelineCommandsRuntimeCapability, ProjectPipelinesRuntimeCapability, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { ReviewRepository, ReviewRun } from '../src/automation-entities.js'
import { defaultPolicy } from '../src/automation-contract.js'
import { ReviewPipelineAutomation } from '../src/pipeline/automation.js'

test('cancellation targets the observed run and preserves its scope and request identity', async () => {
  const capabilities = new DefaultRuntimeCapabilityRegistry()
  const repository = Object.assign(new ReviewRepository(), { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() })
  const projectId = randomUUID(), pipelineRunId = randomUUID()
  const run = Object.assign(new ReviewRun(), { id: randomUUID(), pipelineInstanceId: randomUUID(), pipelineRoundId: randomUUID(),
    settings: { ...defaultPolicy, pipeline: { projectId, bindingId: randomUUID() } } })
  let roundId = run.pipelineRoundId, allowed = true, calls = 0
  capabilities.register(ProjectPipelinesRuntimeCapability, { graph: async () => ({ runId: pipelineRunId, roundId,
    actions: { cancel: allowed }, instance: { revision: 42 } }) } as never)
  capabilities.register(ProjectPipelineCommandsRuntimeCapability, { cancel: async (context: ProjectPipelineContext, input: ProjectPipelineCancel) => {
    calls++
    assert.deepEqual(context, { projectId, actor: { tenantId: repository.tenantId, organizationId: repository.organizationId, userId: repository.userId } })
    assert.deepEqual(projectPipelineCancelSchema.parse(input), { instanceId: run.pipelineInstanceId, requestId: run.id, runId: pipelineRunId })
  } } as never)
  const automation = new ReviewPipelineAutomation({} as never, {} as never, {} as never, capabilities)
  await automation.cancel(repository, run)
  assert.equal(calls, 1)
  roundId = randomUUID()
  await automation.cancel(repository, run)
  assert.equal(calls, 1)
  roundId = run.pipelineRoundId; allowed = false
  await automation.cancel(repository, run)
  assert.equal(calls, 1)
})
