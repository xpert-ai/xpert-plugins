import { localizedText } from './i18n.js'
import { DeliveryConfiguration } from './project-configuration.js'
import 'reflect-metadata'
import { TypeOrmModule } from '@nestjs/typeorm'
import { XpertServerPlugin, type XpertPlugin } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  pkg,
  config,
  CONFIG,
  roles,
  agent,
  type Role,
} from './domain.js'
import { templates, app } from './catalog.js'
import {
  Requirement,
  Work,
  Notice,
  RepositoryGrant,
  ProjectDestination,
  BindingRequest,
  AcceptanceReturn,
} from './entities.js'
import { AcceptanceReturns } from './acceptance-return.js'
import { Contribution } from './pipeline.js'
import { Destinations } from './destinations.js'
import { Store } from './store.js'
import { Runtime } from './runtime.js'
import { adapters } from './adapters.js'
import { Tools } from './tools.js'
import { Decisions } from './decisions.js'
import { ConfigurationViews } from './configuration-view.js'
import { Results } from './view.js'
import { DeliveryEntryCards } from './entry-card.js'
const entities = [
  Requirement,
  Work,
  Notice,
  RepositoryGrant,
  ProjectDestination,
  BindingRequest,
  AcceptanceReturn,
]
@XpertServerPlugin({
  imports: [TypeOrmModule.forFeature(entities)],
  entities,
  providers: [
    Destinations,
    DeliveryConfiguration,
    Store,
    AcceptanceReturns,
    Runtime,
    Contribution,
    ...adapters,
    Tools,
    DeliveryEntryCards,
    Decisions,
    Results,
    ConfigurationViews,
  ],
})
class SoftwareDeliveryModule {}
const plugin: XpertPlugin<z.input<typeof config>> = {
  meta: {
    name: pkg.name,
    version: pkg.version,
    ...pkg.xpert.plugin,
    category: 'middleware',
    author: 'Community',
    displayName: localizedText('app.name'),
    description: localizedText('app.description'),
    targetApps: ['xpert'],
    targetAppMeta: {
      xpert: {
        types: ['business-app', 'workbench-view', 'assistant-template'],
        capabilities: ['project.tasks', 'software_delivery.coordinator'],
        marketplace: { category: 'developer-tools', contents: [app] },
        runtime: {
          middlewareProviders: (Object.keys(roles) as Role[]).map(agent),
          viewProviders: [
            'software_delivery.views',
            'software_delivery.configuration',
          ],
        },
      },
    },
  },
  config: { schema: config, defaults: { targets: [] } },
  templates,
  register(ctx) {
    return {
      module: SoftwareDeliveryModule,
      global: true,
      providers: [
        {
          provide: CONFIG,
          useValue: async () =>
            config.parse(ctx.readConfig ? await ctx.readConfig() : ctx.config),
        },
      ],
    }
  },
}
export default plugin
