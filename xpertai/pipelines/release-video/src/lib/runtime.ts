import { z } from 'zod/v3'
import type { AgentInvocationApi } from '@xpert-ai/plugin-sdk'

export const videoRuntimeOptionsSchema = z
  .object({
    runtime: z
      .object({
        provider: z.literal('codex-computer'),
        reference: z.string().min(1).max(200)
      })
      .strict()
      .default({ provider: 'codex-computer', reference: 'managed-codex-native' })
  })
  .strict()
export type VideoRuntimeOptions = z.input<typeof videoRuntimeOptionsSchema>

/** Resolve the template's provider preset through the host authorization boundary; never start work here. */
export async function resolveVideoRuntime(
  options: VideoRuntimeOptions,
  api: Pick<AgentInvocationApi, 'resolveManaged'>
) {
  const { runtime } = videoRuntimeOptionsSchema.parse(options)
  if (!api.resolveManaged) throw new Error('The host does not support managed runtime presets')
  const target = await api.resolveManaged(runtime)
  return {
    bindingId: target.bindingId,
    provider: target.provider,
    reference: target.reference,
    revision: target.revision
  }
}
