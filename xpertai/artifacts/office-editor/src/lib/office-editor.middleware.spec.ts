jest.mock('@langchain/core/tools', () => ({
  tool: (func: (input: unknown) => Promise<string>, config: Record<string, unknown>) => ({
    ...config,
    func,
    invoke: func
  })
}))

jest.mock('@xpert-ai/plugin-sdk', () => ({
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' },
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  pluginArtifactTableName: (namespace: string, tableKey: string) => `plugin_${namespace}_${tableKey}`,
  RequestContext: {
    getOrganizationId: () => null
  }
}))

import {
  OFFICE_EDITOR_FEATURE,
  OFFICE_EDITOR_MIDDLEWARE_NAME,
  OFFICE_EDITOR_TOOL_NAMES
} from './constants.js'
import { OfficeEditorMiddleware } from './office-editor.middleware.js'

describe('OfficeEditorMiddleware', () => {
  it('exposes all Office Editor tools and feature metadata', () => {
    const middleware = new OfficeEditorMiddleware(createService() as never)
    const runtime = middleware.createMiddleware({}, testContext())

    expect(middleware.meta.name).toBe(OFFICE_EDITOR_MIDDLEWARE_NAME)
    expect(middleware.meta.features).toContain(OFFICE_EDITOR_FEATURE)
    expect(runtime.name).toBe(OFFICE_EDITOR_MIDDLEWARE_NAME)
    expect(runtime.tools?.map((item: any) => item.name)).toEqual([...OFFICE_EDITOR_TOOL_NAMES])
  })

  it('validates queue edits through a discriminated zod schema and routes the discriminator to the service', async () => {
    const service = createService()
    service.queueOperation.mockResolvedValue({
      id: 'operation-1',
      operationType: 'doc_append_text',
      status: 'queued'
    })
    const capabilities = { get: jest.fn() }
    const forAgent = jest.fn(() => service)
    const middleware = new OfficeEditorMiddleware({ forAgent } as never)
    const runtime = middleware.createMiddleware({}, { ...testContext(), runtime: { capabilities } })
    expect(forAgent).toHaveBeenCalledWith(capabilities)
    const queueTool = runtime.tools?.find((candidate: any) => candidate.name === 'office_queue_edit') as any

    expect(queueTool.schema.parse({
      documentId: 'document-1',
      operation: {
        operationType: 'doc_append_text',
        text: 'Append this paragraph.'
      }
    })).toEqual({
      documentId: 'document-1',
      operation: {
        operationType: 'doc_append_text',
        text: 'Append this paragraph.'
      }
    })
    expect(() => queueTool.schema.parse({
      documentId: 'document-1',
      operation: {
        operationType: 'doc_append_text',
        search: 'missing text field'
      }
    })).toThrow()

    const result = JSON.parse(await queueTool.invoke({
      documentId: 'document-1',
      operation: {
        operationType: 'doc_append_text',
        text: 'Append this paragraph.'
      },
      reviewNote: 'Human should inspect tone.',
      confidence: 0.7
    }))

    expect(service.queueOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1'
      }),
      {
        documentId: 'document-1',
        operationType: 'doc_append_text',
        input: {
          operationType: 'doc_append_text',
          text: 'Append this paragraph.'
        },
        reviewNote: 'Human should inspect tone.',
        confidence: 0.7,
        source: 'agent'
      }
    )
    expect(result.message).toMatch(/queued/i)
    expect(result.operation.status).toBe('queued')
  })

  it('executes typed Excel automation and returns the generated XLSX artifact', async () => {
    const service = createService()
    service.editExcel.mockResolvedValue({
      fileVersion: { id: 'file-version-2', versionNumber: 2 },
      operation: { id: 'operation-2', status: 'applied' },
      file: {
        fileName: 'workbook.xlsx',
        filePath: 'workspace/workbook.xlsx',
        fileUrl: 'https://files.example.test/workbook.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: 'xlsx'
      }
    })
    const middleware = new OfficeEditorMiddleware(service as never)
    const runtime = middleware.createMiddleware({}, testContext())
    const editTool = runtime.tools?.find((candidate: any) => candidate.name === 'office_excel_edit') as any
    const input = {
      documentId: 'document-1',
      expectedVersionNumber: 1,
      idempotencyKey: 'request-1',
      operations: [{
        type: 'set_range_values',
        sheetName: 'Data',
        range: 'A1:B1',
        values: [['A', 1]]
      }]
    }

    expect(editTool.schema.parse(input)).toEqual(input)
    const [content, artifact] = await editTool.invoke(input)
    expect(service.editExcel).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1' }),
      input
    )
    expect(JSON.parse(content).operation.status).toBe('applied')
    expect(artifact.files[0].fileName).toBe('workbook.xlsx')
  })
})

function createService() {
  return {
    forAgent() { return this },
    createDocument: jest.fn(),
    getWorkbenchData: jest.fn(),
    readExcel: jest.fn(),
    editExcel: jest.fn(),
    listExcelVersions: jest.fn(),
    restoreExcelVersion: jest.fn(),
    getExcelFile: jest.fn(),
    queueOperation: jest.fn(),
    addReviewNote: jest.fn(),
    reportFailure: jest.fn()
  }
}

function testContext() {
  return {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    workspaceId: 'workspace-1',
    projectId: 'project-1',
    userId: 'user-1',
    xpertId: 'assistant-1',
    conversationId: 'conversation-1'
  } as any
}
