import { nodeTitle } from './presentation.js'
import { text } from './i18n.js'
import { Injectable } from '@nestjs/common'
import { ProjectPipelineContributor } from '@xpert-ai/plugin-sdk'
import {
  projectPipelineConfigurationSchema,
  type ProjectPipelineExtensionDescriptor,
} from '@xpert-ai/contracts'
import {
  type,
  ns,
  roles,
  ref,
  steps,
  maxReviewRounds,
  limitChoices,
  lane,
  type Step,
} from './domain.js'
const stage = (s: Step) =>
  s === 'assess'
    ? 'intake'
    : s === 'advance' || s.startsWith('review') || s.startsWith('develop')
    ? 'implementation'
    : s
const subjects = { subject: { from: 'subject' } }
// Persisted definitions are immutable, including their display labels.
export const definitionVersion = '2.0.1'
const input = (key: string) => ({
  from: 'node_output',
  nodeKey: key,
  port: 'result',
})
const policy = (
  key: string,
  stageKey: string,
  from: string,
  outcomes: string[],
) => ({
  key,
  kind: 'router',
  stageKey,
  label: key === 'risk' ? nodeTitle('risk') : nodeTitle('review_route'),
  policyRef: ref(key),
  outcomes,
  unmatched: 'block',
  inputBindings: { proposal: input(from) },
})
const edge = (from: string, to: string, outcome?: string) =>
  outcome ? { from, to, outcome } : { from, to }
