import {
  managedAgentRuntimeSchema,
  AgentRuntimeDeploymentCapability,
  type AgentRuntimeDeployment,
  type AgentRuntimeContext,
  type AgentRuntimeHandle,
  type AgentRuntimeStart,
  type ManagedAgentRuntimeProfile
} from '@xpert-ai/plugin-sdk'
import { agentPrompt } from './input.js'

export interface RuntimeProfile {
  id: string
  provider: string
  version: string
  executionEnvironment: ManagedAgentRuntimeProfile['environment']
  deploymentRevision?: string
}

/** Provider-owned declarations; the host authorizes and snapshots them into a binding. */
export class RuntimeProfiles {
  private readonly definitions: ManagedAgentRuntimeProfile[]

  constructor(readonly provider: string, definitions: readonly ManagedAgentRuntimeProfile[]) {
    this.definitions = structuredClone([...definitions])
  }

  get managedProfiles(): ManagedAgentRuntimeProfile[] {
    return structuredClone(this.definitions)
  }

  private resolve(reference: unknown, marker: unknown, workspaceId?: string): RuntimeProfile | undefined {
    const parsed = managedAgentRuntimeSchema.safeParse(marker)
    const preset = this.definitions.find((item) => item.reference === reference)
    if (!workspaceId || !parsed.success || !preset) return undefined
    return {
      id: preset.reference,
      provider: this.provider,
      version: parsed.data.version,
      executionEnvironment: preset.environment
    }
  }

  receiptProfile(handle: AgentRuntimeHandle, context: AgentRuntimeContext) {
    if (handle.metadata?.workspaceId !== context.scope.workspaceId) return undefined
    const profile = this.resolve(
      handle.metadata?.profileId,
      handle.metadata?.managedRuntime,
      context.scope.workspaceId
    )
    return profile
      ? {
          ...profile,
          ...(typeof handle.metadata?.deploymentRevision === 'string'
            ? { deploymentRevision: handle.metadata.deploymentRevision }
            : {})
        }
      : undefined
  }

  profile(request: AgentRuntimeStart, context: AgentRuntimeContext) {
    const profile = this.resolve(
      request.target.reference,
      request.target.configuration.managedRuntime,
      context.scope.workspaceId
    )
    const environment = request.target.configuration.executionEnvironment
    if (
      !profile ||
      request.target.provider !== this.provider ||
      request.target.configuration.profileVersion !== profile.version ||
      !environment ||
      typeof environment !== 'object' ||
      Array.isArray(environment) ||
      environment.type !== profile.executionEnvironment
    )
      throw new Error('Managed runtime profile is unavailable')
    agentPrompt(request.input)
    if (request.input.files?.length) throw new Error('This runtime has no file materialization adapter')
    return {
      ...profile,
      ...(typeof request.target.configuration.deploymentRevision === 'string'
        ? { deploymentRevision: request.target.configuration.deploymentRevision }
        : {})
    }
  }

  async deployment(profile: RuntimeProfile, context: AgentRuntimeContext): Promise<AgentRuntimeDeployment> {
    const deployment = await context.capabilities.require(AgentRuntimeDeploymentCapability).resolve()
    if (
      profile.executionEnvironment === 'computer' ||
      deployment.provider !== profile.provider ||
      deployment.type !== profile.executionEnvironment ||
      deployment.revision !== profile.deploymentRevision
    )
      throw new Error('Managed runtime deployment is unavailable or changed')
    return deployment
  }
}
