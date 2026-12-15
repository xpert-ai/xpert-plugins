import { RuntimeProfiles } from './managed-profiles.js'
import type { AgentRuntimeDeploymentSpec, AgentInvocationScope } from '@xpert-ai/plugin-sdk'
import { agentPrompt } from './input.js'
import { outputDelivery, taskResult, appendReportText } from './task-result.js'
import { Injectable } from '@nestjs/common'
import {
  AgentRuntimeStrategy,
  type AgentRuntimeContext,
  type AgentRuntimeHandle,
  type AgentRuntimeStart,
  type IAgentRuntimeStrategy
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod'
import { ProcessRuntime, type ProcessRun } from './process-runtime.js'
import type { WireMessage } from './jsonl-process.js'

const Message = z.object({
  message: z
    .object({
      role: z.string(),
      content: z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()),
      stopReason: z.string().optional()
    })
    .passthrough()
})

@Injectable()
@AgentRuntimeStrategy('pi')
export class PiRuntimeStrategy implements IAgentRuntimeStrategy {
  private readonly runtimeProfiles = new RuntimeProfiles('pi', [
    {
      reference: 'managed-pi',
      version: '1',
      title: 'Pi',
      toolName: 'delegate_pi',
      environment: 'process',
      description: 'Delegate a coding task to Pi using an authorized host-managed backend.'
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
      command: 'pi',
      args: ['--mode', 'rpc'],
      environment: { LANG: 'C.UTF-8' },
      timeoutMs: 600000
    }
  }
  readonly capabilities = {
    hostAffinity: 1 as const,
    completionEvidence: 2 as const,
    idempotentCancellation: true,
    recovery: 'none' as const,
    interactions: false,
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
      await run.process.request({ type: 'prompt', message: agentPrompt(request.input) })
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
      await run.process.request({ type: 'abort' })
    } finally {
      run.process.stop()
    }
    return run.observation
  }

  private event(run: ProcessRun, event: WireMessage) {
    if (event.type === 'message_end') {
      const parsed = Message.safeParse(event)
      if (parsed.success && parsed.data.message.role === 'assistant') {
        run.text = appendReportText('', parsed.data.message.content
          .filter((part) => part.type === 'text')
          .map((part) => part.text ?? '')
          .join('')
          )
        run.lastStopReason = parsed.data.message.stopReason
      }
    } else if (event.type === 'agent_settled') {
      // agent_end can precede automatic retries; only settled is a terminal receipt.
      this.processes.publish(
        run,
        run.cancellationRequested
          ? { status: 'cancelled' }
          : run.lastStopReason === 'error'
          ? { status: 'failed' }
          : { status: 'succeeded', result: taskResult(run.text, run.delivery) }
      )
    } else if (event.type === 'extension_ui_request') {
      this.processes.publish(run, {
        status: 'failed',
        error: 'Pi extension UI requests are not supported by this profile'
      })
    }
  }
}
