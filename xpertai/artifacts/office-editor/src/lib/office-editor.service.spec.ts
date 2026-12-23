import { BadRequestException } from '@nestjs/common'
import { createRequire } from 'node:module'
import * as Y from 'yjs'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  CollaborationRuntimeCapability: { id: 'platform.collaboration' },
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' },
  WORKSPACE_FILES_SOURCE: 'platform.workspace.files',
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
  pluginArtifactTableName: (namespace: string, tableKey: string) => `plugin_${namespace}_${tableKey}`
}))

import { OfficeEditorService } from './office-editor.service.js'

const requireFromHere = createRequire(import.meta.url)

describe('OfficeEditorService', () => {
  let documents: MemoryRepository<any>
  let snapshots: MemoryRepository<any>
  let updates: MemoryRepository<any>
  let operations: MemoryRepository<any>
  let fileVersions: MemoryRepository<any>
  let workspaceFiles: MemoryWorkspaceFiles
  let service: OfficeEditorService

  beforeEach(() => {
    documents = new MemoryRepository('document')
    snapshots = new MemoryRepository('snapshot')
    updates = new MemoryRepository('update')
    operations = new MemoryRepository('operation')
    fileVersions = new MemoryRepository('file-version')
    workspaceFiles = new MemoryWorkspaceFiles()
    service = new OfficeEditorService(
      documents as never,
      snapshots as never,
      updates as never,
      operations as never,
      fileVersions as never,
      {
        get: () => workspaceFiles
      } as never
    )
  })

  it('rejects project workbook tools without Agent capabilities before accessing storage', async () => {
    const viewWorkbooks = { access: jest.fn(), create: jest.fn() }
    const view = new OfficeEditorService(
      documents as never, snapshots as never, updates as never, operations as never, fileVersions as never,
      { get: () => workspaceFiles } as never, viewWorkbooks as never
    )
    const agent = view.forAgent(undefined)
    await expect(agent.createForAssistant(testScope(), {
      documentType: 'spreadsheet', title: 'Revenue'
    }, 'request-1')).rejects.toThrow('office.workbook_unavailable')
    await expect(agent.getWorkbenchData(testScope(), {}, true)).rejects.toThrow('office.workbook_unavailable')
    expect(viewWorkbooks.create).not.toHaveBeenCalled()
    expect(viewWorkbooks.access).not.toHaveBeenCalled()
  })

  it('creates typed documents with scoped snapshots and hides them across organizations', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'spreadsheet',
      title: 'Revenue model'
    })

    expect(created.document).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: undefined,
        projectId: 'project-1',
        documentType: 'spreadsheet',
        title: 'Revenue model',
        currentVersionNumber: 1
      })
    )
    expect(created.snapshot).toEqual(
      expect.objectContaining({
        documentId: created.document.id,
        versionNumber: 1,
        source: 'system',
        snapshot: expect.objectContaining({
          sheets: expect.any(Object)
        })
      })
    )

    const visible = await service.getWorkbenchData(testScope(), { page: 1, pageSize: 20 })
    const hidden = await service.getWorkbenchData({ ...testScope(), organizationId: 'org-2' }, { page: 1, pageSize: 20 })

    expect(visible.items.map((item: any) => item.id)).toEqual([created.document.id])
    expect(hidden.items).toHaveLength(0)
  })

  it('shares Project documents with another user in the same Project', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'document',
      title: 'Shared project brief'
    })

    const visible = await service.getWorkbenchData(
      { ...testScope(), userId: 'user-2' },
      { page: 1, pageSize: 20 }
    )

    expect(visible.items.map((item: any) => item.id)).toEqual([created.document.id])
  })

  it('keeps workbench list and history payloads free of duplicated collaboration state', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'presentation',
      title: 'Large presentation',
      initialSnapshot: {
        id: 'deck-1',
        body: {
          pageOrder: ['slide-1'],
          pages: {
            'slide-1': {
              id: 'slide-1',
              pageElements: {
                image: { src: `data:image/png;base64,${'a'.repeat(20_000)}` }
              }
            }
          }
        }
      }
    })

    const list = await service.getWorkbenchData(testScope(), { page: 1, pageSize: 20 })
    expect(list.items[0]).toEqual(expect.objectContaining({
      id: created.document.id,
      title: 'Large presentation'
    }))
    expect(list.items[0]).not.toHaveProperty('yjsStateBase64')
    expect(list.items[0]).not.toHaveProperty('yjsStateVectorBase64')

    const detail = await service.getWorkbenchData(testScope(), { documentId: created.document.id })
    expect(detail.currentSnapshot?.snapshot).toEqual(created.snapshot.snapshot)
    expect(detail.item).not.toHaveProperty('yjsStateBase64')
    expect(detail.currentSnapshot).not.toHaveProperty('yjsStateBase64')
    expect(detail.snapshots[0]).not.toHaveProperty('snapshot')
    expect(detail.snapshots[0]).not.toHaveProperty('yjsStateBase64')
  })

  it('isolates personal Xpert documents by user', async () => {
    await service.createDocument(personalScope('user-1'), {
      documentType: 'document',
      title: 'Private draft'
    })

    const hidden = await service.getWorkbenchData(personalScope('user-2'), {
      page: 1,
      pageSize: 20
    })

    expect(hidden.items).toHaveLength(0)
  })

  it('denies collaboration access to another user\'s personal Xpert document', async () => {
    const created = await service.createDocument(personalScope('user-1'), {
      documentType: 'document',
      title: 'Private collaboration draft'
    })

    await expect(service.authorizeCollaborationDocument({
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      projectId: null,
      userId: 'user-2',
      xpertId: 'assistant-1',
      providerKey: 'office-editor',
      resourceId: created.document.id,
      operation: 'read'
    })).resolves.toBe(false)
  })

  it('requires manage access for collaboration archive/delete operations', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'document',
      title: 'Managed collaboration document'
    })

    await expect(service.authorizeCollaborationDocument({
      ...testScope(),
      providerKey: 'office-editor',
      resourceId: created.document.id,
      operation: 'write',
      authorization: { canRead: true, canEdit: true, canManage: false }
    })).resolves.toBe(true)

    await expect(service.authorizeCollaborationDocument({
      ...testScope(),
      providerKey: 'office-editor-document',
      resourceId: created.document.id,
      operation: 'manage',
      authorization: { canRead: true, canEdit: true, canManage: true }
    })).resolves.toBe(true)

    await expect(service.authorizeCollaborationDocument({
      ...testScope(),
      userId: 'user-2',
      providerKey: 'office-editor-document',
      resourceId: created.document.id,
      operation: 'manage',
      authorization: { canRead: true, canEdit: false, canManage: false }
    })).resolves.toBe(false)

    await expect(service.authorizeCollaborationDocument({
      ...testScope(),
      providerKey: 'office-editor-document',
      resourceId: created.document.id,
      operation: 'manage',
      authorization: { canRead: true, canEdit: true, canManage: false }
    })).resolves.toBe(false)
  })

  it('soft-deletes the platform collaboration document before deleting the plugin document', async () => {
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1' }),
      deleteDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1', status: 'deleted' })
    }
    const scopedCapabilities = { get: jest.fn(() => collaboration) }
    service = new OfficeEditorService(
      documents as never,
      snapshots as never,
      updates as never,
      operations as never,
      fileVersions as never,
      scopedCapabilities as never
    )
    const created = await service.createDocument(testScope(), {
      documentType: 'document',
      title: 'Delete collaboration document'
    })

    await service.deleteDocument(testScope(), created.document.id)

    expect(collaboration.ensureDocument).toHaveBeenCalledWith(expect.objectContaining({
      providerKey: 'office-editor-document',
      resourceId: created.document.id
    }))
    expect(collaboration.deleteDocument).toHaveBeenCalledWith({
      providerKey: 'office-editor-document',
      resourceId: created.document.id
    })
    expect(await documents.find({ where: { id: created.document.id } })).toHaveLength(0)
  })

  it('opens collaboration with runtime capabilities scoped to the current Xpert or Project', async () => {
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1' }),
      createSession: jest.fn().mockResolvedValue({
        sessionId: 'session-1',
        documentId: 'collaboration-document-1',
        namespace: '/api/collaboration',
        connectionUrl: '/api/collaboration',
        clientKey: 'client-1',
        access: 'write'
      })
    }
    const scopedCapabilities = { get: jest.fn(() => collaboration) }
    service = new OfficeEditorService(
      documents as never,
      snapshots as never,
      updates as never,
      operations as never,
      fileVersions as never,
      scopedCapabilities as never
    )
    const scope = {
      ...personalScope('user-1'),
      workspaceFiles: {
        ...personalScope('user-1').workspaceFiles,
        scopeId: 'user-1:assistant-1'
      }
    }
    const created = await service.createDocument(scope, {
      documentType: 'document',
      title: 'Scoped collaboration document'
    })

    const opened = await service.openDocument(scope, created.document.id)

    expect(scopedCapabilities.get).toHaveBeenCalledWith({ id: 'platform.collaboration' })
    expect(collaboration.ensureDocument).toHaveBeenCalledWith(expect.objectContaining({
      resourceId: created.document.id
    }))
    expect(collaboration.createSession).toHaveBeenCalledWith({
      documentId: 'collaboration-document-1',
      access: 'write'
    })
    expect(opened.collab).toEqual(expect.objectContaining({ sessionId: 'session-1' }))

    const projectScope = testScope()
    const projectDocument = await service.createDocument(projectScope, {
      documentType: 'document',
      title: 'Project collaboration document'
    })
    await service.openDocument(projectScope, projectDocument.document.id)

    expect(collaboration.ensureDocument).toHaveBeenLastCalledWith(expect.objectContaining({
      resourceId: projectDocument.document.id
    }))
  })

  it('prevents another user from completing a personal Xpert operation', async () => {
    const created = await service.createDocument(personalScope('user-1'), {
      documentType: 'spreadsheet',
      title: 'Private operation target'
    })
    const queued = await service.queueOperation(personalScope('user-1'), {
      documentId: created.document.id,
      operationType: 'sheet_set_range_values',
      input: {
        operationType: 'sheet_set_range_values',
        range: 'A1',
        values: [['private']]
      },
      source: 'agent'
    })

    await expect(service.completeOperation(personalScope('user-2'), {
      operationId: queued.id,
      status: 'applied'
    })).rejects.toThrow('not found')
  })

  it('increments snapshot versions and points the document at the latest snapshot', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'document',
      title: 'Launch memo'
    })

    const saved = await service.saveSnapshot(testScope(), {
      documentId: created.document.id,
      source: 'workbench',
      snapshot: {
        id: 'unit-1',
        title: 'Launch memo',
        body: {
          dataStream: 'Hello office\r\n'
        }
      },
      changeSummary: 'Workbench save'
    })

    expect(saved.snapshot.versionNumber).toBe(2)
    expect(saved.document.currentVersionNumber).toBe(2)
    expect(saved.document.currentSnapshotId).toBe(saved.snapshot.id)
    expect((await snapshots.find({ where: { documentId: created.document.id } })).map((item) => item.versionNumber)).toEqual([1, 2])
  })

  it('merges Yjs updates idempotently by update hash', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'presentation',
      title: 'Quarterly update'
    })
    const updateBase64 = createYjsUpdateBase64({
      id: 'unit-1',
      title: 'Quarterly update',
      slides: {}
    })

    const first = await service.syncYjsState(testScope(), {
      documentId: created.document.id,
      updateBase64,
      origin: 'spec',
      clientId: 'client-1'
    })
    const second = await service.syncYjsState(testScope(), {
      documentId: created.document.id,
      updateBase64,
      origin: 'spec',
      clientId: 'client-1'
    })

    expect(first.duplicate).toBe(false)
    expect(second.duplicate).toBe(true)
    expect(await updates.find({ where: { documentId: created.document.id } })).toHaveLength(1)
    expect(second.yjsStateVectorBase64).toEqual(expect.any(String))
  })

  it('queues operations only when the operationType discriminator matches the input', async () => {
    const created = await service.createDocument(testScope(), {
      documentType: 'spreadsheet',
      title: 'Queue target'
    })

    await expect(
      service.queueOperation(testScope(), {
        documentId: created.document.id,
        operationType: 'doc_append_text',
        input: {
          operationType: 'sheet_set_range_values',
          range: 'A1:B1',
          values: [['A', 'B']]
        },
        source: 'agent'
      })
    ).rejects.toThrow(BadRequestException)

    const queued = await service.queueOperation(testScope(), {
      documentId: created.document.id,
      operationType: 'sheet_set_range_values',
      input: {
        operationType: 'sheet_set_range_values',
        range: 'A1:B1',
        values: [['A', 'B']]
      },
      reviewNote: 'Needs human review',
      confidence: 0.84,
      source: 'agent'
    })
    const completed = await service.completeOperation(testScope(), {
      operationId: queued.id,
      status: 'applied',
      result: {
        applied: true
      }
    })

    expect(queued).toEqual(
      expect.objectContaining({
        documentId: created.document.id,
        operationType: 'sheet_set_range_values',
        source: 'agent',
        status: 'queued',
        confidence: 0.84
      })
    )
    expect(completed.status).toBe('applied')
  })

  it('imports XLSX files as scoped spreadsheet snapshots with import audit', async () => {
    const buffer = createXlsxBuffer()
    const imported = await service.importDocument(testScope(), {
      importFormat: 'xlsx',
      documentType: 'spreadsheet',
      title: 'Imported workbook',
      fileName: 'workbook.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: buffer.byteLength,
      fileBase64: buffer.toString('base64')
    })

    expect(imported.document).toEqual(
      expect.objectContaining({
        documentType: 'spreadsheet',
        title: 'Imported workbook',
        currentVersionNumber: 1
      })
    )
    expect(imported.snapshot).toEqual(
      expect.objectContaining({
        source: 'import',
        snapshotText: expect.stringContaining('R2C2: 123')
      })
    )
    expect(imported.import).toEqual(
      expect.objectContaining({
        importFormat: 'xlsx',
        documentType: 'spreadsheet',
        fidelity: 'best_effort'
      })
    )
    expect(imported.operation).toEqual(
      expect.objectContaining({
        documentId: imported.document.id,
        snapshotId: imported.snapshot.id,
        operationType: 'import_document',
        source: 'workbench',
        status: 'applied'
      })
    )
    expect(await operations.find({ where: { documentId: imported.document.id } })).toHaveLength(1)
    expect(imported.fileVersion).toEqual(expect.objectContaining({
      documentId: imported.document.id,
      versionNumber: 1,
      fileName: 'workbook.xlsx',
      fileAssetId: 'asset-1',
      workspaceFileReference: expect.objectContaining({
        source: 'platform.workspace.files',
        filePath: expect.stringContaining('workspace/file-'),
        catalog: 'projects',
        scopeId: 'project-1'
      })
    }))
  })

  it('uses the invocation-scoped workspace capability and rolls back failed XLSX imports', async () => {
    const scopedCapabilities = {
      get: jest.fn(() => undefined)
    }
    service = new OfficeEditorService(
      documents as never,
      snapshots as never,
      updates as never,
      operations as never,
      fileVersions as never,
      scopedCapabilities as never
    )

    const buffer = createXlsxBuffer()
    await expect(service.importDocument(personalScope('user-1'), {
      importFormat: 'xlsx',
      documentType: 'spreadsheet',
      title: 'Failed workbook',
      fileName: 'failed.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileBase64: buffer.toString('base64')
    })).rejects.toThrow('Xpert workspace file runtime capability is required for XLSX storage.')

    expect(scopedCapabilities.get).toHaveBeenCalledWith({ id: 'platform.workspace.files' })
    expect(await documents.find({})).toHaveLength(0)
    expect(await snapshots.find({})).toHaveLength(0)
  })

  it('does not fall back to the process-global workspace capability when scoped runtime is present', async () => {
    const scopedCapabilities = {
      get: jest.fn(() => undefined)
    }
    service = new OfficeEditorService(
      documents as never,
      snapshots as never,
      updates as never,
      operations as never,
      fileVersions as never,
      scopedCapabilities as never
    )

    const buffer = createXlsxBuffer()
    await expect(service.importDocument(personalScope('user-1'), {
      importFormat: 'xlsx',
      documentType: 'spreadsheet',
      title: 'Blocked workbook',
      fileName: 'blocked.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileBase64: buffer.toString('base64')
    })).rejects.toThrow('Xpert workspace file runtime capability is required for XLSX storage.')

    expect(workspaceFiles.uploads).toHaveLength(0)
    expect(await documents.find({})).toHaveLength(0)
    expect(await snapshots.find({})).toHaveLength(0)
  })

  it('stores XLSX files through the invocation-scoped workspace capability', async () => {
    const scopedCapabilities = {
      get: jest.fn(() => workspaceFiles)
    }
    service = new OfficeEditorService(
      documents as never,
      snapshots as never,
      updates as never,
      operations as never,
      fileVersions as never,
      scopedCapabilities as never
    )

    const buffer = createXlsxBuffer()
    await service.importDocument(personalScope('user-1'), {
      importFormat: 'xlsx',
      documentType: 'spreadsheet',
      title: 'Scoped workbook',
      fileName: 'scoped.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileBase64: buffer.toString('base64')
    })

    expect(workspaceFiles.uploads[0]).toEqual(expect.objectContaining({
      catalog: 'user-xperts',
      scopeId: 'assistant-1',
      xpertId: 'assistant-1'
    }))
  })

  it('automatically edits the persisted XLSX file and creates an idempotent downloadable version', async () => {
    const imported = await service.importDocument(testScope(), {
      importFormat: 'xlsx',
      documentType: 'spreadsheet',
      title: 'Automated workbook',
      fileName: 'workbook.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileBase64: createXlsxBuffer().toString('base64')
    })

    const before = await service.readExcel(testScope(), {
      documentId: imported.document.id,
      sheetName: 'Data',
      range: 'A1:C2'
    })
    expect(before.versionNumber).toBe(1)
    expect(before.workbook.rows[1][1].value).toBe(123)

    const edited = await service.editExcel(testScope(), {
      documentId: imported.document.id,
      expectedVersionNumber: 1,
      idempotencyKey: 'edit-1',
      operations: [
        {
          type: 'set_range_values',
          sheetName: 'Data',
          range: 'B2',
          values: [[456]]
        },
        {
          type: 'set_range_formulas',
          sheetName: 'Data',
          range: 'C2',
          formulas: [['=B2*3']]
        }
      ]
    })

    expect(edited.fileVersion.versionNumber).toBe(2)
    expect(edited.operation.status).toBe('applied')
    expect(edited.file).toEqual(expect.objectContaining({
      fileName: 'workbook.xlsx',
      extension: 'xlsx'
    }))

    const file = await service.getExcelFile(testScope(), imported.document.id, true)
    expect(file.fileUrl).toContain('/resolved/')
    const XLSX = requireFromHere('xlsx') as any
    const workbook = XLSX.read(Buffer.from(file.fileBase64, 'base64'), { type: 'buffer', cellFormula: true })
    expect(workbook.Sheets.Data.B2.v).toBe(456)
    expect(workbook.Sheets.Data.C2.f).toBe('B2*3')

    const replayed = await service.editExcel(testScope(), {
      documentId: imported.document.id,
      expectedVersionNumber: 1,
      idempotencyKey: 'edit-1',
      operations: [{
        type: 'clear_range',
        sheetName: 'Data',
        range: 'A1'
      }]
    })
    expect(replayed.replayed).toBe(true)
    expect((await fileVersions.find({ where: { documentId: imported.document.id } }))).toHaveLength(2)
  })

  it('keeps later XLSX versions in the persisted owner scope when another user edits a shared Xpert document', async () => {
    const ownerScope = {
      ...testScope(),
      projectId: null,
      assistantId: 'assistant-a',
      conversationId: 'conversation-a'
    }
    const imported = await service.importDocument(ownerScope, {
      importFormat: 'xlsx',
      documentType: 'spreadsheet',
      title: 'Shared workbook',
      fileName: 'shared.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileBase64: createXlsxBuffer().toString('base64')
    })
    expect(workspaceFiles.uploads[0]).toEqual(expect.objectContaining({
      catalog: 'xperts',
      scopeId: 'assistant-a',
      xpertId: 'assistant-a'
    }))

    const otherUserScope = {
      ...ownerScope,
      userId: 'user-2',
      conversationId: 'conversation-b'
    }
    await service.editExcel(otherUserScope, {
      documentId: imported.document.id,
      expectedVersionNumber: 1,
      idempotencyKey: 'assistant-b-edit',
      operations: [{
        type: 'set_range_values',
        sheetName: 'Data',
        range: 'B2',
        values: [[789]]
      }]
    })

    expect(workspaceFiles.uploads[1]).toEqual(expect.objectContaining({
      catalog: 'xperts',
      scopeId: 'assistant-a',
      xpertId: 'assistant-a'
    }))
    await service.saveSnapshot(otherUserScope, {
      documentId: imported.document.id,
      source: 'workbench',
      snapshot: imported.snapshot.snapshot,
      changeSummary: 'Saved by assistant B Workbench'
    })
    expect(workspaceFiles.uploads[2]).toEqual(expect.objectContaining({
      catalog: 'xperts',
      scopeId: 'assistant-a',
      xpertId: 'assistant-a'
    }))
    const storedDocument = await documents.findOne({ where: { id: imported.document.id } })
    expect(storedDocument).toEqual(expect.objectContaining({
      assistantId: 'assistant-a',
      workspaceCatalog: 'xperts',
      workspaceScopeId: 'assistant-a',
      currentFileVersionNumber: 3
    }))
    expect(
      (await fileVersions.find({ where: { documentId: imported.document.id } }))
        .map((version) => version.workspaceScopeId)
    ).toEqual(['assistant-a', 'assistant-a', 'assistant-a'])
  })

  it('rejects mismatched import discriminators without guessing from filenames', async () => {
    const buffer = createXlsxBuffer()
    await expect(
      service.importDocument(testScope(), {
        importFormat: 'xlsx',
        documentType: 'document',
        fileName: 'looks-like-a-doc.xlsx',
        size: buffer.byteLength,
        fileBase64: buffer.toString('base64')
      })
    ).rejects.toThrow(BadRequestException)
  })

  it('imports minimal DOCX and PPTX files with best-effort warnings', async () => {
    const docxBuffer = await createMinimalDocxBuffer('Hello imported document')
    const docx = await service.importDocument(testScope(), {
      importFormat: 'docx',
      documentType: 'document',
      fileName: 'memo.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: docxBuffer.byteLength,
      fileBase64: docxBuffer.toString('base64')
    })

    expect(docx.snapshot.source).toBe('import')
    expect(docx.snapshot.snapshotText).toContain('Hello imported document')
    expect(docx.snapshot.snapshotText).toContain('Widget\t2')
    expect(docx.warnings.join('\n')).toContain('DOCX import is best-effort')
    expect(docx.warnings.join('\n')).toContain('DOCX tables were converted')

    const pptxBuffer = await createMinimalPptxBuffer('Quarterly Update', 'Revenue grew 12%')
    const pptx = await service.importDocument(testScope(), {
      importFormat: 'pptx',
      documentType: 'presentation',
      fileName: 'deck.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      size: pptxBuffer.byteLength,
      fileBase64: pptxBuffer.toString('base64')
    })

    expect(pptx.snapshot.source).toBe('import')
    expect(pptx.snapshot.snapshotText).toContain('Quarterly Update')
    expect(pptx.warnings.join('\n')).toContain('PPTX import is experimental')
    const page = Object.values((pptx.snapshot.snapshot as any).body.pages)[0] as any
    const firstElement = Object.values(page.pageElements)[0] as any
    expect(firstElement.zIndex).toBeGreaterThanOrEqual(22)
    expect(firstElement.left).toBeGreaterThan(0)
  })
})

