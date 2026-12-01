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
import { agent, roles, label, assessment, sha, type Role } from './domain.js'
import { emitResourceCard } from '@xpert-ai/plugin-sdk'
import { hintsSchema, type Hints, publicGrant } from './destinations.js'
import { Runtime } from './runtime.js'
import { reviewChecklist, type ReviewChecklist } from './review-report.js'
import { toolContext, uuid } from './store.js'
import { DeliveryEntryCards } from './entry-card.js'
const names = Object.keys(roles) as Role[]
@XpertToolProvider({
  provider: 'software_delivery_tools',
  componentKey: 'delivery-tools',
  name: '软件交付',
  description: 'Scoped software delivery operations',
  defaultMiddleware: agent('coordinator'),
  middlewares: names.map((r) => ({
    provider: agent(r),
    meta: {
      name: agent(r),
      label: label(r, roles[r]),
      description: label('Software delivery', roles[r]),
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
          content: '派发说明过长。原需求和验收条件保留在 Project Task，instructions 请缩短到 10000 字符以内；保留仓库、分支、caseId、operationId、回执路径与本轮意见。插件已写入项目提交器，无需复制脚本或协调工具说明。',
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
            return new AIMessage('本轮独立审查意见已记录，平台将按该回执继续流程。')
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
    title: '读取固定提交的审查代码',
    description: 'Read necessary existing implementation, tests and runner configuration at the current review SHA. Paths must come from its repository inventory; no branches or arbitrary URLs.',
    middleware: agent('reviewer'),
    inputSchema: z.object({ paths: z.array(z.string().min(1).max(500)).min(1).max(20) }).strict(),
  })
  readReviewFiles(i: { paths: string[] }, c: Tool) {
    return this.runtime.readReviewFiles(c, i.paths)
  }
  @XpertTool({
    name: 'delivery_start',
    title: '发起需求',
    description:
      'Start a manually requested delivery in the current project. Use once for the user request.',
    middleware: agent('coordinator'),
    inputSchema: z
      .object({
        requirement: z.string().trim().min(3).max(12000),
        hints: hintsSchema
          .optional()
          .describe(
            'Only repository, base branch, or release environment explicitly named in the requirement.',
          ),
      })
      .strict(),
  })
  async start(i: { requirement: string; hints?: Hints }, c: Tool) {
    const ctx = toolContext(c),
      coordinator = uuid.parse(c.xpertId)
    const key = uuid.parse(c.executionId),
      store = this.runtime.store
    const result = await store.start(
      ctx,
      coordinator,
      key,
      i.requirement,
      i.hints,
    )
    if ('instanceId' in result && result.instanceId) return {
      ...result,
      entryCardSent: await this.entryCards.emitStarted(ctx.projectId, result, i.requirement),
    }
    if (!('draft' in result) || !result.draft) return result
    const draft = result.draft
    const choices = await store.destinations.options(ctx)
    const choice = choices.find((g) => g.id === draft.proposed)
    const title = '确认项目交付目标'
    const summary = choice
      ? [choice.repository, choice.base, choice.environment].join(' → ')
      : '选择已授权的仓库、分支和发布环境'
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
      requestId: draft.id,
      proposed: choice ? publicGrant(choice) : null,
      summary,
      message:
        '原需求已保存。打开会话中的「确认项目交付目标」卡片，核对后点击「确认配置并继续原需求」。平台会自动继续。',
    }
  }
  @XpertTool({
    name: 'delivery_assess',
    title: '记录风险判断',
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
    title: '登记开发任务',
    description: 'Bind the ordinary Project Task to this development operation before dispatch. Repeated calls return the same task. Use the returned taskId for dispatch and recovery.',
    middleware: agent('developer'),
    inputSchema: z.object({ taskId: uuid }).strict(),
  })
  bindDevelopment(i: { taskId: string }, c: Tool) {
    return this.runtime.bindTask(c, i.taskId)
  }
  @XpertTool({
    name: 'delivery_submit_pr',
    title: '提交已测试的 PR',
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
    title: '获取 Computer 提交脚本',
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
    title: '提交 Computer 自测和 PR',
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
    title: '提交独立审查',
    description: 'Seal a requirement-by-requirement review grounded in pinned existing code and test evidence. Select verification according to the original requirement. HTTP E2E evidence is mandatory only when explicitly required. Platform execution obligations remain subject to their own task receipts.',
    middleware: agent('reviewer'),
    inputSchema: z
      .object({
        verdict: z.enum(['pass', 'revise']),
        summary: z.string().trim().min(1).max(3200),
        checklist: reviewChecklist,
      })
      .strict(),
  })
  review(i: { verdict: 'pass' | 'revise'; summary: string; checklist: ReviewChecklist }, c: Tool) {
    return this.runtime.verdict(c, i.verdict, i.summary, i.checklist)
  }
}
