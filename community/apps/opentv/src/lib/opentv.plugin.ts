import { TypeOrmModule } from '@nestjs/typeorm'
import { XpertServerPlugin } from '@xpert-ai/plugin-sdk'
import { OpenTvActionLog } from './entities/opentv-action-log.entity.js'
import { OpenTvAsset } from './entities/opentv-asset.entity.js'
import { OpenTvCanvas } from './entities/opentv-canvas.entity.js'
import { OpenTvJob } from './entities/opentv-job.entity.js'
import { OpenTvProject } from './entities/opentv-project.entity.js'
import { OpenTvService } from './opentv.service.js'
import { OpenTvToolProvider } from './opentv.tool.provider.js'
import { OpenTvViewProvider } from './opentv.view.provider.js'

export const OPENTV_ENTITIES = [OpenTvProject, OpenTvCanvas, OpenTvAsset, OpenTvJob, OpenTvActionLog]

@XpertServerPlugin({
  imports: [TypeOrmModule.forFeature(OPENTV_ENTITIES)],
  entities: OPENTV_ENTITIES,
  providers: [OpenTvService, OpenTvToolProvider, OpenTvViewProvider],
  exports: [OpenTvService]
})
export class OpenTvPlugin {}