function testScope() {
  return {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    workspaceId: 'workspace-1',
    projectId: 'project-1',
    userId: 'user-1',
    assistantId: 'assistant-1',
    conversationId: 'conversation-1',
    collaborationAccess: 'manage'
  }
}

function personalScope(userId: string) {
  return {
    ...testScope(),
    projectId: null,
    userId,
    workspaceFiles: {
      catalog: 'user-xperts' as const,
      scopeId: 'assistant-1',
      xpertId: 'assistant-1',
      userId,
      isolateByUser: true
    }
  }
}

function createYjsUpdateBase64(snapshot: unknown) {
  const doc = new Y.Doc()
  const map = doc.getMap('office')
  map.set('documentId', 'document-1')
  map.set('documentType', 'presentation')
  map.set('snapshot', snapshot)
  return Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
}

function createXlsxBuffer() {
  const XLSX = requireFromHere('xlsx') as any
  const workbook = XLSX.utils.book_new()
  const worksheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Value'],
    ['Revenue', 123]
  ])
  worksheet.C2 = { t: 'n', f: 'B2*2', v: 246 }
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Data')
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }))
}

async function createMinimalDocxBuffer(text: string) {
  const JSZip = requireFromHere('jszip') as any
  const zip = new JSZip()
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`)
  zip.folder('_rels').file('.rels', `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`)
  zip.folder('word').file('document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>${escapeXml(text)}</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Qty</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Widget</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`)
  return zip.generateAsync({ type: 'nodebuffer' }) as Promise<Buffer>
}

