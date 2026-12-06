import { RuntimeProfiles } from './managed-profiles.js'
import type { AgentRuntimeDeploymentSpec, AgentInvocationScope } from '@xpert-ai/plugin-sdk'
import { agentPrompt, ApprovalData } from './input.js'
import { outputDelivery, taskResult, appendReportText } from './task-result.js'
import { Injectable } from '@nestjs/common'
import {
  AgentRuntimeStrategy,
  type AgentJson,
  type AgentRuntimeContext,
  type AgentRuntimeHandle,
  type AgentRuntimeStart,
  type IAgentRuntimeStrategy
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod'
import { ProcessRuntime, type ProcessRun } from './process-runtime.js'
import type { WireMessage } from './jsonl-process.js'

const Thread = z.object({ thread: z.object({ id: z.string() }) })
const Turn = z.object({ turn: z.object({ id: z.string(), status: z.string().optional() }) })
const Delta = z.object({ delta: z.string() })
const Approval = z.object({
  threadId: z.string(),
  turnId: z.string(),
  itemId: z.string(),
  command: z.string().optional(),
  reason: z.string().nullish()
})

@Injectable()
@AgentRuntimeStrategy('codex')
export class CodexRuntimeStrategy implements IAgentRuntimeStrategy {
  private readonly runtimeProfiles = new RuntimeProfiles('codex', [
    {
      reference: 'managed-codex',
      version: '1',
      title: 'Codex (App Server)',
      toolName: 'delegate_codex_server',
      environment: 'process',
      description: 'Delegate a coding task to Codex (App Server) using an authorized host-managed backend.'
    }
  ])
  get managedProfiles() {
    return this.runtimeProfiles.managedProfiles
  }
  async resolveManagedDeployment(
    reference: string,
    _scope: Readonly<AgentInvocationScope>
  ): Promise<AgentRuntimeDeploymentSpec | undefined> {
    if (!this.managedProfiles.some((profile) => profile.reference === reference)) return undefined
    return {
      type: 'process',
      command: 'codex',
      args: ['app-server'],
      environment: { LANG: 'C.UTF-8' },
      timeoutMs: 600000
    }
  }
  readonly capabilities = {
    hostAffinity: 1 as const,
    completionEvidence: 2 as const,
    idempotentCancellation: true,
    recovery: 'none' as const,
    interactions: true,
    cancellation: true,
    background: true
  }
  constructor(private readonly processes: ProcessRuntime) {}

  async start(request: AgentRuntimeStart, context: AgentRuntimeContext) {
    if (request.previous) return this.inspect(request.previous, context)
    const profile = await this.processes.profile(request, context, this.runtimeProfiles)
    const run = await this.processes.launch(profile, context, (run, message) => this.event(run, message))
    run.delivery = outputDelivery(request.input.delivery)
    try {
      await run.process.request({ method: 'initialize', params: { clientInfo: { name: 'xpert', version: '1.0.0' } } })
      run.process.send({ method: 'initialized' })
      const response = await run.process.request({
        method: 'thread/start',
        params: {
          ...(profile.model ? { model: profile.model } : {}),
          sandbox: 'read-only',
          approvalPolicy: 'on-request'
        }
      })
      const { thread } = Thread.parse(response.result)
      run.observation.handle = {
        sessionId: thread.id,
        runId: context.invocationId,
        metadata: { ...run.observation.handle?.metadata, operationId: context.invocationId }
      }
      await context.checkpoint(run.observation)
      const turn = Turn.parse(
        (
          await run.process.request({
            method: 'turn/start',
            params: {
              threadId: thread.id,
              input: [{ type: 'text', text: agentPrompt(request.input) }]
            }
          })
        ).result
      ).turn
      if (run.observation.handle) run.observation.handle.runId = turn.id
      run.boundTurn = true
      if (run.pendingCompletion) {
        this.event(run, run.pendingCompletion)
        run.pendingCompletion = undefined
      }
      await context.checkpoint(run.observation)
      return run.observation
    } catch (error) {
      await this.processes.failedLaunch(run, error)
      throw error
    }
  }

  inspect(handle: AgentRuntimeHandle, context: AgentRuntimeContext) {
    return this.processes.inspect(handle, context, this.runtimeProfiles)
  }

  async cancel(handle: AgentRuntimeHandle, context: AgentRuntimeContext) {
    const run = this.processes.find(handle, context, this.runtimeProfiles)
    if (!run || run.exited) return this.inspect(handle, context)
    if (run.cancellationRequested) return run.observation
    run.cancellationRequested = true
    this.processes.publish(run, { status: 'cancelling' })
    try {
      await run.process.request({
        method: 'turn/interrupt',
        params: { threadId: handle.sessionId, turnId: handle.runId }
      })
    } finally {
      run.process.stop()
    }
    return run.observation
  }

  async respond(handle: AgentRuntimeHandle, interactionId: string, response: AgentJson, context: AgentRuntimeContext) {
    const run = this.processes.find(handle, context, this.runtimeProfiles)
    if (!run || String(run.pendingRequestId) !== interactionId) throw new Error('Codex approval is no longer pending')
    const decision = z.enum(['accept', 'decline', 'cancel']).parse(response)
    run.process.send({ id: run.pendingRequestId, result: { decision } })
    run.pendingRequestId = undefined
    this.processes.publish(run, { status: 'running', interaction: undefined })
    return run.observation
  }

  private event(run: ProcessRun, message: WireMessage) {
    if (message.method === 'item/agentMessage/delta') {
      run.text = appendReportText(run.text, Delta.parse(message.params).delta)
    } else if (message.method === 'turn/completed') {
      if (!run.boundTurn) {
        run.pendingCompletion = message
        return
      }
      const turn = Turn.parse(message.params).turn
      if (turn.id !== run.observation.handle?.runId) return
      const status = turn.status === 'completed' ? 'succeeded' : turn.status === 'interrupted' ? 'cancelled' : 'failed'
      this.processes.publish(run, {
        status,
        ...(status === 'succeeded' ? { result: taskResult(run.text, run.delivery) } : {})
      })
    } else if (message.id !== undefined && message.method?.endsWith('/requestApproval')) {
      const approval = Approval.safeParse(message.params)
      const details = ApprovalData.safeParse(message.params)
      if (!approval.success || !details.success || run.pendingRequestId !== undefined) {
        run.process.send({ id: message.id, result: { decision: 'decline' } })
        return
      }
      run.pendingRequestId = message.id
      this.processes.publish(run, {
        status: 'waiting',
        interaction: {
          id: String(message.id),
          kind: 'approval',
          data: details.data,
          prompt: approval.data.reason || approval.data.command || 'Approve this Codex operation?'
        }
      })
    } else if (message.id !== undefined && message.method) {
      run.process.send({ id: message.id, error: { code: -32601, message: 'Unsupported interactive request' } })
    }
  }
}
