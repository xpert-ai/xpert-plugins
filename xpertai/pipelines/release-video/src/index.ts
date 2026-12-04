import 'reflect-metadata'
import { createRequire } from 'node:module'
import { TypeOrmModule } from '@nestjs/typeorm'
import { z } from 'zod/v3'
import { XpertServerPlugin, type XpertPlugin } from '@xpert-ai/plugin-sdk'
import { VideoBrief, VideoWork } from './lib/entities.js'
import { VideoStore } from './lib/store.js'
import { VideoEvidence } from './lib/evidence.js'
import { VideoService } from './lib/service.js'
import { VideoMiddleware } from './lib/middleware.js'
import { VideoDelivery } from './lib/delivery.js'
import { VideoDeliveryView } from './lib/delivery-view.js'
import { VideoRequirements } from './lib/requirements.js'
import { VideoRequirementsMiddleware } from './lib/requirements-middleware.js'
import { VideoRequirementsController } from './lib/requirements-controller.js'
import { VideoRequirementsView } from './lib/requirements-view.js'
import { VideoController } from './lib/controller.js'
import { VideoPipelineContribution } from './lib/pipeline.js'
import { adapters } from './lib/adapters.js'
import { releaseVideoTemplates } from './lib/template.js'
import { FEATURE, PROVIDER, label } from './lib/constants.js'
const manifest = z
  .object({
    name: z.string(),
    version: z.string(),
    description: z.string(),
    xpert: z.object({ plugin: z.object({ level: z.literal('system'), artifactNamespace: z.string() }) })
  })
  .parse(createRequire(import.meta.url)('../package.json'))
const entities = [VideoBrief, VideoWork]
@XpertServerPlugin({
  imports: [TypeOrmModule.forFeature(entities)],
  entities,
  controllers: [VideoController, VideoRequirementsController],
  providers: [
    VideoStore,
    VideoEvidence,
    VideoService,
    VideoRequirements,
    VideoRequirementsMiddleware,
    VideoRequirementsView,
    VideoDelivery,
    VideoDeliveryView,
    VideoMiddleware,
    VideoPipelineContribution,
    ...adapters
  ]
})
export class ReleaseVideoModule {}
const configSchema = z.object({}).strict()
const plugin: XpertPlugin<z.input<typeof configSchema>> = {
  meta: {
    name: manifest.name,
    version: manifest.version,
    level: manifest.xpert.plugin.level,
    artifactNamespace: manifest.xpert.plugin.artifactNamespace,
    author: 'XpertAI',
    category: 'middleware',
    displayName: label('Repository release video', '仓库更新宣传视频'),
    description: label(
      manifest.description,
      '从主题和固定提交范围，经调研与文案，使用云电脑 Codex CLI 与 Remotion 制作可验收的视频。'
    ),
    targetApps: ['xpert'],
    targetAppMeta: {
      xpert: {
        types: ['business-app', 'assistant-tool'],
        capabilities: [FEATURE],
        runtime: { middlewareProviders: [PROVIDER] },
        marketplace: {
          category: 'developer-tools',
          contents: [
            ...releaseVideoTemplates.map((template) => ({
              type: 'assistant-template' as const,
              name: template.key,
              displayName: template.title,
              description: template.description
            })),
            {
              type: 'skill',
              name: 'release-video',
              displayName: label('Release video', '仓库更新宣传视频'),
              description: label(
                'Cloud Codex and Remotion video production and inspection.',
                '云电脑 Codex 与 Remotion 视频制作及检测。'
              )
            },
            {
              type: 'app',
              name: 'release-video',
              displayName: label('Release video projects', '宣传视频项目'),
              projectTypes: [
                {
                  key: 'release_video',
                  title: label('Release video project', '宣传视频项目'),
                  binding: { kind: 'project' }
                }
              ]
            }
          ]
        }
      }
    }
  },
  config: { schema: configSchema, defaults: {} },
  templates: releaseVideoTemplates,
  register() {
    return { module: ReleaseVideoModule, global: true }
  }
}
export default plugin
