import { readFileSync } from 'node:fs'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  FEATURE,
  OPENTV_ICON,
  PLUGIN_NAME,
  PLUGIN_NAMESPACE,
  PROVIDER_KEY,
  TEMPLATE_KEY,
  TEMPLATE_PROVIDER_KEY,
  TOOL_PROVIDER_KEY,
  VIEW_KEY
} from './lib/constants.js'
import { OpenTvPlugin } from './lib/opentv.plugin.js'
import { opentvTemplates } from './lib/opentv.templates.js'

const version = z.object({ version: z.string() }).parse(
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
).version

const ConfigSchema = z.object({}).strict()

const plugin: XpertPlugin<z.infer<typeof ConfigSchema>> = {
  meta: {
    name: PLUGIN_NAME,
    version,
    level: 'tenant',
    artifactNamespace: PLUGIN_NAMESPACE,
    category: 'middleware',
    targetApps: ['xpert'],
    targetAppMeta: {
      xpert: {
        types: ['assistant-template', 'workbench-view', 'app'],
        capabilities: [FEATURE],
        marketplace: {
          contents: [
            {
              type: 'app',
              name: PLUGIN_NAMESPACE,
              displayName: { en_US: 'OpenTV Studio', zh_Hans: 'OpenTV Studio' },
              description: { en_US: 'OpenTV graph canvas workbench for Xpert.', zh_Hans: '面向 Xpert 的 OpenTV 图画布工作台。' },
              icon: { type: 'font', value: OPENTV_ICON },
              operations: [
                {
                  name: 'manage-projects',
                  displayName: 'Manage projects',
                  description: 'Create and review scoped OpenTV projects.',
                  access: 'write'
                }
              ]
            },
            {
              type: 'view',
              name: VIEW_KEY,
              displayName: { en_US: 'OpenTV Studio', zh_Hans: 'OpenTV Studio' },
              description: { en_US: 'OpenTV project and graph canvas view.', zh_Hans: 'OpenTV 项目和图画布视图。' }
            },
            {
              type: 'tool',
              name: TOOL_PROVIDER_KEY,
              displayName: { en_US: 'OpenTV Studio Tools', zh_Hans: 'OpenTV Studio 工具' },
              description: { en_US: 'Xpert-native project and canvas tools.', zh_Hans: 'Xpert 原生项目与画布工具。' }
            },
            {
              type: 'assistant-template',
              name: TEMPLATE_KEY,
              displayName: { en_US: 'OpenTV Studio Assistant', zh_Hans: 'OpenTV Studio 助手' },
              description: { en_US: 'Assistant template for OpenTV project workflows.', zh_Hans: '面向 OpenTV 项目工作流的助手模板。' }
            }
          ]
        },
        runtime: {
          viewProviders: [PROVIDER_KEY],
          templateProviders: [TEMPLATE_PROVIDER_KEY],
          toolProviders: [TOOL_PROVIDER_KEY]
        }
      }
    },
    displayName: { en_US: 'OpenTV Studio', zh_Hans: 'OpenTV Studio' },
    description: 'OpenTV Studio capabilities delivered as an Xpert plugin.',
    author: 'XpertAI',
    icon: { type: 'font', value: OPENTV_ICON },
    keywords: ['opentv', 'canvas', 'storyboard', 'media']
  },
  config: { schema: ConfigSchema },
  templates: opentvTemplates,
  register() {
    return { module: OpenTvPlugin, global: true }
  }
}

export default plugin
export { plugin }
export * from './lib/constants.js'
export * from './lib/entities/index.js'
export * from './lib/opentv.service.js'
export * from './lib/opentv.types.js'
export * from './lib/upstream-adapter.js'
