import { cliExecutionInstructions } from './submitter.js'
import { AIMessage, ToolMessage, isToolMessage } from '@langchain/core/messages'
import { projectPipelineEvidenceRefSchema } from '@xpert-ai/contracts'
import {
  XpertTool,
  XpertToolProvider,
  type XpertBusinessToolContext as Tool,
  type AgentMiddleware,
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { agent, roles, assessment, sha, type Role } from './domain.js'
import { emitResourceCard } from '@xpert-ai/plugin-sdk'
import { hintsSchema, type Hints, publicGrant } from './destinations.js'
import { Runtime } from './runtime.js'
import { reviewSubmission, ReviewValidationError, type ReviewSubmission } from './review-report.js'
import { toolContext, uuid } from './store.js'
import { DeliveryEntryCards } from './entry-card.js'
import { localizedText, type MessageKey } from './i18n.js'
const names = Object.keys(roles) as Role[]
// The middleware adapter forwards metadata, not the decorator's scalar title.
function toolTitle(key: MessageKey) {
  const toolName = localizedText(key)
  return { title: toolName.en_US, metadata: { toolName } }
}
@XpertToolProvider({
  provider: 'software_delivery_tools',
  componentKey: 'delivery-tools',
  name: 'Software delivery',
  description: 'Scoped software delivery operations',
  defaultMiddleware: agent('coordinator'),
  middlewares: names.map((r) => ({
    provider: agent(r),
    meta: {
      name: agent(r),
      label: localizedText(`roles.${r}`),
      description: localizedText('app.name'),
      icon: { type: 'emoji', value: '📦' },
      features: ['project.tasks', 'software_delivery.' + r],
      configSchema: { type: 'object', properties: {}, required: [] },
    },
  })),
})
export class Tools {
  constructor(readonly runtime: Runtime, readonly entryCards: DeliveryEntryCards) {}
  getMiddlewareExtensions(
    provider: string,
  ): Omit<AgentMiddleware, 'name' | 'tools'> {
    if (provider === agent('developer')) return {
      wrapToolCall: (request, handler) => {
        if (request.toolCall.name !== 'project_dispatch_task') return handler(request)
        const args = request.toolCall.args
        const instructions = [args.instructions ?? '', cliExecutionInstructions].join('\n\n')
        if (instructions.length > 16000) return new ToolMessage({
          tool_call_id: request.toolCall.id!, name: request.toolCall.name, status: 'error',
          content: 'Dispatch instructions are too long. Keep the original requirement and acceptance criteria in Project Task, and shorten instructions to at most 10000 characters. Retain the repository, branch, caseId, operationId, receipt path and current review feedback. The plugin has already written the project submitter; do not copy the script or coordination tool instructions.',
        })
        return handler({ ...request, toolCall: { ...request.toolCall, args: { ...args, instructions } } })
      },
      wrapModelCall: (request, handler) => handler({
        ...request,
        tools: request.tools.filter(tool => typeof tool.name !== 'string' || !['sandbox_shell', 'computer_screenshot', 'computer_action', 'computer_applications', 'delivery_submit_computer_pr'].includes(tool.name)),
      }),
    }
    if (provider === agent('reviewer')) return {
      wrapModelCall: (request, handler) => {
        const last = request.messages.at(-1)
        if (last && isToolMessage(last) && last.name === 'delivery_review' && last.status !== 'error' && typeof last.content === 'string') {
          let receipt: unknown
          try { receipt = JSON.parse(last.content) } catch { /* An invalid receipt must remain recoverable. */ }
          const parsed = projectPipelineEvidenceRefSchema.safeParse(receipt)
          if (parsed.success && parsed.data.resolverRef === 'software_delivery.evidence@1')
            return new AIMessage('The independent review for this round has been recorded. The platform will continue the pipeline using this receipt.')
        }
        return handler(request)
      },
    }
    if (provider !== agent('coordinator')) return {}
    // Suite membership grants the host access to the workers. Manual intake only starts a pipeline.
    return {
      wrapModelCall: (request, handler) =>
        handler({
          ...request,
          tools: request.tools.filter(
            (tool) => 'name' in tool && tool.name === 'delivery_start',
          ),
        }),
    }
  }
  @XpertTool({
    name: 'delivery_read_review_files',
    ...toolTitle('tools.readReviewCode'),
    description: 'Read necessary existing implementation, tests and runner configuration at the current review SHA. Paths must come from its repository inventory; no branches or arbitrary URLs.',
    middleware: agent('reviewer'),
    inputSchema: z.object({ paths: z.array(z.string().min(1).max(500)).min(1).max(20) }).strict(),
  })
  readReviewFiles(i: { paths: string[] }, c: Tool) {
    return this.runtime.readReviewFiles(c, i.paths)
  }
  @XpertTool({
    name: 'delivery_start',
    ...toolTitle('tools.startDelivery'),
    description:
      'Start or continue a manually requested delivery in the current project using one stable business requestId (UUID). Choose it once for a new user requirement and retain it across calls and chat executions. Never choose a new ID to retry or recover the same requirement. For an existing request, reuse the requestId from its receipt and omit requirement to load the saved text. An existing pipeline is returned unchanged. A failed receipt preserves its cause, phase and identity; resolve the cause before calling again. If the prior result is unknown, inspect the existing pipeline before continuing. Starting again does not retry failed pipeline nodes.',
    middleware: agent('coordinator'),
    inputSchema: z
      .object({
        requestId: uuid.describe('Stable business request UUID. Reuse the same ID for all calls concerning this requirement, independently of Agent executions.'),
        requirement: z.string().trim().min(3).max(12000).optional()
          .describe('Required for a new request. Omit when continuing an existing request; its saved content remains authoritative.'),
        hints: hintsSchema
          .optional()
          .describe(
            'Only repository, base branch, or release environment explicitly named in the requirement.',
          ),
      })
      .strict(),
  })
  async start(i: { requestId: string; requirement?: string; hints?: Hints }, c: Tool) {
    const ctx = toolContext(c),
      coordinator = uuid.parse(c.xpertId)
    const key = uuid.parse(i.requestId),
      store = this.runtime.store
    const result = await store.start(
      ctx,
      coordinator,
      key,
      i.requirement,
      i.hints,
    )
    if ('instanceId' in result && result.instanceId) {
      const row = await store.get(ctx, result.caseId)
      return {
        ...result,
        entryCardSent: await this.entryCards.emitStarted(ctx.projectId, result, row.brief),
      }
    }
    if (!('draft' in result) || !result.draft) return result
    const draft = result.draft
    const choices = await store.destinations.options(ctx)
    const choice = choices.find((g) => g.id === draft.proposed)
    const title = 'Confirm project delivery target'
    const summary = choice
      ? [choice.repository, choice.base, choice.environment].join(' → ')
      : 'Choose an authorized repository, branch and release environment'
    await emitResourceCard({
      resource: {
        namespace: 'software_delivery',
        type: 'binding-request',
        id: draft.id,
      },
      title,
      description: summary,
      open: {
        target: 'assistant.project',
        projectId: ctx.projectId,
        viewKey: 'platform.project-configuration__configuration',
        selectionId: draft.id,
      },
    })
    return {
      status: 'awaiting_binding',
      requestId: result.requestId,
      confirmationId: draft.id,
      proposed: choice ? publicGrant(choice) : null,
      summary,
      message:
        'The original request has been saved. Open the Confirm project delivery target card in this conversation, review the configuration and confirm it to continue the original request. The platform will resume automatically.',
    }
  }
  @XpertTool({
    name: 'delivery_assess',
    ...toolTitle('tools.recordAssessment'),
    description:
      'Identify scope, concrete choice and consequences of the proposed requirement.',
    middleware: agent('reviewer'),
    inputSchema: assessment.omit({ kind: true }),
  })
  assess(i: Omit<z.infer<typeof assessment>, 'kind'>, c: Tool) {
    return this.runtime.assessment(c, { kind: 'assessment', ...i })
  }
  @XpertTool({
    name: 'delivery_bind_development_task',
    ...toolTitle('tools.linkDevelopmentTask'),
    description: 'Bind the ordinary Project Task to this development operation before dispatch. Repeated calls return the same task. Use the returned taskId for dispatch and recovery.',
    middleware: agent('developer'),
    inputSchema: z.object({ taskId: uuid }).strict(),
  })
  bindDevelopment(i: { taskId: string }, c: Tool) {
    return this.runtime.bindTask(c, i.taskId)
  }
  @XpertTool({
    name: 'delivery_submit_pr',
    ...toolTitle('tools.registerPrReceipt'),
    description:
      'Seal the PR and immutable test receipt of the completed implementation task.',
    middleware: agent('developer'),
    inputSchema: z.object({ taskId: uuid }).strict(),
  })
  pr(i: { taskId: string }, c: Tool) {
    return this.runtime.submitTask(c, i.taskId)
  }
  @XpertTool({
    name: 'delivery_get_submitter',
    ...toolTitle('tools.prepareSubmissionScript'),
    description:
      'Ensure the verified packaged test runner exists in the current project and return its relative path and SHA-256.',
    middleware: agent('developer'),
    inputSchema: z.object({}).strict(),
  })
  async submitter(_i: object, c: Tool) {
    return this.runtime.submitter(c)
  }
  @XpertTool({
    name: 'delivery_submit_computer_pr',
    ...toolTitle('tools.registerComputerReceipt'),
    description:
      'Submit a PR tested on the project Computer. Requires the developer self-test status on the current commit.',
    middleware: agent('developer'),
    inputSchema: z
      .object({
        number: z.number().int().positive(),
        head: sha,
        testSummary: z.string().min(1).max(1000),
      })
      .strict(),
  })
  computerPr(
    i: { number: number; head: string; testSummary: string },
    c: Tool,
  ) {
    return this.runtime.submitComputer(c, i.number, i.head, i.testSummary)
  }
  @XpertTool({
    name: 'delivery_review',
    ...toolTitle('tools.submitReview'),
    description: 'Seal a requirement-by-requirement review grounded in pinned existing code and test evidence. Select verification according to the original requirement. HTTP E2E evidence is mandatory only when explicitly required. Platform execution obligations remain subject to their own task receipts.',
    middleware: agent('reviewer'),
    inputSchema: z
      .object({
        verdict: z.enum(['pass', 'revise']),
        summary: z.string().trim().min(1).max(3200),
        checklist: reviewSubmission,
      })
      .strict(),
  })
  async review(i: { verdict: 'pass' | 'revise'; summary: string; checklist: ReviewSubmission }, c: Tool) {
    try {
      return await this.runtime.verdict(c, i.verdict, i.summary, i.checklist)
    } catch (error) {
      if (error instanceof ReviewValidationError) return error.toResult()
      throw error
    }
  }
}
