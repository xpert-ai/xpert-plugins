import { PresentationStudioService } from './presentation-studio.service.js'
import { createPresentationYDoc, decodeYDoc, encodeYDoc, materializePresentationYDoc } from './presentation-yjs.js'
import type { PresentationDeckSpec } from './types.js'
import * as Y from 'yjs'
import { PresentationDeck } from './entities/index.js'

const availableExportCapabilities = () => ({
  getExportCapabilities: jest.fn().mockResolvedValue({
    html: { available: true },
    pdf: { available: true },
    pptx: { available: true }
  })
})

const sharingPolicyConfig = () => ({
  getSharePolicy: jest.fn().mockReturnValue({
    defaultAccessMode: 'public_link',
    allowedAccessModes: ['owner_only', 'workspace_all', 'organization_all', 'public_link'],
    allowAgentPublicSharing: true,
    allowWorkbenchPublicSharing: true
  }),
  resolveShareAccessMode: jest.fn((_scope, accessMode) => accessMode ?? 'public_link')
})

describe('PresentationStudioService export versioning', () => {
  it('creates the requested number of theme shell slides for a Workbench deck', async () => {
    const layouts = Array.from({ length: 6 }, (_, index) => `theme01_page${String(index + 1).padStart(3, '0')}`)
    const deckRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => ({ id: 'deck-shell', updatedAt: new Date(), ...value }))
    }
    const logRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => value)
    }
    const catalog = { scaffoldLayouts: jest.fn().mockResolvedValue(layouts) }
    const config = { get: jest.fn().mockReturnValue({ maxPageCount: 30 }) }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      logRepository as never,
      catalog as never,
      {} as never,
      config as never
    )

    const result = await service.createDeck({ xpertId: 'assistant-1' }, {
      title: 'Quarterly review',
      goal: 'Explain the quarter',
      themePack: 'theme01',
      pageCount: 6,
      initializeSlides: true
    })

    const saved = deckRepository.save.mock.calls[0][0]
    expect(catalog.scaffoldLayouts).toHaveBeenCalledWith({
      theme: 'theme01', pageCount: 6, seed: 'Quarterly review:Explain the quarter'
    })
    expect(saved.deckSpec.slides).toHaveLength(6)
    expect(saved.deckSpec.slides.map((slide: { layout: string }) => slide.layout)).toEqual(layouts)
    expect(saved.deckSpec.slides.every((slide: { status: string; props: Record<string, unknown> }) =>
      slide.status === 'active' && slide.props.__studioShell === true)).toBe(true)
    expect(saved.editorState.slideOrder).toHaveLength(6)
    expect(result).toMatchObject({ deckId: 'deck-shell', pageCount: 6, activeSlides: 6 })
  })

  it('keeps Agent-created decks empty for the existing generation workflow', async () => {
    const deckRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => ({ id: 'deck-agent', updatedAt: new Date(), ...value }))
    }
    const logRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => value)
    }
    const catalog = { scaffoldLayouts: jest.fn() }
    const config = { get: jest.fn().mockReturnValue({ maxPageCount: 30 }) }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      logRepository as never,
      catalog as never,
      {} as never,
      config as never
    )

    await service.createDeck({ xpertId: 'assistant-1' }, {
      title: 'Agent deck', goal: 'Generate content', themePack: 'theme01', pageCount: 6
    })

    expect(deckRepository.save.mock.calls[0][0].deckSpec.slides).toEqual([])
    expect(catalog.scaffoldLayouts).not.toHaveBeenCalled()
  })

  it('replaces a Workbench shell slide without increasing the requested page count', async () => {
    const spec: PresentationDeckSpec = {
      title: 'Shell deck', goal: 'Fill the placeholders', themePack: 'theme01' as const, pageCount: 3,
      slides: [
        { id: 'shell-1', layout: 'theme01_page001', status: 'active' as const, props: { __studioShell: true } },
        { id: 'shell-2', layout: 'theme01_page002', status: 'active' as const, props: { __studioShell: true } },
        { id: 'shell-3', layout: 'theme01_page003', status: 'active' as const, props: { __studioShell: true } }
      ]
    }
    const initial = encodeYDoc(createPresentationYDoc(spec))
    let persisted = {
      id: 'deck-shell', title: spec.title, goal: spec.goal, themePack: spec.themePack, status: 'draft',
      revision: 0, currentVersionNumber: 0, deckSpec: spec, editorState: materializePresentationYDoc(createPresentationYDoc(spec)).editorState,
      yjsStateBase64: initial.stateBase64, yjsStateVectorBase64: initial.stateVectorBase64, yjsUpdateCount: 0
    }
    const deckRepository = { findOne: jest.fn(async () => persisted) }
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'document-1' }),
      getDocumentState: jest.fn(async () => ({ updateBase64: persisted.yjsStateBase64, sequenceNumber: persisted.revision })),
      applyUpdate: jest.fn(async ({ updateBase64 }) => {
        const doc = decodeYDoc(persisted.yjsStateBase64)
        Y.applyUpdate(doc, Buffer.from(updateBase64, 'base64'))
        const encoded = encodeYDoc(doc)
        const materialized = materializePresentationYDoc(doc)
        persisted = {
          ...persisted,
          revision: persisted.revision + 1,
          deckSpec: materialized.spec,
          editorState: materialized.editorState,
          yjsStateBase64: encoded.stateBase64,
          yjsStateVectorBase64: encoded.stateVectorBase64,
          yjsUpdateCount: persisted.yjsUpdateCount + 1
        }
      })
    }
    const runtimeCapabilities = { get: jest.fn().mockReturnValue(collaboration) }
    const catalog = {
      requireLayout: jest.fn().mockResolvedValue({}),
      validateLayoutProps: jest.fn().mockResolvedValue({ warnings: [] })
    }
    const logRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      logRepository as never,
      catalog as never,
      {} as never,
      { get: jest.fn().mockReturnValue({ maxPageCount: 30 }) } as never,
      undefined,
      runtimeCapabilities as never
    )

    const result = await service.addSlide({ xpertId: 'assistant-1' }, {
      deckId: 'deck-shell',
      layout: 'theme01_page003',
      props: { title: 'Authored closing page' }
    })

    expect(result).toMatchObject({ slideId: 'shell-3', activeSlides: 3, revision: 1 })
    expect(persisted.deckSpec.slides).toHaveLength(3)
    expect(persisted.deckSpec.slides.find((slide) => slide.id === 'shell-3')?.props).toEqual({ title: 'Authored closing page' })
  })

  it('loads one idempotent 14-image theme gallery without creating a presentation deck', async () => {
    const deckRepository = {
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn()
    }
    const workspaceFiles = {
      uploadBuffer: jest.fn(async ({ originalName }) => ({
        filePath: `/storage/${originalName}`,
        workspacePath: `/workspace/${originalName}`,
        fileUrl: `https://xpert.test/files/${encodeURIComponent(originalName)}`,
        name: originalName,
        size: 1024,
        mimeType: 'image/png'
      }))
    }
    const runtimeCapabilities = { get: jest.fn().mockReturnValue(workspaceFiles) }
    const config = {
      get: jest.fn().mockReturnValue({
        maxPageCount: 30,
        maxAssetBytes: 100 * 1024 * 1024,
        maxDeckMediaBytes: 300 * 1024 * 1024
      })
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      config as never,
      undefined,
      runtimeCapabilities as never
    )
    const scope = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      userId: 'user-1',
      xpertId: 'assistant-1'
    }

    const first = await service.getThemePreviewGallery(scope)
    const second = await service.getThemePreviewGallery(scope)
    const guide = await service.getThemePreviewGuide(scope)

    expect(first).toBe(second)
    expect(first).toHaveLength(14)
    expect(workspaceFiles.uploadBuffer).toHaveBeenCalledTimes(14)
    expect(workspaceFiles.uploadBuffer).toHaveBeenNthCalledWith(1, expect.objectContaining({
      catalog: 'xperts',
      scopeId: 'assistant-1',
      folder: 'files/presentation-studio/theme-previews',
      originalName: 'theme01-轻拟态风.png'
    }))
    expect(first[0]).toMatchObject({
      themePack: 'theme01',
      displayName: '轻拟态风',
      fileUrl: expect.stringContaining('theme01-')
    })
    expect(first[13]).toMatchObject({
      themePack: 'theme14',
      displayName: '紫橙怪趣风'
    })
    expect(deckRepository.find).not.toHaveBeenCalled()
    expect(deckRepository.save).not.toHaveBeenCalled()
    expect(guide.markdown).toContain('**theme01 轻拟态风**')
    expect(guide.markdown).toContain('![theme14 紫橙怪趣风](https://xpert.test/files/')
    expect(guide.markdown.match(/!\[/g)).toHaveLength(14)
    expect(guide.files).toHaveLength(14)
    expect(guide.files.every((file) => file.fileUrl.startsWith('https://xpert.test/files/'))).toBe(true)
  })

  it('returns a scoped theme preview resource when Project uploads have no direct URL', async () => {
    const deckRepository = {
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn()
    }
    const workspaceFiles = {
      uploadBuffer: jest.fn(async ({ originalName }) => ({
        name: originalName,
        filePath: `files/presentation-studio/theme-previews/${originalName}`,
        workspacePath: `files/presentation-studio/theme-previews/${originalName}`,
        catalog: 'projects',
        scopeId: 'project-1',
        mimeType: 'image/png',
        size: 1024
      }))
    }
    const runtimeCapabilities = { get: jest.fn().mockReturnValue(workspaceFiles) }
    const config = {
      get: jest.fn().mockReturnValue({
        maxPageCount: 30,
        maxAssetBytes: 100 * 1024 * 1024,
        maxDeckMediaBytes: 300 * 1024 * 1024
      })
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      config as never,
      undefined,
      runtimeCapabilities as never
    )
    const scope = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      userId: 'user-1',
      projectId: 'project-1',
      workspaceFiles: {
        catalog: 'projects' as const,
        scopeId: 'project-1',
        projectId: 'project-1'
      }
    }

    const gallery = await service.getThemePreviewGallery(scope)
    const resource = await service.resolveThemePreviewFile(scope, 'theme01')

    await expect(service.getThemePreviewGuide(scope)).rejects.toThrow(
      'Theme preview direct URL is unavailable: theme01'
    )

    expect(gallery).toHaveLength(14)
    expect(gallery[0]).toMatchObject({
      themePack: 'theme01',
      fileKey: 'theme01'
    })
    expect(resource).toEqual({
      reference: expect.objectContaining({
        source: 'platform.workspace.files',
        tenantId: 'tenant-1',
        userId: 'user-1',
        catalog: 'projects',
        scopeId: 'project-1',
        projectId: 'project-1',
        filePath: 'files/presentation-studio/theme-previews/theme01-轻拟态风.png',
        workspacePath: 'files/presentation-studio/theme-previews/theme01-轻拟态风.png'
      }),
      fileName: 'theme01-轻拟态风.png',
      mimeType: 'image/png',
      size: 1024
    })
  })

  it('uses the scoped workspace files capability for personal Xpert theme previews', async () => {
    const workspaceFiles = {
      uploadBuffer: jest.fn(async ({ originalName }) => ({
        name: originalName,
        filePath: `files/presentation-studio/theme-previews/${originalName}`,
        workspacePath: `files/presentation-studio/theme-previews/${originalName}`,
        catalog: 'user-xperts',
        scopeId: 'xpert-1',
        mimeType: 'image/png',
        size: 1024
      }))
    }
    const scopedCapabilities = { get: jest.fn().mockReturnValue(workspaceFiles) }
    const runtimeService = { createScopedApi: jest.fn() }
    const config = {
      get: jest.fn().mockReturnValue({
        maxPageCount: 30,
        maxAssetBytes: 100 * 1024 * 1024,
        maxDeckMediaBytes: 300 * 1024 * 1024
      })
    }
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      config as never,
      undefined,
      scopedCapabilities as never,
      runtimeService as never
    )
    const scope = {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      userId: 'user-1',
      xpertId: 'xpert-1',
      conversationId: 'conversation-1',
      workspaceFiles: {
        catalog: 'user-xperts' as const,
        scopeId: 'xpert-1',
        xpertId: 'xpert-1',
        userId: 'user-1',
        isolateByUser: true
      }
    }

    await expect(service.getThemePreviewGallery(scope)).resolves.toHaveLength(14)

    expect(scopedCapabilities.get).toHaveBeenCalledWith(expect.objectContaining({ id: 'platform.workspace.files' }))
    expect(runtimeService.createScopedApi).not.toHaveBeenCalled()
  })

  it('filters deck lists by the current Xpert id', async () => {
    const deckRepository = {
      findAndCount: jest.fn().mockResolvedValue([[], 0])
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      {} as never
    )

    await service.searchDecks({
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      xpertId: 'assistant-1'
    }, {})

    expect(deckRepository.findAndCount).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workspaceId: 'workspace-1',
        assistantId: 'assistant-1'
      })
    }))
  })

  it('isolates personal Xpert deck queries by the current user', async () => {
    const deckRepository = {
      findAndCount: jest.fn().mockResolvedValue([[], 0])
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      {} as never
    )

    await service.searchDecks({
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      userId: 'user-1',
      xpertId: 'assistant-1',
      workspaceFiles: {
        catalog: 'user-xperts',
        scopeId: 'assistant-1',
        xpertId: 'assistant-1',
        userId: 'user-1',
        isolateByUser: true
      }
    }, {})

    expect(deckRepository.findAndCount).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        projectId: expect.objectContaining({ _type: 'isNull' }),
        assistantId: 'assistant-1',
        createdById: 'user-1'
      })
    }))
  })

  it('shares Project deck queries without filtering by creator', async () => {
    const deckRepository = {
      findAndCount: jest.fn().mockResolvedValue([[], 0])
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      {} as never,
      undefined,
      { require: () => ({ assertAssistant: jest.fn(), listReadable: jest.fn().mockResolvedValue([{ role: 'editor', archived: false, canManage: false }]) }) } as never
    )

    await service.searchDecks({
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      workspaceId: 'workspace-1',
      projectId: 'project-1',
      userId: 'user-2',
      xpertId: 'assistant-1',
      workspaceFiles: {
        catalog: 'projects',
        scopeId: 'project-1',
        projectId: 'project-1',
        userId: 'user-2',
        isolateByUser: false
      }
    }, {})

    const where = deckRepository.findAndCount.mock.calls[0][0].where
    expect(where).toEqual(expect.objectContaining({ projectId: 'project-1' }))
    expect(where).not.toHaveProperty('createdById')
    expect(where).not.toHaveProperty('assistantId')
  })

  it('excludes legacy theme preview decks from presentation search results', async () => {
    const standardDeck = {
      id: 'deck-1',
      title: 'Quarterly review',
      goal: 'Review results',
      themePack: 'theme01',
      status: 'draft',
      revision: 0,
      currentVersionNumber: 0,
      deckSpec: { kind: 'standard', pageCount: 0, slides: [] }
    }
    const legacyPreviewDeck = {
      ...standardDeck,
      id: 'preview-deck',
      title: 'ppt主题预览',
      deckSpec: { kind: 'theme_preview', pageCount: 14, slides: [] }
    }
    const service = new PresentationStudioService(
      { findAndCount: jest.fn().mockResolvedValue([[legacyPreviewDeck, standardDeck], 2]) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      {} as never
    )

    const result = await service.searchDecks({ xpertId: 'assistant-1' }, {})

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({ deckId: 'deck-1', kind: 'standard' })
    expect(result.total).toBe(1)
  })

  it('rejects a deck id that belongs to another Xpert', async () => {
    const deckRepository = {
      findOne: jest.fn().mockImplementation(({ where }) =>
        where.assistantId === 'assistant-owner' ? { id: where.id, assistantId: 'assistant-owner' } : null)
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    await expect(service.getDeck({ xpertId: 'assistant-other' }, 'deck-1'))
      .rejects.toThrow('Presentation deck was not found.')
    expect(deckRepository.findOne).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'deck-1', assistantId: 'assistant-other' })
    })
  })

  it('queues an immutable working snapshot without creating a deck version', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      title: 'Working deck',
      goal: 'Test explicit versions',
      themePack: 'theme01',
      status: 'draft',
      revision: 42,
      currentVersionNumber: 3,
      yjsUpdateCount: 7,
      checksum: 'working-checksum',
      editorState: { slideOrder: ['s1', 's2', 's3'], skippedSlides: [], deletedSlides: [], duplicatedSlides: [], text: {}, props: {}, preview: {} },
      deckSpec: {
        title: 'Working deck', goal: 'Test explicit versions', themePack: 'theme01', pageCount: 3,
        slides: [
          { id: 's1', layout: 'theme01_page001', status: 'active', props: {} },
          { id: 's2', layout: 'theme01_page002', status: 'active', props: {} },
          { id: 's3', layout: 'theme01_page003', status: 'active', props: {} }
        ]
      }
    }
    const deckRepository = { findOne: jest.fn().mockResolvedValue(deck), manager: { transaction: jest.fn() } }
    const versionRepository = {
      create: jest.fn((value) => ({ ...value })),
      findOne: jest.fn(),
      save: jest.fn()
    }
    let savedExport: Record<string, unknown> | undefined
    const exportRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => {
        savedExport = { ...value, id: value.id ?? 'b06d4bbd-9659-4496-b051-300900ab6c0d' }
        return savedExport
      })
    }
    const queue = { enqueue: jest.fn().mockResolvedValue({ jobId: 'presentation-studio-b06d4bbd-9659-4496-b051-300900ab6c0d' }) }
    const catalog = { requireLayout: jest.fn().mockResolvedValue({}) }
    const config = { get: jest.fn().mockReturnValue({ maxPageCount: 30 }) }
    const service = new PresentationStudioService(
      deckRepository as never,
      versionRepository as never,
      {} as never,
      {} as never,
      exportRepository as never,
      {} as never,
      catalog as never,
      availableExportCapabilities() as never,
      config as never,
      queue as never
    )

    const result = await service.requestExport({}, {
      deckId: deck.id,
      kind: 'pdf',
      expectedRevision: deck.revision
    })

    expect(result).toMatchObject({ versionId: null, workingRevision: 42, status: 'queued' })
    expect(versionRepository.save).not.toHaveBeenCalled()
    expect(deckRepository.manager.transaction).not.toHaveBeenCalled()
    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'presentation-studio-b06d4bbd-9659-4496-b051-300900ab6c0d',
      payload: { exportId: 'b06d4bbd-9659-4496-b051-300900ab6c0d' },
      executionPool: 'sandbox-browser',
      scopeKey: 'system:global',
      removeOnComplete: { age: 24 * 60 * 60, count: 100 },
      removeOnFail: { age: 7 * 24 * 60 * 60, count: 100 }
    }))
    expect(String(queue.enqueue.mock.calls[0][0].jobId)).not.toContain(':')
    expect(savedExport).toMatchObject({ versionId: 'working-r42', checksum: 'working-checksum' })
  })

  it.each([
    {
      label: 'Agent',
      deckScope: { workspaceId: 'workspace-1', projectId: null, assistantId: 'assistant-1' },
      expectedWorkspace: { catalog: 'xperts', scopeId: 'assistant-1' }
    },
    {
      label: 'Project',
      deckScope: { workspaceId: 'workspace-1', projectId: 'project-1', assistantId: null },
      expectedWorkspace: { catalog: 'projects', scopeId: 'project-1' }
    }
  ])('restores the complete $label scope while processing a queued export', async ({ deckScope, expectedWorkspace }) => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      ...deckScope,
      title: 'Queued export',
      themePack: 'theme01'
    }
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      tenantId: deck.tenantId,
      organizationId: deck.organizationId,
      workspaceId: deck.workspaceId,
      projectId: deck.projectId,
      userId: 'user-1',
      deckId: deck.id,
      versionId: 'version-1',
      kind: 'html',
      status: 'queued',
      progress: 0,
      stage: 'queued',
      checksum: 'version-checksum',
      fileName: 'queued-export.html'
    }
    const version = { id: item.versionId, deckId: deck.id, checksum: item.checksum }
    const deckRepository = { findOne: jest.fn().mockResolvedValue(deck) }
    const versionRepository = { findOne: jest.fn().mockResolvedValue(version) }
    const assetRepository = { find: jest.fn().mockResolvedValue([]) }
    const exportRepository = {
      findOne: jest.fn().mockImplementation(async () => item),
      save: jest.fn(async (value) => value)
    }
    const renderer = {
      renderVersion: jest.fn().mockResolvedValue({ directory: '/tmp/presentation-export' }),
      exportRendered: jest.fn().mockResolvedValue({
        buffer: Buffer.from('<html></html>'),
        mimeType: 'text/html',
        report: { renderer: 'test' }
      }),
      cleanup: jest.fn().mockResolvedValue(undefined)
    }
    const workspaceFiles = {
      uploadBuffer: jest.fn().mockResolvedValue({
        filePath: 'files/presentation-studio/queued-export.html',
        workspacePath: '/workspace/queued-export.html',
        fileUrl: 'https://xpert.test/files/queued-export.html',
        name: 'queued-export.html',
        mimeType: 'text/html',
        size: 13
      })
    }
    const runtimeCapabilities = { get: jest.fn().mockReturnValue(workspaceFiles) }
    const createScopedApi = jest.fn(() => ({ capabilities: runtimeCapabilities }))
    const service = new PresentationStudioService(
      deckRepository as never,
      versionRepository as never,
      {} as never,
      assetRepository as never,
      exportRepository as never,
      {} as never,
      {} as never,
      renderer as never,
      { get: jest.fn().mockReturnValue({ exportBackend: 'local' }) } as never,
      undefined,
      undefined,
      { createScopedApi } as never
    )

    await service.processExportJob(
      { exportId: item.id },
      {
        pluginName: '@xpert-ai/plugin-presentation-studio',
        queueName: 'presentation-studio.export',
        jobName: 'render',
        scopeKey: 'system:global',
        tenantId: deck.tenantId,
        organizationId: deck.organizationId,
        userId: item.userId
      }
    )

    expect(createScopedApi).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: deck.tenantId, organizationId: deck.organizationId, userId: item.userId, projectId: deck.projectId
    }))
    const deckWhere = deckRepository.findOne.mock.calls[0][0].where
    expect(deckWhere).toEqual(expect.objectContaining({
      id: deck.id,
      tenantId: deck.tenantId,
      organizationId: deck.organizationId,
      ...(deck.projectId ? { projectId: deck.projectId } : { workspaceId: deck.workspaceId })
    }))
    if (deck.projectId) expect(deckWhere).not.toHaveProperty('workspaceId')
    expect(workspaceFiles.uploadBuffer).toHaveBeenCalledWith(expect.objectContaining(expectedWorkspace))
    expect(exportRepository.save).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'succeeded',
      stage: 'complete',
      progress: 100
    }))
  })

  it('does not create or enqueue a browser export when the OSS runtime worker is unavailable', async () => {
    const deck = { id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e', revision: 42 }
    const deckRepository = { findOne: jest.fn().mockResolvedValue(deck) }
    const exportRepository = { create: jest.fn(), save: jest.fn() }
    const queue = { enqueue: jest.fn() }
    const renderer = {
      getExportCapabilities: jest.fn().mockResolvedValue({
        html: { available: true },
        pdf: {
          available: false,
          reason: 'PROVIDER_UNAVAILABLE',
          message: 'The OSS base deployment intentionally does not include a Sandbox Runtime worker. HTML remains available.'
        },
        pptx: { available: false, reason: 'PROVIDER_UNAVAILABLE' }
      })
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      {} as never,
      {} as never,
      renderer as never,
      {} as never,
      queue as never
    )

    await expect(service.requestExport({}, {
      deckId: deck.id,
      kind: 'pdf',
      expectedRevision: deck.revision
    })).rejects.toThrow('OSS base deployment intentionally does not include')

    expect(exportRepository.create).not.toHaveBeenCalled()
    expect(exportRepository.save).not.toHaveBeenCalled()
    expect(queue.enqueue).not.toHaveBeenCalled()
  })

  it('returns a backend collaboration URL with the one-deck session', async () => {
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1' }),
      createSession: jest.fn().mockResolvedValue({
        sessionId: 'session-1', clientKey: 'client-key-1', documentId: 'collaboration-document-1',
        namespace: '/api/collaboration', connectionUrl: 'http://localhost:3333/api/collaboration', access: 'write',
        actor: { presenceId: 'user-1', displayName: 'Ada', color: '#111827', actorType: 'user' }, expiresAt: Date.now() + 600_000
      })
    }
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      { get: jest.fn().mockReturnValue(collaboration) } as never
    )

    const session = await service.createCollabSession({}, '97aab7a0-f241-49a8-b52a-88cb6eb84c8e')

    expect(session.connectionUrl).toBe('http://localhost:3333/api/collaboration')
    expect(session.documentId).toBe('collaboration-document-1')
  })

  it.each([
    {
      name: 'Project',
      scope: {
        tenantId: 'tenant-1', organizationId: 'org-1', workspaceId: 'workspace-1', projectId: 'project-1',
        userId: 'user-1', conversationId: 'conversation-1'
      }
    },
    {
      name: 'personal Xpert',
      scope: {
        tenantId: 'tenant-1', organizationId: 'org-1', workspaceId: 'workspace-1', xpertId: 'xpert-1',
        assistantId: 'xpert-1', userId: 'user-1', conversationId: 'conversation-1'
      }
    }
  ])('uses the scoped collaboration capability for $name hosts', async ({ scope }) => {
    const scopedCollaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'scoped-document-1' }),
      createSession: jest.fn().mockResolvedValue({ documentId: 'scoped-document-1', access: 'write' })
    }
    const scopedCapabilities = { get: jest.fn().mockReturnValue(scopedCollaboration) }
    const runtimeService = { createScopedApi: jest.fn() }
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      scopedCapabilities as never,
      runtimeService as never
    )

    const session = await service.createCollabSession(scope, '97aab7a0-f241-49a8-b52a-88cb6eb84c8e')

    expect(runtimeService.createScopedApi).not.toHaveBeenCalled()
    expect(scopedCapabilities.get).toHaveBeenCalledWith(expect.objectContaining({ id: 'platform.collaboration' }))
    expect(scopedCollaboration.ensureDocument).toHaveBeenCalled()
    expect(session.documentId).toBe('scoped-document-1')
  })

  it('requests a read-only collaboration session when the host scope cannot edit', async () => {
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1' }),
      createSession: jest.fn(async (input) => ({
        sessionId: 'session-1',
        documentId: input.documentId,
        access: input.access
      }))
    }
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      { get: jest.fn().mockReturnValue(collaboration) } as never
    )

    const session = await service.createCollabSession(
      { collaborationAccess: 'read' },
      '97aab7a0-f241-49a8-b52a-88cb6eb84c8e'
    )

    expect(collaboration.createSession).toHaveBeenCalledWith({
      documentId: 'collaboration-document-1',
      access: 'read'
    })
    expect(session.access).toBe('read')
  })

  it('uses the platform collaboration actor identity', async () => {
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1' }),
      createSession: jest.fn().mockResolvedValue({
        sessionId: 'session-1', clientKey: 'client-key-1', documentId: 'collaboration-document-1',
        namespace: '/api/collaboration', connectionUrl: 'http://localhost:3333/api/collaboration', access: 'write',
        actor: { presenceId: 'user-1', displayName: 'Ada Lovelace', color: '#111827', actorType: 'user', avatarUrl: 'https://example.com/avatar.png' },
        expiresAt: Date.now() + 600_000
      })
    }
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      { get: jest.fn().mockReturnValue(collaboration) } as never
    )

    const session = await service.createCollabSession(
      { tenantId: 'tenant-1', userId: 'user-1' },
      '97aab7a0-f241-49a8-b52a-88cb6eb84c8e'
    )

    expect(session.actor).toMatchObject({
      displayName: 'Ada Lovelace',
      avatarUrl: 'https://example.com/avatar.png'
    })
  })

  it('stores agent awareness in the same deck awareness scope and filters stale entries', async () => {
    const collaboration = {
      ensureDocument: jest.fn().mockResolvedValue({ id: 'collaboration-document-1' }),
      upsertVirtualPresence: jest.fn().mockResolvedValue({ clientId: 'agent-1', actorType: 'agent' })
    }
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      { get: jest.fn().mockReturnValue(collaboration) } as never
    )
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1', agentKey: 'Deck Agent', conversationId: 'conversation-1' }
    const deckId = '97aab7a0-f241-49a8-b52a-88cb6eb84c8e'
    const actor = service.createAgentCollabActor(scope, deckId)

    await service.publishAgentAwareness(scope, deckId, actor, {
      protocolVersion: 2,
      mode: 'edit',
      status: 'editing',
      toolName: 'presentation_patch_slide',
      operationLabel: 'Editing slide',
      slideId: 'slide-1',
      focus: { kind: 'text', key: 'text:slide-1:title' }
    })
    expect(collaboration.upsertVirtualPresence).toHaveBeenCalledWith(expect.objectContaining({
      documentId: 'collaboration-document-1',
      actor: expect.objectContaining({ actorType: 'agent', displayName: 'Deck Agent' }),
      presence: expect.objectContaining({ pageId: 'slide-1', status: 'editing', toolName: 'presentation_patch_slide' })
    }))
  })

  it('creates distinct stable agent presence ids per conversation and deck', () => {
    const service = new PresentationStudioService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )
    const deckId = '97aab7a0-f241-49a8-b52a-88cb6eb84c8e'
    const first = service.createAgentCollabActor({ assistantId: 'assistant-1', agentKey: 'Deck Agent', conversationId: 'conversation-1' }, deckId)
    const second = service.createAgentCollabActor({ assistantId: 'assistant-1', agentKey: 'Deck Agent', conversationId: 'conversation-2' }, deckId)
    const again = service.createAgentCollabActor({ assistantId: 'assistant-1', agentKey: 'Deck Agent', conversationId: 'conversation-1' }, deckId)

    expect(first.presenceId).toBe(again.presenceId)
    expect(first.presenceId).not.toBe(second.presenceId)
    expect(first.actorType).toBe('agent')
  })

  it('reconciles a removed managed queue job to a failed export', async () => {
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      versionId: 'working-r42',
      kind: 'pdf',
      status: 'queued',
      jobId: 'presentation-studio-b06d4bbd-9659-4496-b051-300900ab6c0d',
      progress: 0,
      stage: 'queued',
      checksum: 'working-checksum'
    }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValue(item),
      save: jest.fn(async (value) => value)
    }
    const queue = { getJob: jest.fn().mockResolvedValue(null) }
    const service = new PresentationStudioService(
      { findOne: jest.fn().mockResolvedValue({ id: item.deckId }) } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      {} as never,
      queue as never
    )

    const result = await service.getExport({}, item.id)

    expect(result).toMatchObject({ status: 'failed', stage: 'queue-missing' })
    expect(exportRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      errorMessage: 'Managed queue job was not found before the export completed.'
    }))
  })

  it('persists the Managed Queue failure reason when reconciling a failed export', async () => {
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      versionId: 'working-r42',
      kind: 'pdf',
      status: 'queued',
      jobId: 'presentation-studio-b06d4bbd-9659-4496-b051-300900ab6c0d',
      progress: 0,
      stage: 'queued',
      checksum: 'working-checksum'
    }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValue(item),
      save: jest.fn(async (value) => value)
    }
    const queue = {
      getJob: jest.fn().mockResolvedValue({
        state: 'failed',
        failedReason: 'Presentation deck was not found.',
        attemptsMade: 3
      })
    }
    const service = new PresentationStudioService(
      { findOne: jest.fn().mockResolvedValue({ id: item.deckId }) } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      {} as never,
      queue as never
    )

    const result = await service.getExport({}, item.id)

    expect(result).toMatchObject({
      status: 'failed',
      stage: 'queue-failed',
      errorMessage: 'Presentation deck was not found.'
    })
  })

  it('reconciles queue state while loading Workbench deck details', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e', title: 'Queue state deck', goal: 'Show failed exports',
      themePack: 'theme01', status: 'draft', revision: 1, currentVersionNumber: 0,
      deckSpec: { title: 'Queue state deck', goal: 'Show failed exports', themePack: 'theme01', pageCount: 1, slides: [] }
    }
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d', deckId: deck.id, versionId: 'working-r1', kind: 'html',
      status: 'queued', jobId: 'presentation-studio-b06d4bbd-9659-4496-b051-300900ab6c0d', progress: 0,
      stage: 'queued', checksum: 'working-checksum'
    }
    const exportRepository = {
      find: jest.fn().mockResolvedValue([item]),
      findOne: jest.fn().mockResolvedValue(item),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      { findOne: jest.fn().mockResolvedValue(deck) } as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
      exportRepository as never,
      {} as never,
      {} as never,
      availableExportCapabilities() as never,
      sharingPolicyConfig() as never,
      { getJob: jest.fn().mockResolvedValue(null) } as never
    )

    const result = await service.getDeck({}, deck.id, false)

    expect(result.exports).toEqual([expect.objectContaining({ status: 'failed', stage: 'queue-missing' })])
  })

  it('deletes a deck version and moves the current pointer to the latest remaining version', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      currentVersionId: 'version-3',
      currentVersionNumber: 3
    }
    const deletedVersion = {
      id: 'version-3',
      deckId: deck.id,
      versionNumber: 3
    }
    const remainingVersion = {
      id: 'version-2',
      deckId: deck.id,
      versionNumber: 2
    }
    const deckRepository = {
      findOne: jest.fn().mockResolvedValue(deck),
      save: jest.fn(async (value) => value)
    }
    const versionRepository = {
      findOne: jest.fn().mockResolvedValue(deletedVersion),
      find: jest.fn().mockResolvedValue([remainingVersion]),
      delete: jest.fn().mockResolvedValue({ affected: 1 })
    }
    const logRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      deckRepository as never,
      versionRepository as never,
      {} as never,
      {} as never,
      {} as never,
      logRepository as never,
      {} as never,
      {} as never,
      {} as never
    )

    const result = await service.deleteVersion({}, deck.id, deletedVersion.id)

    expect(versionRepository.delete).toHaveBeenCalled()
    expect(deckRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      currentVersionId: remainingVersion.id,
      currentVersionNumber: remainingVersion.versionNumber
    }))
    expect(logRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'version_deleted' }))
    expect(result).toMatchObject({
      deletedVersionId: deletedVersion.id,
      currentVersionId: remainingVersion.id,
      currentVersionNumber: remainingVersion.versionNumber
    })
  })

  it('deletes an export record and removes the uploaded artifact when available', async () => {
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      versionId: 'working-r42',
      kind: 'html',
      status: 'running',
      jobId: 'presentation-studio-b06d4bbd-9659-4496-b051-300900ab6c0d',
      fileReference: {
        reference: {
          source: 'workspace-files',
          filePath: 'workspace://presentations/export.html',
          scope: { workspaceId: 'workspace-1' }
        }
      }
    }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValue(item),
      delete: jest.fn().mockResolvedValue({ affected: 1 })
    }
    const queue = { cancel: jest.fn().mockResolvedValue({ success: true }) }
    const workspaceFiles = { deleteFile: jest.fn().mockResolvedValue(undefined) }
    const runtimeCapabilities = { get: jest.fn().mockReturnValue(workspaceFiles) }
    const logRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      { findOne: jest.fn().mockResolvedValue({ id: item.deckId }) } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      logRepository as never,
      {} as never,
      {} as never,
      {} as never,
      queue as never,
      runtimeCapabilities as never
    )

    const result = await service.deleteExport({}, item.id)

    expect(queue.cancel).toHaveBeenCalledWith({ jobId: item.jobId, executionPool: 'default' })
    expect(workspaceFiles.deleteFile).toHaveBeenCalledWith(expect.objectContaining({ filePath: item.fileReference.reference.filePath }))
    expect(exportRepository.delete).toHaveBeenCalled()
    expect(logRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'export_deleted' }))
    expect(result).toMatchObject({ exportId: item.id, fileDeleted: true })
  })

  it('creates an Artifact link for a completed HTML export', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      title: 'Shared deck',
      goal: 'Share an HTML presentation'
    }
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: deck.id,
      versionId: 'version-1',
      kind: 'html',
      status: 'succeeded',
      progress: 100,
      checksum: 'html-checksum',
      fileName: 'shared-deck.html',
      mimeType: 'text/html',
      size: 128,
      fileReference: {
        reference: {
          source: 'platform.workspace.files',
          filePath: 'files/presentation-studio/export.html',
          workspacePath: '/workspace/export.html'
        },
        sha256: 'sha256',
        fileName: 'shared-deck.html',
        mimeType: 'text/html',
        size: 128
      }
    }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValue(item),
      save: jest.fn(async (value) => value)
    }
    const artifacts = {
      createArtifact: jest.fn().mockResolvedValue({ id: 'artifact-1' }),
      createArtifactVersion: jest.fn().mockResolvedValue({ id: 'artifact-version-1', versionNumber: 1 }),
      createArtifactLink: jest.fn().mockResolvedValue({
        id: 'artifact-link-1',
        publicUrl: 'https://xpert.test/artifacts/share/AbCdEfGhJkMn',
        versionMode: 'version',
        accessMode: 'public_link'
      }),
      revokeArtifactLink: jest.fn()
    }
    const runtimeCapabilities = {
      has: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts'),
      get: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts' ? artifacts : undefined)
    }
    const logRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      {
        findOne: jest.fn().mockResolvedValue(deck),
        manager: { transaction: async (work: (manager: object) => Promise<unknown>) => work({
          getRepository: (entity: object) => entity === PresentationDeck
            ? { findOneOrFail: jest.fn().mockResolvedValue(deck) }
            : { ...exportRepository, findOneOrFail: jest.fn().mockResolvedValue(item) }
        }) }
      } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      logRepository as never,
      {} as never,
      {} as never,
      sharingPolicyConfig() as never,
      undefined,
      runtimeCapabilities as never
    )

    const result = await service.shareHtmlExport({ tenantId: 'tenant-1', organizationId: 'org-1' }, {
      deckId: deck.id,
      exportId: item.id,
      versionMode: 'latest',
      accessMode: 'public_link'
    })

    expect(artifacts.createArtifact).toHaveBeenCalledWith(expect.objectContaining({
      source: expect.objectContaining({
        pluginName: '@xpert-ai/plugin-presentation-studio',
        resourceType: 'presentation_deck_html',
        resourceId: deck.id
      }),
      kind: 'html'
    }))
    expect(artifacts.createArtifactVersion).toHaveBeenCalledWith(expect.objectContaining({
      artifactId: 'artifact-1',
      workspaceFileRef: item.fileReference.reference,
      mimeType: 'text/html',
      checksum: item.checksum
    }))
    expect(artifacts.createArtifactLink).toHaveBeenCalledWith(expect.objectContaining({
      artifactId: 'artifact-1',
      versionMode: 'version',
      access: expect.objectContaining({ mode: 'public_link', userConfirmedPublicLink: true }),
      presentation: expect.objectContaining({ disposition: 'inline', allowDownload: false, safeHtmlProfile: 'interactive' })
    }))
    expect(exportRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      artifactId: 'artifact-1',
      artifactVersionId: 'artifact-version-1',
      artifactLinkId: 'artifact-link-1',
      artifactPublicUrl: 'https://xpert.test/artifacts/share/AbCdEfGhJkMn'
    }))
    expect(logRepository.create).toHaveBeenCalledWith(expect.objectContaining({ action: 'export_shared' }))
    expect(result).toMatchObject({
      publicUrl: 'https://xpert.test/artifacts/share/AbCdEfGhJkMn',
      shareUrl: 'https://xpert.test/artifacts/share/AbCdEfGhJkMn'
    })
  })

  it('does not reuse UUID Artifact share links when copying a share link', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      title: 'Shared deck',
      goal: 'Share an HTML presentation'
    }
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: deck.id,
      versionId: 'version-1',
      kind: 'html',
      status: 'succeeded',
      progress: 100,
      checksum: 'html-checksum',
      fileName: 'shared-deck.html',
      mimeType: 'text/html',
      size: 128,
      artifactLinkId: 'uuid-link',
      artifactLinkVersionMode: 'latest',
      artifactLinkAccessMode: 'public_link',
      artifactPublicUrl: 'https://xpert.test/artifacts/share/68417089-6dfd-4667-9bc3-5ae82068ce06',
      artifactVersionId: 'artifact-version-1',
      fileReference: {
        reference: {
          source: 'platform.workspace.files',
          filePath: 'files/presentation-studio/export.html',
          workspacePath: '/workspace/export.html'
        },
        sha256: 'sha256',
        fileName: 'shared-deck.html',
        mimeType: 'text/html',
        size: 128
      }
    }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValue(item),
      save: jest.fn(async (value) => value)
    }
    const artifacts = {
      createArtifact: jest.fn().mockResolvedValue({ id: 'artifact-1' }),
      createArtifactVersion: jest.fn(),
      createArtifactLink: jest.fn().mockResolvedValue({
        id: 'artifact-link-1',
        publicUrl: 'https://xpert.test/artifacts/share/QwErTy234567',
        versionMode: 'version',
        accessMode: 'public_link'
      }),
      revokeArtifactLink: jest.fn()
    }
    const runtimeCapabilities = {
      has: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts'),
      get: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts' ? artifacts : undefined)
    }
    const logRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      {
        findOne: jest.fn().mockResolvedValue(deck),
        manager: { transaction: async (work: (manager: object) => Promise<unknown>) => work({
          getRepository: (entity: object) => entity === PresentationDeck
            ? { findOneOrFail: jest.fn().mockResolvedValue(deck) }
            : { ...exportRepository, findOneOrFail: jest.fn().mockResolvedValue(item) }
        }) }
      } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      logRepository as never,
      {} as never,
      {} as never,
      sharingPolicyConfig() as never,
      undefined,
      runtimeCapabilities as never
    )

    const result = await service.shareHtmlExport({ tenantId: 'tenant-1', organizationId: 'org-1' }, {
      deckId: deck.id,
      exportId: item.id,
      versionMode: 'latest',
      accessMode: 'public_link'
    })

    expect(artifacts.revokeArtifactLink).toHaveBeenCalledWith('uuid-link')
    expect(artifacts.createArtifactVersion).not.toHaveBeenCalled()
    expect(artifacts.createArtifactLink).toHaveBeenCalled()
    expect(exportRepository.save).toHaveBeenLastCalledWith(expect.objectContaining({
      artifactLinkId: 'artifact-link-1',
      artifactPublicUrl: 'https://xpert.test/artifacts/share/QwErTy234567'
    }))
    expect(result).toMatchObject({
      publicUrl: 'https://xpert.test/artifacts/share/QwErTy234567',
      shareUrl: 'https://xpert.test/artifacts/share/QwErTy234567'
    })
  })

  it('replaces an existing latest link when an Agent requests a fixed-version workspace share', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      title: 'Already shared deck',
      goal: 'Keep the user-confirmed public link'
    }
    const publicUrl = 'https://xpert.test/artifacts/share/AbCdEfGhJkMn'
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: deck.id,
      versionId: 'version-1',
      kind: 'html',
      status: 'succeeded',
      progress: 100,
      checksum: 'html-checksum',
      fileName: 'shared-deck.html',
      mimeType: 'text/html',
      size: 128,
      artifactLinkId: 'public-link-1',
      artifactLinkVersionMode: 'latest',
      artifactLinkAccessMode: 'public_link',
      artifactPublicUrl: publicUrl,
      artifactVersionId: 'artifact-version-1',
      fileReference: {
        reference: {
          source: 'platform.workspace.files',
          filePath: 'files/presentation-studio/export.html',
          workspacePath: '/workspace/export.html'
        },
        sha256: 'sha256',
        fileName: 'shared-deck.html',
        mimeType: 'text/html',
        size: 128
      }
    }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValue(item),
      save: jest.fn(async (value) => value)
    }
    const artifacts = {
      createArtifact: jest.fn().mockResolvedValue({ id: 'artifact-1' }),
      createArtifactVersion: jest.fn(),
      createArtifactLink: jest.fn().mockResolvedValue({
        id: 'workspace-link-1',
        publicUrl: 'https://xpert.test/artifacts/share/WsPaCe123456',
        versionMode: 'version',
        accessMode: 'workspace_all'
      }),
      revokeArtifactLink: jest.fn()
    }
    const runtimeCapabilities = {
      has: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts'),
      get: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts' ? artifacts : undefined)
    }
    const logRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const service = new PresentationStudioService(
      {
        findOne: jest.fn().mockResolvedValue(deck),
        manager: { transaction: async (work: (manager: object) => Promise<unknown>) => work({
          getRepository: (entity: object) => entity === PresentationDeck
            ? { findOneOrFail: jest.fn().mockResolvedValue(deck) }
            : { ...exportRepository, findOneOrFail: jest.fn().mockResolvedValue(item) }
        }) }
      } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      logRepository as never,
      {} as never,
      {} as never,
      sharingPolicyConfig() as never,
      undefined,
      runtimeCapabilities as never
    )

    const result = await service.shareHtmlExport({ tenantId: 'tenant-1', organizationId: 'org-1' }, {
      deckId: deck.id,
      exportId: item.id,
      versionMode: 'latest',
      accessMode: 'workspace_all',
      actor: 'agent',
      preserveExistingLink: true
    })

    expect(artifacts.revokeArtifactLink).toHaveBeenCalledWith('public-link-1')
    expect(artifacts.createArtifactLink).toHaveBeenCalledWith(expect.objectContaining({
      versionMode: 'version',
      access: expect.objectContaining({ mode: 'workspace_all' }),
      presentation: expect.objectContaining({ allowDownload: false })
    }))
    expect(result).toMatchObject({
      publicUrl: 'https://xpert.test/artifacts/share/WsPaCe123456',
      accessMode: 'workspace_all'
    })
  })

  it('revokes the active HTML Artifact link without deleting the export', async () => {
    const deck = { id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e' }
    const item = {
      id: 'b06d4bbd-9659-4496-b051-300900ab6c0d',
      deckId: deck.id,
      versionId: 'version-1',
      kind: 'html',
      artifactLinkId: 'artifact-link-1',
      artifactLinkVersionMode: 'version',
      artifactLinkAccessMode: 'public_link',
      artifactPublicUrl: 'https://xpert.test/artifacts/share/AbCdEfGhJkMn',
      artifactSharedAt: new Date()
    }
    const exportRepository = {
      find: jest.fn().mockResolvedValue([item]),
      save: jest.fn(async (value) => value)
    }
    const artifacts = { revokeArtifactLink: jest.fn().mockResolvedValue({ id: item.artifactLinkId }) }
    const runtimeCapabilities = {
      has: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts'),
      get: jest.fn((key: string | { id: string }) => (typeof key === 'string' ? key : key.id) === 'platform.artifacts' ? artifacts : undefined)
    }
    const logRepository = { create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
    const service = new PresentationStudioService(
      { findOne: jest.fn().mockResolvedValue(deck) } as never,
      {} as never,
      {} as never,
      {} as never,
      exportRepository as never,
      logRepository as never,
      {} as never,
      {} as never,
      sharingPolicyConfig() as never,
      undefined,
      runtimeCapabilities as never
    )

    await expect(service.revokeDeckHtmlShare({ organizationId: 'org-1' }, deck.id, 'workbench')).resolves.toMatchObject({
      deckId: deck.id,
      exportId: item.id,
      revoked: true
    })
    expect(artifacts.revokeArtifactLink).toHaveBeenCalledWith('artifact-link-1')
    expect(exportRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      artifactLinkId: null,
      artifactPublicUrl: null,
      artifactSharedAt: null
    }))
  })

  it('queues an HTML export when sharing a deck without a completed HTML export', async () => {
    const deck = {
      id: '97aab7a0-f241-49a8-b52a-88cb6eb84c8e',
      title: 'Deck without HTML',
      goal: 'Share after export',
      themePack: 'theme01',
      status: 'draft',
      revision: 8,
      currentVersionNumber: 0,
      yjsUpdateCount: 0,
      checksum: 'deck-checksum',
      editorState: { slideOrder: ['s1', 's2', 's3'], skippedSlides: [], deletedSlides: [], duplicatedSlides: [], text: {}, props: {}, preview: {} },
      deckSpec: {
        title: 'Deck without HTML', goal: 'Share after export', themePack: 'theme01', pageCount: 3,
        slides: [
          { id: 's1', layout: 'theme01_page001', status: 'active', props: {} },
          { id: 's2', layout: 'theme01_page002', status: 'active', props: {} },
          { id: 's3', layout: 'theme01_page003', status: 'active', props: {} }
        ]
      }
    }
    const deckRepository = { findOne: jest.fn().mockResolvedValue(deck), manager: { transaction: jest.fn() } }
    const versionRepository = { create: jest.fn((value) => ({ ...value })) }
    const exportRecord = { id: 'export-html-1', deckId: deck.id, kind: 'html', status: 'queued', progress: 0 }
    const exportRepository = {
      findOne: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null),
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => ({ ...value, id: value.id ?? exportRecord.id }))
    }
    const queue = { enqueue: jest.fn().mockResolvedValue({ jobId: 'presentation-studio-export-html-1' }) }
    const catalog = { requireLayout: jest.fn().mockResolvedValue({}) }
    const config = { get: jest.fn().mockReturnValue({ maxPageCount: 30 }), ...sharingPolicyConfig() }
    const service = new PresentationStudioService(
      deckRepository as never,
      versionRepository as never,
      {} as never,
      {} as never,
      exportRepository as never,
      {} as never,
      catalog as never,
      {} as never,
      config as never,
      queue as never
    )

    const result = await service.shareDeckHtmlExport({}, {
      deckId: deck.id,
      expectedRevision: deck.revision,
      versionMode: 'latest',
      accessMode: 'public_link'
    })

    expect(exportRepository.findOne).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ kind: 'html', status: 'succeeded', checksum: deck.checksum })
    }))
    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      queueName: 'presentation-studio.export',
      jobName: 'render'
    }))
    expect(result).toMatchObject({
      exportId: 'export-html-1',
      kind: 'html',
      status: 'queued',
      sharePending: true,
      publicUrl: null
    })
  })
})

describe('PresentationStudioService View authorization', () => {
  it('keeps each Agent registry separate from the View singleton and denies missing grants', () => {
    const grant = (owner: string) => ({ get: () => ({ owner, ensureDocument: jest.fn() }) })
    const view = Object.assign(Object.create(PresentationStudioService.prototype), { runtimeCapabilities: grant('view') })
    const alice = view.forAgent(grant('alice'))
    const bob = view.forAgent(grant('bob'))
    expect(alice.resolveCollaboration().owner).toBe('alice')
    expect(bob.resolveCollaboration().owner).toBe('bob')
    expect(view.forAgent(undefined).resolveCollaboration()).toBeUndefined()
    expect(view.resolveCollaboration().owner).toBe('view')
  })

  it('does not retry a missing View grant with worker or global authority', () => {
    const denied = () => { throw new Error('unexpected fallback') }
    const service = Object.assign(Object.create(PresentationStudioService.prototype), {
      runtimeCapabilities: { get: () => undefined },
      runtimeService: { createScopedApi: denied }
    })
    expect(service.resolveCollaboration()).toBeUndefined()
    const api = { ensureDocument: () => undefined }
    service.runtimeCapabilities.get = () => api
    expect(service.resolveCollaboration()).toBe(api)
  })
})
