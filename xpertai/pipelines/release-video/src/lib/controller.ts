import { BadRequestException, Body, Controller, Get, Inject, Param, Post, UnauthorizedException } from '@nestjs/common'
import { RequestContext, type ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { VideoService, startSchema } from './service.js'
@Controller('plugins/release-video/projects/:projectId/briefs')
export class VideoController {
  constructor(@Inject(VideoService) readonly service: Pick<VideoService, 'start' | 'get'>) {}
  private parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
    const parsed = schema.safeParse(input)
    if (!parsed.success)
      throw new BadRequestException({
        code: 'VIDEO_INVALID_REQUEST',
        issues: parsed.error.issues.map((issue) => ({ path: issue.path, message: issue.message }))
      })
    return parsed.data
  }
  private scope(projectId: string): ProjectPipelineContext {
    const userId = RequestContext.currentUserId(),
      tenantId = RequestContext.currentTenantId()
    if (!userId || !tenantId) throw new UnauthorizedException('Authenticated Project actor required')
    return {
      projectId: this.parse(z.string().uuid(), projectId),
      actor: { userId, tenantId, organizationId: RequestContext.getOrganizationId() }
    }
  }
  @Post()
  start(@Param('projectId') projectId: string, @Body() body: unknown) {
    return this.service.start(this.scope(projectId), this.parse(startSchema, body))
  }
  @Get(':briefId')
  get(@Param('projectId') projectId: string, @Param('briefId') briefId: string) {
    return this.service.get(this.scope(projectId), this.parse(z.string().uuid(), briefId))
  }
}
