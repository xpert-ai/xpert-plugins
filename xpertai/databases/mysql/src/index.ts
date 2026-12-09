import { readFileSync } from 'node:fs'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import { z } from 'zod'
import { MySQLPlugin } from './lib/mysql.module.js'
import { SvgIcon } from './lib/types.js'

const packageMetadata = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
) as { name: string; version: string; xpert: { plugin: { level: 'system'; artifactNamespace: string } } }
z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  xpert: z.object({ plugin: z.object({
    level: z.literal('system'),
    artifactNamespace: z.string().regex(/^[a-z0-9_]+$/)
  }) })
}).parse(packageMetadata)
const ConfigSchema = z.object({})

const plugin: XpertPlugin<z.infer<typeof ConfigSchema>> = {
  meta: {
    name: packageMetadata.name,
    version: packageMetadata.version,
    level: packageMetadata.xpert.plugin.level,
    artifactNamespace: packageMetadata.xpert.plugin.artifactNamespace,
    category: 'database',
    icon: {
      type: 'svg',
      value: SvgIcon
    },
    displayName: 'MySQL Data Source',
    description:
      'Provide MySQL database connectivity and querying capabilities',
    keywords: ['mysql', 'database', 'datasource'],
    author: 'XpertAI Team'
  },
  config: {
    schema: ConfigSchema
  },
  register(ctx) {
    ctx.logger.log('register mysql data source plugin')
    return {
      module: MySQLPlugin,
      global: true
    }
  },
  async onStart(ctx) {
    ctx.logger.log('mysql data source plugin started')
  },
  async onStop(ctx) {
    ctx.logger.log('mysql data source plugin stopped')
  }
}

export {
  MYSQL_TYPE,
  MySQLRunner
} from './lib/mysql.js'
export type { MysqlAdapterOptions } from './lib/mysql.js'
export { MySQLPlugin } from './lib/mysql.module.js'
export { MySQLDataSourceStrategy } from './lib/mysql.strategy.js'

export default plugin

export { createDorisConnection, DorisWorkbenchAdapter } from './doris.js'
export type { DorisAdapterOptions } from './doris.js'
