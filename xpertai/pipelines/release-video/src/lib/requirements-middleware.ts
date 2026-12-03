import { Injectable } from '@nestjs/common'
import { tool } from '@langchain/core/tools'
import { z } from 'zod/v3'
import { AgentMiddlewareStrategy, emitResourceCard, type AgentMiddleware, type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { VideoRequirements, saveRequirementsSchema } from './requirements.js'
import { requirementsSourceSchema } from './requirements-schema.js'
import { conflict } from './store.js'
import { label, FEATURE } from './constants.js'
import { requirementsCard } from './requirements-view.js'

export const REQUIREMENTS_PROVIDER = 'ReleaseVideoRequirementsMiddleware'
@Injectable()
@AgentMiddlewareStrategy(REQUIREMENTS_PROVIDER)
export class VideoRequirementsMiddleware implements IAgentMiddlewareStrategy {
  constructor(readonly requirements: VideoRequirements) {}
  readonly meta: IAgentMiddlewareStrategy['meta'] = { name: REQUIREMENTS_PROVIDER, label: label('Video requirements files', '视频需求文件'), features: [FEATURE],
    configSchema: { type: 'object', properties: {}, additionalProperties: false } }
  getToolNames() { return ['release_video_read_requirements', 'release_video_save_requirements'] }
  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): AgentMiddleware {
    const scope = (): ProjectPipelineContext => {
      if (!context.projectId) throw conflict('VIDEO_PROJECT_REQUIRED')
      return { projectId: context.projectId, actor: { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId } }
    }
    return { name: REQUIREMENTS_PROVIDER, tools: [
      tool(async ({ source }) => JSON.stringify(await this.requirements.inspect(scope(), source)), {
        name: 'release_video_read_requirements', schema: z.object({ source: requirementsSourceSchema }).strict(),
        description: 'Read a Project Markdown file or exact ContentDocument revision, returning original text, its SHA-256, parsed specifications, mandatory checks and readiness issues. Does not start production. Use RequestUserInput for missing user decisions, then update the document. Use its exact source and sha256 with release_video_start once ready.',
        metadata: { toolName: label('Read video requirements', '读取视频需求') }
      }),
      tool(async (input, config) => {
        const c = scope(), result = await this.requirements.save(c, input)
        // File persistence is complete. A presentation failure cannot undo it.
        let delivery: 'emitted' | 'unavailable' = 'emitted'
        try { await emitResourceCard(requirementsCard(c.projectId, result.source.path), config) }
        catch { delivery = 'unavailable' }
        return JSON.stringify({ ...result, delivery })
      }, {
        name: 'release_video_save_requirements', schema: saveRequirementsSchema,
        description: 'Create or update a user-facing Markdown requirements file under video-briefs/. Use the bundled requirements template. expectedHash=null creates a new file; updates require the last read SHA-256 and reject concurrent edits. Saves incomplete drafts too, without starting work. Never overwrite files owned by a collaborative editor: edit those through its document tools. After saving, read and validate the file before starting production.',
        metadata: { toolName: label('Save video requirements', '保存视频需求') }
      })
    ] }
  }
}
