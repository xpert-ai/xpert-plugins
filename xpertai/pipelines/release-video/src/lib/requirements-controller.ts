import { BadRequestException, Body, Controller, Param, Post, UnauthorizedException } from '@nestjs/common'
import { RequestContext, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { VideoRequirements, saveRequirementsSchema } from './requirements.js'
import { requirementsSourceSchema } from './requirements-schema.js'
@Controller('plugins/release-video/projects/:projectId/requirements')
export class VideoRequirementsController {
  constructor(readonly requirements: VideoRequirements) {}
  private scope(projectId: string): ProjectPipelineContext {
    const userId = RequestContext.currentUserId(), tenantId = RequestContext.currentTenantId()
    if (!userId || !tenantId) throw new UnauthorizedException('Authenticated Project actor required')
    return { projectId: this.parse(z.string().uuid(), projectId), actor: { tenantId, userId, organizationId: RequestContext.getOrganizationId() } }
  }
  private parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
    const result = schema.safeParse(input)
    if (!result.success) throw new BadRequestException({ code: 'VIDEO_INVALID_REQUEST', issues: result.error.issues.map(({ path, message }) => ({ path, message })) })
    return result.data
  }
  @Post('read')
  read(@Param('projectId') projectId: string, @Body() body: unknown) {
    const c = this.scope(projectId)
    return this.requirements.inspect(c, this.parse(z.object({ source: requirementsSourceSchema }).strict(), body).source)
  }
  @Post('save')
  save(@Param('projectId') projectId: string, @Body() body: unknown) {
    const c = this.scope(projectId)
    return this.requirements.save(c, this.parse(saveRequirementsSchema, body))
  }
}
