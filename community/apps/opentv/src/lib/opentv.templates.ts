import { readFileSync } from 'node:fs'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import { XpertTypeEnum } from '@xpert-ai/contracts'
import { FEATURE, PLUGIN_NAME, TEMPLATE_KEY, TEMPLATE_PROVIDER_KEY, TOOL_PROVIDER_KEY } from './constants.js'

export const opentvTemplates: XpertTemplateContribution[] = [{
  key: TEMPLATE_KEY,
  name: 'OpenTV Studio Assistant',
  title: { en_US: 'OpenTV Studio Assistant', zh_Hans: 'OpenTV Studio 助手' },
  description: { en_US: 'Create and review OpenTV projects and graph canvases.', zh_Hans: '创建和审核 OpenTV 项目与图画布。' },
  category: 'Creative Production',
  type: XpertTypeEnum.Agent,
  targetApps: ['xpert'],
  targetAppMeta: {
    xpert: {
      types: ['business-assistant'],
      capabilities: [FEATURE],
      requiredPlugins: [PLUGIN_NAME],
      defaultConfig: { viewProvider: 'opentv.studio.workbench' }
    }
  },
  dslContent: readFileSync(new URL('../opentv-assistant.yaml', import.meta.url), 'utf8'),
  startPrompts: [
    '创建一个 OpenTV 项目并准备故事节点。',
    '读取当前项目画布，告诉我哪些节点还没有完成。',
    '保存当前画布并保留版本冲突检查。'
  ],
  releaseNotes: 'Foundation milestone with Xpert Tools, plugin entities, and the first OpenTV Studio workbench.',
  providerKey: TEMPLATE_PROVIDER_KEY,
  dependencies: {
    plugins: [PLUGIN_NAME],
    toolsets: [{
      pluginName: PLUGIN_NAME,
      provider: TOOL_PROVIDER_KEY,
      templateNodeKey: 'Tools_OpenTV',
      targetAgentKey: 'Agent_OpenTV'
    }]
  }
}]
