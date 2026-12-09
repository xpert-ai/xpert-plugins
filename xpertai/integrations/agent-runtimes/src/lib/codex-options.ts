import { z } from 'zod/v3'

const model = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\u0000-\u001f\u007f]+$/u)
/** Codex provider wire configuration. Credentials, commands and permissions are not configurable here. */
export const codexRuntimeOptionsSchema = z
  .object({
    type: z.literal('codex'),
    version: z.literal(1),
    authentication: z.literal('native'),
    model: model.optional(),
    modelSize: z.enum(['small', 'medium', 'large']).optional(),
    modelSizeMap: z
      .object({ small: model.optional(), medium: model.optional(), large: model.optional() })
      .strict()
      .optional(),
    reasoningEffort: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,31}$/)
      .optional()
  })
  .strict()
  .refine((value) => !(value.model && value.modelSize), 'Choose a model or a model size')
export type CodexRuntimeOptions = z.output<typeof codexRuntimeOptionsSchema>
