import { resolveVideoRuntime, videoRuntimeOptionsSchema, type VideoRuntimeOptions } from './runtime.js'
import { Injectable } from '@nestjs/common'
import { tool } from '@langchain/core/tools'
import { z } from 'zod/v3'
import {
  AgentInvocationRuntimeCapability,
  AgentMiddlewareStrategy,
  type IAgentMiddlewareStrategy,
  type IAgentMiddlewareContext,
  type AgentMiddleware,
  type ProjectPipelineContext
} from '@xpert-ai/plugin-sdk'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { VideoService, documentStartSchema } from './service.js'
import { VideoEvidence } from './evidence.js'
import { VideoDelivery } from './delivery.js'
import { conflict } from './store.js'
import { PROVIDER, FEATURE, label } from './constants.js'
@Injectable()
@AgentMiddlewareStrategy(PROVIDER)
export class VideoMiddleware implements IAgentMiddlewareStrategy<VideoRuntimeOptions> {
  constructor(readonly service: VideoService, readonly evidence: VideoEvidence, readonly delivery: VideoDelivery) {}
  getToolNames() {
    return ['release_video_start', 'release_video_context', 'release_video_submit']
  }
  readonly meta: TAgentMiddlewareMeta = {
    name: PROVIDER,
    label: label('Release video pipeline', '仓库更新视频流水线'),
    features: [FEATURE],
    description: label(
      'Research and produce reviewed cloud Codex/Remotion videos.',
      '调研仓库更新，并由云电脑 Codex/Remotion 制作与验收视频。'
    ),
    configSchema: {
      type: 'object',
      properties: {
        runtime: {
          type: 'object',
          properties: {
            provider: { type: 'string', const: 'codex-computer' },
            reference: { type: 'string', default: 'managed-codex-native' }
          },
          required: ['provider', 'reference'],
          additionalProperties: false
        }
      },
      additionalProperties: false
    }
  }
  createMiddleware(options: VideoRuntimeOptions, context: IAgentMiddlewareContext): AgentMiddleware {
    const settings = videoRuntimeOptionsSchema.parse(options ?? {})
    const scope = (): ProjectPipelineContext => {
      if (!context.projectId || !context.conversationId || !context.xpertId)
        throw conflict('VIDEO_PROJECT_CONVERSATION_REQUIRED')
      return {
        projectId: context.projectId,
        actor: { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }
      }
    }
    const operation = z.object({ operationId: z.string().uuid() }).strict()
    return {
      name: PROVIDER,
      tools: [
        tool(async (input) => JSON.stringify(await this.service.start(scope(), input)), {
          name: 'release_video_start',
          schema: documentStartSchema,
          verboseParsingErrors: true,
          description:
            'Start a native Release Video Pipeline from an inspected requirements document (source and SHA-256) and an existing Project pipeline binding. The server reads specifications from the document and pins it with declared materials; never transcribe a second brief. Reuse requestId with the same reference for recovery, even if the editable file later changes. Returns finish_coordination_turn: report identifiers and finish; the separate stage conversation owns tasks. Produces Project artifacts without external publication.',
          metadata: { toolName: label('Start video pipeline', '启动视频流水线') }
        }),
        tool(
          async (input) => {
            const stage = await this.service.context(scope(), context.conversationId!, input.operationId)
            const api = context.runtime.capabilities?.require(AgentInvocationRuntimeCapability)
            if (!api) throw conflict('VIDEO_RUNTIME_PRESETS_UNAVAILABLE')
            const runtime = await resolveVideoRuntime(settings, api)
            return JSON.stringify({ ...stage, runtime })
          },
          {
            name: 'release_video_context',
            schema: operation,
            verboseParsingErrors: true,
            description:
              'Read the assigned stage, exact work identity, brief, previous immutable evidence and cloud Project paths for context/schema/skill. Use these paths in the delegated Codex task. Returns the authorized runtime.bindingId selected by the template provider preset for implementation and review. Does not execute cloud work.',
            metadata: { toolName: label('Read video stage', '读取视频阶段') }
          }
        ),
        tool(
          async (input, config) => {
            const submitted = await this.evidence.submit(
              scope(),
              context.conversationId!,
              input.operationId,
              input.taskId,
              input.manifestArtifactId
            )
            const delivery = await this.delivery.emitAfterSubmit(scope(), input.operationId, config)
            return JSON.stringify({ ...submitted, delivery })
          },
          {
            name: 'release_video_submit',
            schema: operation
              .extend({ taskId: z.string().uuid(), manifestArtifactId: z.string().uuid().optional() })
              .strict(),
            verboseParsingErrors: true,
            description:
              'Seal immutable stage-result.json and all its files from a formally accepted Project summary task with independent execution review. Work, conversation, scope, upstream digests and file bytes must match. Only submitted=true confirms stage evidence. A passing final review emits an accepted-video resource card for playback and download. Repeating the same sealed submission safely re-emits its card without rerendering. If delivery.status=unavailable, preserve submission and report that card delivery needs retry. This tool never accepts tasks or starts review.',
            metadata: { toolName: label('Submit video stage', '提交视频阶段') }
          }
        )
      ]
    }
  }
}
