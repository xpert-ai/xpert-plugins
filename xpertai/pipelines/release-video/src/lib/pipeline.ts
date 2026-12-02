import { Injectable } from '@nestjs/common'
import { projectPipelineConfigurationSchema, type ProjectPipelineExtensionDescriptor } from '@xpert-ai/contracts'
import { ProjectPipelineContributor, type ProjectPipelineContribution } from '@xpert-ai/plugin-sdk'
import { TYPE, NAMESPACE, refs, stages, TEMPLATE_REF, label } from './constants.js'
const titles = { research: '仓库提交调研', script: '宣传文案与分镜', produce: '云电脑制作视频', review: '独立成片验收' }
export const configuration = projectPipelineConfigurationSchema.parse({
  schemaVersion: 1,
  template: {
    key: 'release_video.production',
    version: '1.2.0',
    title: '仓库更新宣传视频',
    executionAuthority: 'platform',
    projectTypes: [TYPE],
    subjectResolverRef: refs.subject,
    topology: { source: 'definition' },
    hostRequirements: {
      protocol: 1,
      features: { 'pipeline.core': 1, 'pipeline.managed': 1, 'pipeline.native_model_budget': 1 }
    },
    roles: [{ key: 'coordinator', allowedKinds: ['assistant'] }],
    lanes: [{ key: 'coordinator', roleKey: 'coordinator', label: '视频协调助手', order: 0 }],
    stages: stages.map((key, order) => ({ key, label: titles[key], order })),
    nodes: [
      ...stages.map((key, index) => ({
        key,
        label: titles[key],
        kind: 'work',
        stageKey: key,
        laneKey: 'coordinator',
        executorSlot: 'coordinator',
        operationRef: refs[key],
        completionRef: key === 'review' ? refs.reviewCompletion : 'platform.output-validated@1',
        inputBindings: {
          requirement: { from: 'subject' },
          ...(index ? { previous: { from: 'node_output', nodeKey: stages[index - 1], port: 'result' } } : {})
        },
        outputPorts: { result: refs.evidenceSchema }
      })),
      { key: 'accepted', kind: 'terminal', stageKey: 'review', outcome: 'accepted' }
    ],
    edges: stages.map((key, index) => ({ from: key, to: stages[index + 1] ?? 'accepted' })),
    roundPolicy: {
      entryNodeKey: 'research',
      maxRounds: 10,
      onRework: 'await_new_subject_then_next_round',
      onLimit: 'attention',
      newVersionWhileActive: 'supersede_round',
      terminalOutcomes: ['accepted']
    },
    failurePolicy: { requiredNodeFailure: 'block_and_attention', unknownExecution: 'inspect_without_replay' },
    presentation: { views: ['tasks', 'pipeline', 'agent_timeline'], evidenceTypes: [refs.evidenceSchema] }
  },
  binding: {
    templateRef: TEMPLATE_REF,
    roleBindings: {},
    executorBindings: {
      coordinator: { kind: 'assistant', roleKey: 'coordinator', selectionKey: 'configure-coordinator' }
    },
    parameters: {},
    limits: {
      maxConcurrentExecutions: 1,
      maxTechnicalAttemptsPerNode: 3,
      runTimeoutMinutes: 1440,
      nativeModelBudget: { maxCalls: 300, maxTokens: 100000000, reservationTokens: 10000 }
    }
  }
})
export const descriptors: ProjectPipelineExtensionDescriptor[] = [
  { kind: 'schema', ref: refs.subjectSchema },
  { kind: 'schema', ref: refs.evidenceSchema },
  { kind: 'subject', ref: refs.subject, outputSchemaRef: refs.subjectSchema },
  { kind: 'completion', ref: refs.reviewCompletion },
  ...stages.map((stage, index) => ({
    kind: 'operation' as const,
    ref: refs[stage],
    effects: 'isolated_write' as const,
    idempotency: 'keyed_receipt' as const,
    retry: 'after_confirmed_failure' as const,
    requiredCapabilities: [],
    inputs: {
      requirement: { schemaRef: refs.subjectSchema, cardinality: 'one' as const },
      ...(index ? { previous: { schemaRef: refs.evidenceSchema, cardinality: 'one' as const } } : {})
    },
    outputs: { result: refs.evidenceSchema }
  }))
]
@Injectable()
@ProjectPipelineContributor(NAMESPACE)
export class VideoPipelineContribution implements ProjectPipelineContribution {
  readonly key = NAMESPACE
  readonly configurations = [configuration]
  readonly descriptors = descriptors
  readonly forms: NonNullable<ProjectPipelineContribution['forms']> = [
    {
      templateRef: TEMPLATE_REF,
      description: label(
        'Research a fixed commit range and create an independently reviewed video with cloud Codex and Remotion.',
        '基于固定提交范围，由云电脑 Codex 与 Remotion 制作并独立验收宣传视频。'
      ),
      assistantSlots: [{ slot: 'coordinator', label: label('Video coordinator', '视频协调助手') }],
      parameters: []
    }
  ]
}
