import { z } from 'zod/v3'
import { AgentExecutionRunnerCapability, type AgentRuntimeContext, type AgentRuntimeStart } from '@xpert-ai/plugin-sdk'
import { codexRuntimeOptionsSchema } from './codex-options.js'
import { RuntimeProfiles } from './managed-profiles.js'

export const CODEX_COMPUTER_PRESETS = 'agent-runtimes.codex-computer.presets'

const codexPresetSchema = z
  .object({
    reference: z
      .string()
      .regex(/^[a-z][a-z0-9._-]{0,99}$/)
      .refine((value) => !value.startsWith('managed-'), 'managed- is reserved for built-in presets'),
    version: z.string().min(1).max(100),
    title: z.string().trim().min(1).max(200),
    options: codexRuntimeOptionsSchema
  })
  .strict()

export const codexPresetsSchema = z
  .array(codexPresetSchema)
  .max(50)
  .default([])
  .refine(
    (items) => new Set(items.map((item) => item.reference)).size === items.length,
    'Preset references must be unique'
  )
export type CodexPresets = z.output<typeof codexPresetsSchema>

const nativePreset = {
  reference: 'managed-codex-native',
  version: '1',
  title: 'Codex (native account)',
  options: codexRuntimeOptionsSchema.parse({
    type: 'codex',
    version: 1,
    authentication: 'native',
    reasoningEffort: 'high'
  })
}

export function codexComputerProfiles(presets?: CodexPresets): RuntimeProfiles {
  return new RuntimeProfiles('codex-computer', [
    {
      reference: 'managed-codex-computer',
      version: '1',
      title: 'Codex',
      toolName: 'delegate_codex',
      environment: 'computer',
      description: 'Delegate a coding task to Codex using an authorized host-managed backend.'
    },
    ...[nativePreset, ...codexPresetsSchema.parse(presets)].map((preset) => ({
      reference: preset.reference,
      version: preset.version,
      title: preset.title,
      toolName: 'delegate_codex',
      environment: 'computer' as const,
      description: 'Delegate to Codex with a versioned native-account preset.',
      configuration: codexRuntimeOptionsSchema.parse(preset.options)
    }))
  ])
}

/** Validate the accepted snapshot, never substitute the latest preset's options. */
export function validateCodexComputerOptions(request: AgentRuntimeStart, context: AgentRuntimeContext): void {
  const options = request.target.configuration.providerOptions
  if (options === undefined) {
    if (request.target.reference !== 'managed-codex-computer')
      throw new Error('Codex preset requires its persisted provider options')
    return
  }
  const parsed = codexRuntimeOptionsSchema.parse(options)
  const runner = context.capabilities.require(AgentExecutionRunnerCapability)
  // The public SDK field is optional; old hosts must fail before issuing credentials or launching.
  const support = z
    .record(z.array(z.number().int().positive()))
    .safeParse('providerConfigurationVersions' in runner ? runner.providerConfigurationVersions : undefined)
  if (!support.success || !support.data[parsed.type]?.includes(parsed.version))
    throw new Error('Computer host does not support Codex provider configuration version 1')
}
