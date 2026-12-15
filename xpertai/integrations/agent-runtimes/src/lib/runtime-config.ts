import { z } from 'zod/v3'
import { codexPresetsSchema } from './codex-computer.profiles.js'

/** Installation configuration composes provider-owned schemas. */
export const runtimeConfigSchema = z.object({ codexPresets: codexPresetsSchema }).strict()
export type RuntimeConfig = z.output<typeof runtimeConfigSchema>
