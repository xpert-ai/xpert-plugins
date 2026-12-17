import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { XpertTypeEnum, type I18nObject } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import {
  CANVAS_AGENT_CAPABILITY,
  CANVAS_FEATURE,
  CANVAS_PLUGIN_NAME,
  CANVAS_PROVIDER_KEY,
  CANVAS_TEMPLATE_CAPABILITY,
  CANVAS_TEMPLATE_PROVIDER_KEY,
  CANVAS_WORKBENCH_CAPABILITY
} from './constants.js'

const templateModuleFilename = fileURLToPath(import.meta.url)
const templateModuleDir = dirname(templateModuleFilename)
const CANVAS_TEMPLATE_KEY = 'canvas-assistant'
const CANVAS_TEMPLATE_FILE = 'xpert-canvas-assistant.yaml'
const CANVAS_AGENT_KEY = 'Agent_Canvas'
const VIEW_IMAGE_PLUGIN_NAME = '@xpert-ai/plugin-view-image'
const VOLCENGINE_PLUGIN_NAME = '@xpert-ai/plugin-volcengine'
const SEEDREAM_AIGC_PROVIDER = 'seedream_aigc'
const CANVAS_SEEDREAM_TEMPLATE_TOOLSET_NODE_KEY = '9e7f0f3d-1f0d-4c59-9f14-7012dc2a0f4c'

type CanvasTemplateToolsetDependency = {
  pluginName?: string
  provider: string
  templateNodeKey: string
  targetAgentKey?: string
  instanceName?: string
}

type CanvasTemplateDependencies = NonNullable<XpertTemplateContribution['dependencies']> & {
  toolsets?: CanvasTemplateToolsetDependency[]
}

const canvasSkillDependencies = [
  {
    componentKey: 'canvas-agent-skill',
    targetAgentKey: CANVAS_AGENT_KEY
  }
]
const canvasToolsetDependencies = [
  {
    pluginName: VOLCENGINE_PLUGIN_NAME,
    provider: SEEDREAM_AIGC_PROVIDER,
    templateNodeKey: CANVAS_SEEDREAM_TEMPLATE_TOOLSET_NODE_KEY,
    targetAgentKey: CANVAS_AGENT_KEY,
    instanceName: 'Seedream AIGC'
  }
] satisfies CanvasTemplateToolsetDependency[]

function getTemplateCandidates() {
  return [
    join(templateModuleDir, '..', CANVAS_TEMPLATE_FILE),
    join(templateModuleDir, CANVAS_TEMPLATE_FILE),
    join(process.cwd(), 'artifacts/canvas/src', CANVAS_TEMPLATE_FILE),
    join(process.cwd(), 'xpertai/artifacts/canvas/src', CANVAS_TEMPLATE_FILE),
    join(process.cwd(), 'dist/artifacts/canvas', CANVAS_TEMPLATE_FILE)
  ]
}

function readCanvasDsl() {
  const templatePath = getTemplateCandidates().find((candidate) => existsSync(candidate))
  if (!templatePath) {
    throw new Error(`Canvas xpert DSL template file not found: ${getTemplateCandidates().join(', ')}`)
  }
  return readFileSync(templatePath, 'utf8')
}

export const canvasTemplates = [
  {
    key: CANVAS_TEMPLATE_KEY,
    name: 'Canvas Assistant',
    title: 'Canvas Assistant',
    description: {
      en_US: 'A data-xpert visual canvas assistant template for infinite whiteboards, AI image holders, annotation-driven edits, and moodboards.',
      zh_Hans: '面向 data-xpert 的可视化画布助手模板，支持无限白板、AI 图片占位框、基于标注的修改和情绪板创作。'
    },
    category: 'Canvas',
    type: XpertTypeEnum.Agent,
    targetApps: ['data-xpert', 'xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [CANVAS_FEATURE, CANVAS_WORKBENCH_CAPABILITY, CANVAS_AGENT_CAPABILITY],
        requiredPlugins: [CANVAS_PLUGIN_NAME, VIEW_IMAGE_PLUGIN_NAME, VOLCENGINE_PLUGIN_NAME],
        defaultConfig: {
          assistantKind: 'business-assistant',
          businessDomain: 'canvas',
          managedBy: 'data-xpert',
          viewProvider: CANVAS_PROVIDER_KEY
        }
      },
      xpert: {
        types: ['assistant-template'],
        capabilities: [CANVAS_FEATURE, CANVAS_WORKBENCH_CAPABILITY, CANVAS_AGENT_CAPABILITY],
        requiredPlugins: [CANVAS_PLUGIN_NAME, VIEW_IMAGE_PLUGIN_NAME, VOLCENGINE_PLUGIN_NAME]
      }
    },
    dependencies: {
      plugins: [CANVAS_PLUGIN_NAME, VIEW_IMAGE_PLUGIN_NAME, VOLCENGINE_PLUGIN_NAME],
      skills: canvasSkillDependencies,
      toolsets: canvasToolsetDependencies
    } satisfies CanvasTemplateDependencies,
    dslContent: readCanvasDsl(),
    order: 58,
    default: false,
    startPrompts: [
      'Open a new visual canvas for planning this project.',
      'Create AI image slots on a canvas for these product concepts.',
      'Insert this generated image into the selected Canvas image holder.',
      'Use the current Canvas selection and my feedback to update the board.'
    ],
    releaseNotes: 'Created the Canvas Agentic App assistant.',
    xpertName: 'Canvas Assistant',
    providerKey: CANVAS_TEMPLATE_PROVIDER_KEY
  }
]
