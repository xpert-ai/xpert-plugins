import { tool } from '@langchain/core/tools'
import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import type { z } from 'zod/v3'

export type MailAgentTool = NonNullable<AgentMiddleware['tools']>[number]

type MailAgentToolFactory = <TInput>(
  handler: (input: TInput) => Promise<unknown>,
  fields: {
    name: string
    description: string
    schema: z.ZodTypeAny
    verboseParsingErrors: true
  }
) => MailAgentTool

export const defineMailAgentTool = tool as unknown as MailAgentToolFactory