async function createMinimalPptxBuffer(title: string, body: string) {
  const JSZip = requireFromHere('jszip') as any
  const zip = new JSZip()
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`)
  zip.folder('_rels').file('.rels', `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`)
  zip.folder('ppt').file('presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`)
  zip.folder('ppt').folder('_rels').file('presentation.xml.rels', `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`)
  zip.folder('ppt').folder('slides').file('slide1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:spPr><a:xfrm><a:off x="914400" y="685800"/><a:ext cx="7315200" cy="914400"/></a:xfrm></p:spPr>
        <p:txBody><a:p><a:r><a:rPr sz="3200"/><a:t>${escapeXml(title)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:spPr><a:xfrm><a:off x="914400" y="1828800"/><a:ext cx="7315200" cy="1828800"/></a:xfrm></p:spPr>
        <p:txBody><a:p><a:r><a:rPr sz="2000"/><a:t>${escapeXml(body)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`)
  return zip.generateAsync({ type: 'nodebuffer' }) as Promise<Buffer>
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

class MemoryRepository<T extends Record<string, any>> {
  private values: T[] = []
  private sequence = 0

  constructor(private readonly prefix: string) {}

  create(value: Partial<T>) {
    return { ...value } as T
  }

  async save(value: T) {
    const now = new Date()
    const next = {
      ...value,
      id: value.id ?? `${this.prefix}-${++this.sequence}`,
      createdAt: value.createdAt ?? now,
      updatedAt: now
    } as T
    const index = this.values.findIndex((candidate) => candidate.id === next.id)
    if (index >= 0) {
      this.values[index] = next
    } else {
      this.values.push(next)
    }
    return next
  }

  async findOne(options: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> } = {}) {
    return this.applyOrder(this.filter(options.where), options.order)[0] ?? null
  }

  async find(options: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'>; take?: number } = {}) {
    const items = this.applyOrder(this.filter(options.where), options.order)
    return typeof options.take === 'number' ? items.slice(0, options.take) : items
  }

  async findAndCount(options: {
    where?: Record<string, unknown>
    order?: Record<string, 'ASC' | 'DESC'>
    skip?: number
    take?: number
  } = {}) {
    const items = this.applyOrder(this.filter(options.where), options.order)
    const skip = options.skip ?? 0
    const take = options.take ?? items.length
    return [items.slice(skip, skip + take), items.length] as const
  }

  async delete(where: Record<string, unknown>) {
    const before = this.values.length
    this.values = this.values.filter((item) => !matchesWhere(item, where))
    return { affected: before - this.values.length }
  }

  private filter(where?: Record<string, unknown>) {
    return this.values.filter((item) => matchesWhere(item, where))
  }

  private applyOrder(items: T[], order?: Record<string, 'ASC' | 'DESC'>) {
    const entries = Object.entries(order ?? {})
    if (!entries.length) {
      return [...items]
    }
    return [...items].sort((left, right) => {
      for (const [key, direction] of entries) {
        const leftValue = left[key]
        const rightValue = right[key]
        if (leftValue === rightValue) {
          continue
        }
        const modifier = direction === 'DESC' ? -1 : 1
        return leftValue > rightValue ? modifier : -modifier
      }
      return 0
    })
  }
}

class MemoryWorkspaceFiles {
  private readonly files = new Map<string, Buffer>()
  private sequence = 0
  private assetSequence = 0
  readonly uploads: Array<{
    catalog?: string
    scopeId?: string
    xpertId?: string
    projectId?: string
  }> = []

  async uploadBuffer(input: {
    buffer: Buffer
    fileName?: string
    originalName: string
    catalog?: string
    scopeId?: string
    xpertId?: string
    projectId?: string
  }) {
    this.uploads.push({
      catalog: input.catalog,
      scopeId: input.scopeId,
      xpertId: input.xpertId,
      projectId: input.projectId
    })
    const filePath = `workspace/file-${++this.sequence}/${input.fileName ?? input.originalName}`
    this.files.set(filePath, Buffer.from(input.buffer))
    return {
      filePath,
      workspacePath: filePath,
      fileUrl: `https://files.example.test/${this.sequence}`,
      size: input.buffer.byteLength
    }
  }

  async readBuffer(input: { filePath: string }) {
    const buffer = this.files.get(input.filePath)
    if (!buffer) {
      throw new Error('File not found')
    }
    return {
      filePath: input.filePath,
      buffer: Buffer.from(buffer)
    }
  }

  async resolveRuntimeReference(input: any) {
    return {
      source: 'platform.workspace.files',
      ...input,
      workspacePath: input.workspacePath ?? input.filePath,
      catalog: input.catalog ?? 'projects',
      scopeId: input.scopeId ?? input.projectId
    }
  }

  async understandFile(input: any) {
    return {
      id: `asset-${++this.assetSequence}`,
      fileId: `asset-${this.assetSequence}`,
      fileAssetId: `asset-${this.assetSequence}`,
      name: input.originalName,
      originalName: input.originalName,
      filePath: input.filePath,
      workspacePath: input.workspacePath ?? input.filePath,
      catalog: input.catalog,
      scopeId: input.scopeId,
      status: 'ready',
      parseStatus: 'ready'
    }
  }

  async resolveFile(input: any) {
    return {
      name: input.filePath.split('/').pop(),
      filePath: input.filePath,
      workspacePath: input.workspacePath ?? input.filePath,
      fileUrl: `https://files.example.test/resolved/${input.filePath}`,
      catalog: input.catalog,
      scopeId: input.scopeId
    }
  }

  async deleteFile(input: { filePath: string }) {
    this.files.delete(input.filePath)
  }
}

