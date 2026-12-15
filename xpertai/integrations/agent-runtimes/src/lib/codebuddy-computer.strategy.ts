import { runnerCompletion } from './runtime-completion.js'
import { Injectable } from '@nestjs/common'
import {
  AgentExecutionRunnerCapability,
  AgentRuntimeStrategy,
  type AgentRuntimeContext,
  type AgentRuntimeHandle,
  type AgentRuntimeStart,
  type IAgentRuntimeStrategy
} from '@xpert-ai/plugin-sdk'
import { RuntimeProfiles } from './managed-profiles.js'
import {
  inspectComputerJsonl,
  requireComputerProfile,
  startComputerJsonl,
  type ComputerJsonlAdapter
} from './computer-jsonl.js'
import { messageCompletion } from './message-completion.js'

const adapter: ComputerJsonlAdapter = {
  provider: 'codebuddy-computer',
  toolId: 'codebuddy',
  activityProtocol: 'codebuddy',
  completion: (value) => messageCompletion('CodeBuddy', value)
}

/** Structured receipt + exit code confirm execution, never the model's completion sentence. */
@Injectable()
@AgentRuntimeStrategy('codebuddy-computer')
export class CodeBuddyComputerRuntimeStrategy implements IAgentRuntimeStrategy {
  private readonly profiles = new RuntimeProfiles('codebuddy-computer', [
    {
      reference: 'managed-codebuddy-computer',
      version: '1',
      title: 'CodeBuddy',
      toolName: 'delegate_codebuddy',
      environment: 'computer',
      description: 'Delegate a coding task to CodeBuddy using an authorized host-managed backend.'
    }
  ])
  get managedProfiles() {
    return this.profiles.managedProfiles
  }
  readonly capabilities = {
    completionEvidence: 2 as const,
    idempotentCancellation: true,
    activity: { version: 1 as const, presentation: 'coding' as const },
    executionTools: [{ id: 'codebuddy', versions: ['2.161.1'], environments: ['computer' as const] }],
    recovery: 'session' as const,
    interactions: false,
    cancellation: true,
    background: true
  }
  start(request: AgentRuntimeStart, context: AgentRuntimeContext) {
    if (request.previous) return this.inspect(request.previous, context)
    return startComputerJsonl(request, context, this.profiles.profile(request, context))
  }
  inspect(handle: AgentRuntimeHandle, context: AgentRuntimeContext) {
    return inspectComputerJsonl(handle, context, this.profiles, adapter)
  }
  async cancel(handle: AgentRuntimeHandle, context: AgentRuntimeContext) {
    requireComputerProfile(handle, context, this.profiles, adapter)
    if (!handle.runner) throw new Error('CodeBuddy Computer receipt is unavailable')
    const result = await context.capabilities.require(AgentExecutionRunnerCapability).stop(handle.runner)
    const outcome = context.settlement?.status ?? 'cancelled'
    const controlEvidence = runnerCompletion(context, handle, outcome, result.completion)
    return {
      status: controlEvidence
        ? ('cancelled' as const)
        : result.state === 'stopping'
        ? ('cancelling' as const)
        : ('unknown' as const),
      handle,
      controlEvidence
    }
  }
}