export function configuration(
  developer = 'select-developer',
  reviewer = 'select-reviewer',
  owner?: string,
) {
  return projectPipelineConfigurationSchema.parse({
    schemaVersion: 1,
    template: {
      key: ns + '.delivery',
      version: definitionVersion,
      title: 'Software delivery · PR, CI and running version',
      executionAuthority: 'platform',
      projectTypes: [type],
      topology: { source: 'definition' },
      subjectResolverRef: ref('requirement'),
      roles: [
        ...['developer', 'reviewer'].map((key) => ({
          key,
          allowedKinds: ['assistant'],
        })),
        { key: 'service', allowedKinds: ['service'] },
        { key: 'owner', allowedKinds: ['human'] },
      ],
      lanes: Object.entries({
        developer: roles.developer,
        reviewer: roles.reviewer,
        service: 'CI and release',
        owner: 'Requester',
      }).map(([key, label], order) => ({ key, label, roleKey: key, order })),
      stages: Object.entries({
        intake: 'Requirement',
        implementation: 'Development and review',
        checks: 'CI',
        merge: 'Merge',
        release: 'Release',
        verify: 'Runtime verification',
      }).map(([key, label], order) => ({ key, label, order })),
      nodes: [
        ...steps
          .filter((key) => !/\d$/.test(key))
          .map((key) => ({
            key,
            label: nodeTitle(key),
            kind: 'work',
            stageKey: stage(key),
            laneKey: lane(key),
            executorSlot: lane(key),
            operationRef: ref(key),
            completionRef: 'platform.output-validated@1',
            inputBindings:
              key === 'advance'
                ? { ...subjects, proposal: input('review') }
                : subjects,
            outputPorts: { result: ref('result') },
          })),
        policy('risk', 'intake', 'assess', ['routine', 'decision']),
        {
          key: 'decision',
          label: nodeTitle('decision'),
          kind: 'human_gate',
          stageKey: 'intake',
          laneKey: 'owner',
          candidateRoleKey: 'owner',
          policyRef: ref('approval'),
          outcomes: ['approve', 'stop'],
          outcomeLabels: { approve: text('decisions.approve'), stop: text('decisions.stop') },
          inputBindings: { proposal: input('assess') },
          outputPorts: { decision: 'platform.human-decision@1' },
        },
        {
          key: 'entry',
          kind: 'router',
          stageKey: 'intake',
          label: nodeTitle('entry'),
          policyRef: ref('entry'),
          outcomes: ['initial', 'repair'],
          unmatched: 'block',
          inputBindings: subjects,
        },
        policy('review_route', 'implementation', 'review', [
          'pass',
          'revise',
          'limit',
        ]),
        {
          key: 'rework',
          kind: 'terminal',
          stageKey: 'implementation',
          label: nodeTitle('rework'),
          outcome: 'rework',
          disposition: 'await_new_subject',
        },
        {
          key: 'attention',
          label: nodeTitle('attention'),
          kind: 'human_gate',
          stageKey: 'implementation',
          laneKey: 'owner',
          policyRef: ref('limit'),
          candidateRoleKey: 'owner',
          outcomes: ['rescope', 'stop'],
          outcomeLabels: { rescope: limitChoices.rescope.en_US, stop: limitChoices.stop.en_US },
          inputBindings: { proposal: input('review') },
          outputPorts: { decision: 'platform.human-decision@1' },
        },
        ...[
          ['done', 'verify', nodeTitle('done')],
          ['stopped', 'intake', nodeTitle('stopped')],
          ['rescope', 'implementation', nodeTitle('rescope')],
        ].map(([key, stageKey, label]) => ({
          key,
          stageKey,
          label,
          kind: 'terminal',
          outcome: key,
        })),
      ],
      edges: [
        edge('entry', 'assess', 'initial'),
        edge('entry', 'develop', 'repair'),
        edge('assess', 'risk'),
        edge('risk', 'decision', 'decision'),
        edge('risk', 'develop', 'routine'),
        edge('decision', 'develop', 'approve'),
        edge('decision', 'stopped', 'stop'),
        edge('develop', 'review'),
        edge('review', 'review_route'),
        edge('review_route', 'checks', 'pass'),
        edge('review_route', 'advance', 'revise'),
        edge('advance', 'rework'),
        edge('review_route', 'attention', 'limit'),
        edge('attention', 'rescope', 'rescope'),
        edge('attention', 'stopped', 'stop'),
        edge('checks', 'merge'),
        edge('merge', 'release'),
        edge('release', 'verify'),
        edge('verify', 'done'),
      ],
      roundPolicy: {
        entryNodeKey: 'entry',
        maxRounds: maxReviewRounds,
        onRework: 'await_new_subject_then_next_round',
        onLimit: 'attention',
        newVersionWhileActive: 'supersede_round',
        terminalOutcomes: ['done', 'stopped', 'rescope', 'rework'],
      },
      failurePolicy: {
        requiredNodeFailure: 'block_and_attention',
        unknownExecution: 'inspect_without_replay',
      },
      presentation: {
        views: ['tasks', 'pipeline', 'agent_timeline'],
        evidenceTypes: [ref('result')],
      },
    },
    binding: {
      templateRef: ns + '.delivery@' + definitionVersion,
      executorBindings: {
        developer: {
          kind: 'assistant',
          roleKey: 'developer',
          selectionKey: developer,
        },
        reviewer: {
          kind: 'assistant',
          roleKey: 'reviewer',
          selectionKey: reviewer,
        },
        service: {
          kind: 'service',
          roleKey: 'service',
          selectionKey: ns + '.forge',
        },
      },
      roleBindings: {
        owner: {
          kind: 'human',
          selectionKey: 'requester',
          ...(owner ? { approval: { userIds: [owner] } } : {}),
        },
      },
      parameters: {},
      limits: {
        maxConcurrentExecutions: 1,
        maxTechnicalAttemptsPerNode: 3,
        runTimeoutMinutes: 1440,
      },
    },
  })
}
@Injectable()
@ProjectPipelineContributor(ns)
export class Contribution {
  readonly key = ns
  readonly configurations = [configuration()]
  readonly descriptors: ProjectPipelineExtensionDescriptor[] = [
    { kind: 'schema', ref: ref('subject') },
    { kind: 'schema', ref: ref('result') },
    {
      kind: 'subject',
      ref: ref('requirement'),
      outputSchemaRef: ref('subject'),
    },
    ...Object.entries({
      risk: ['routine', 'decision'],
      entry: ['initial', 'repair'],
      review_route: ['pass', 'revise', 'limit'],
      verdict: ['pass', 'revise'],
      approval: ['approve', 'stop'],
      limit: ['rescope', 'stop'],
    }).map(([k, outcomes]) => ({
      kind: 'policy' as const,
      ref: ref(k),
      outcomes,
    })),
    ...steps.map((s) => ({
      kind: 'operation' as const,
      ref: ref(s),
      effects:
        s === 'merge' || s === 'checks'
          ? ('external_write' as const)
          : ('isolated_write' as const),
      idempotency: 'keyed_receipt' as const,
      retry: 'after_confirmed_failure' as const,
      requiredCapabilities: [],
      inputs: {
        ...(s === 'advance'
          ? {
              proposal: {
                schemaRef: ref('result'),
                cardinality: 'one' as const,
              },
            }
          : {}),
        subject: { schemaRef: ref('subject'), cardinality: 'one' as const },
      },
      outputs: { result: ref('result') },
    })),
  ]
}
