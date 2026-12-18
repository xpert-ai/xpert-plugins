import { XpertTool, XpertToolProvider, type XpertBusinessToolContext, type XpertToolProviderInstance } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { TOOL_PROVIDER_KEY, OPENTV_ICON } from './constants.js'
import { OpenTvService } from './opentv.service.js'

const listProjectsSchema = z.object({}).strict()
const projectSchema = z.object({ projectId: z.string().min(1) }).strict()
const createProjectSchema = z.object({
  name: z.string().min(1).max(160),
  description: z.string().max(4000).nullable().optional()
}).strict()
const saveCanvasSchema = z.object({
  projectId: z.string().min(1),
  expectedRevision: z.number().int().min(0),
  graph: z.unknown()
}).strict()

const tool = (name: string, description: string, inputSchema: z.ZodTypeAny) => ({
  name,
  title: name.replaceAll('_', ' '),
  description,
  inputSchema,
  resultFormat: 'dto' as const,
  middleware: true as const,
  mcp: false as const
})

@XpertToolProvider({
  provider: TOOL_PROVIDER_KEY,
  componentKey: 'opentv',
  name: 'OpenTV Studio',
  description: 'OpenTV project, graph canvas, asset and execution tools.',
  instructions: 'Use OpenTV tools for scoped project and canvas operations. Preserve canvas revisions and report conflicts.',
  author: 'XpertAI',
  tags: ['opentv', 'storyboard', 'canvas', 'media'],
  icon: { type: 'svg', value: OPENTV_ICON, color: '#ef4444' },
  label: { en_US: 'OpenTV Studio', zh_Hans: 'OpenTV Studio' }
})
export class OpenTvToolProvider implements XpertToolProviderInstance {
  constructor(private readonly service: OpenTvService) {}

  @XpertTool(tool('opentv_list_projects', 'List OpenTV projects in the current tenant, workspace and Assistant scope.', listProjectsSchema))
  async listProjects(_input: z.infer<typeof listProjectsSchema>, context: XpertBusinessToolContext) {
    const result = await this.service.listProjects(this.service.scope(context))
    await this.service.logTool(this.service.scope(context), 'opentv_list_projects', {}, result)
    return result
  }

  @XpertTool(tool('opentv_get_project', 'Read one OpenTV project by id.', projectSchema))
  async getProject(input: z.infer<typeof projectSchema>, context: XpertBusinessToolContext) {
    const result = await this.service.getProject(this.service.scope(context), input.projectId)
    await this.service.logTool(this.service.scope(context), 'opentv_get_project', input, result)
    return result
  }

  @XpertTool(tool('opentv_create_project', 'Create an OpenTV project and an initial empty graph canvas.', createProjectSchema))
  async createProject(input: z.infer<typeof createProjectSchema>, context: XpertBusinessToolContext) {
    const result = await this.service.createProject(
      this.service.scope(context),
      input,
      String((context.principal as { id?: string } | undefined)?.id || '') || null
    )
    await this.service.logTool(this.service.scope(context), 'opentv_create_project', input, result)
    return result
  }

  @XpertTool(tool('opentv_get_canvas', 'Read the latest revision of an OpenTV graph canvas.', projectSchema))
  async getCanvas(input: z.infer<typeof projectSchema>, context: XpertBusinessToolContext) {
    const result = await this.service.getCanvas(this.service.scope(context), input.projectId)
    await this.service.logTool(this.service.scope(context), 'opentv_get_canvas', input, result)
    return result
  }

  @XpertTool(tool('opentv_save_canvas', 'Save an OpenTV graph canvas with optimistic revision protection.', saveCanvasSchema))
  async saveCanvas(input: z.infer<typeof saveCanvasSchema>, context: XpertBusinessToolContext) {
    const result = await this.service.saveCanvas(this.service.scope(context), input)
    await this.service.logTool(this.service.scope(context), 'opentv_save_canvas', input, result)
    return result
  }

  @XpertTool(tool('opentv_list_assets', 'List assets attached to an OpenTV project.', projectSchema))
  async listAssets(input: z.infer<typeof projectSchema>, context: XpertBusinessToolContext) {
    const result = await this.service.listAssets(this.service.scope(context), input.projectId)
    await this.service.logTool(this.service.scope(context), 'opentv_list_assets', input, result)
    return result
  }
}