function matchesWhere(item: Record<string, any>, where?: Record<string, unknown>) {
  return Object.entries(where ?? {}).every(([key, value]) => {
    if (value && typeof value === 'object' && '_type' in value && value._type === 'isNull') {
      return item[key] === null || item[key] === undefined
    }
    return item[key] === value
  })
}

describe('OfficeEditorService View authorization', () => {
  it('keeps each Agent registry separate from the View singleton and denies missing grants', () => {
    const grant = (owner: string) => ({ get: () => ({ owner, ensureDocument: jest.fn() }) })
    const view = Object.assign(Object.create(OfficeEditorService.prototype), { runtimeCapabilities: grant('view') })
    const alice = view.forAgent(grant('alice'))
    const bob = view.forAgent(grant('bob'))
    expect(alice.optionalCollaboration().owner).toBe('alice')
    expect(bob.optionalCollaboration().owner).toBe('bob')
    expect(view.forAgent(undefined).optionalCollaboration()).toBeUndefined()
    expect(view.optionalCollaboration().owner).toBe('view')
  })

  it('does not retry a missing View grant with worker or global authority', () => {
    const denied = () => { throw new Error('unexpected fallback') }
    const service = Object.assign(Object.create(OfficeEditorService.prototype), {
      runtimeCapabilities: { get: () => undefined },
      runtimeService: { createScopedApi: denied }
    })
    expect(service.optionalCollaboration()).toBeUndefined()
    const api = { ensureDocument: () => undefined }
    service.runtimeCapabilities.get = () => api
    expect(service.optionalCollaboration()).toBe(api)
  })
})
