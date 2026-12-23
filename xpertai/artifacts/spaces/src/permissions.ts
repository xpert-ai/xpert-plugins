import {
  ArtifactLibraryRuntimeCapability,
  ArtifactsRuntimeCapability,
  AssistantMiddlewareAccessRuntimeCapability,
  ConnectorDocumentsRuntimeCapability,
  CollaborationRuntimeCapability,
  ContentDocumentsRuntimeCapability,
  ContentEditorsRuntimeCapability,
  ContentResourcesRuntimeCapability,
  KnowledgebaseDocumentsRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectFilesRuntimeCapability,
  ProjectKnowledgeRuntimeCapability,
  WorkspaceFilesRuntimeCapability
} from '@xpert-ai/plugin-sdk'

export const permissions = [
  {
    type: 'runtime' as const,
    capability: CollaborationRuntimeCapability.id,
    operations: ['createSession', 'ensureDocument', 'notifyRevision']
  },
  {
    type: 'runtime' as const,
    capability: ProjectAccessRuntimeCapability.id,
    operations: ['assertAssistant', 'assertEdit', 'assertManage', 'listReadable']
  },
  {
    type: 'runtime' as const,
    capability: AssistantMiddlewareAccessRuntimeCapability.id,
    operations: ['assertAccess']
  },
  {
    type: 'runtime' as const,
    capability: ContentDocumentsRuntimeCapability.id,
    operations: [
      'createChild',
      'get',
      'hierarchy',
      'history',
      'list',
      'move',
      'preview',
      'register',
      'relocate',
      'setDeleted',
      'validateImport'
    ]
  },
  {
    type: 'runtime' as const,
    capability: ContentResourcesRuntimeCapability.id,
    operations: [
      'authorize',
      'catalog.coverage',
      'catalog.create',
      'catalog.get',
      'catalog.list',
      'catalog.mutate',
      'catalog.projectText',
      'catalog.refresh',
      'catalog.register',
      'catalog.types',
      'identities.directory',
      'identities.principal'
    ]
  },
  {
    type: 'runtime' as const,
    capability: ArtifactsRuntimeCapability.id,
    operations: [
      'createArtifact',
      'createArtifactLink',
      'ensureArtifactVersion',
      'getArtifact',
      'listArtifactVersions',
      'listArtifacts',
      'readArtifactVersion'
    ]
  },
  {
    type: 'runtime' as const,
    capability: ContentEditorsRuntimeCapability.id,
    operations: ['list', 'preferences', 'prepare', 'read', 'readFile', 'resolve', 'resolveFile', 'setPreference']
  },
  {
    type: 'runtime' as const,
    capability: ProjectFilesRuntimeCapability.id,
    operations: ['list', 'mkdir', 'move', 'read', 'write']
  },
  {
    type: 'runtime' as const,
    capability: WorkspaceFilesRuntimeCapability.id,
    operations: ['readBuffer', 'resolveFile', 'uploadBuffer']
  },
  {
    type: 'runtime' as const,
    capability: KnowledgebaseDocumentsRuntimeCapability.id,
    operations: ['createDocuments', 'deleteDocuments', 'getDocumentStatus', 'startProcessing', 'uploadFile']
  },
  {
    type: 'runtime' as const,
    capability: ArtifactLibraryRuntimeCapability.id,
    operations: ['add', 'open', 'revoke', 'selectVersion', 'share']
  },
  {
    type: 'runtime' as const,
    capability: ConnectorDocumentsRuntimeCapability.id,
    operations: ['read', 'search', 'sources']
  },
  { type: 'runtime' as const, capability: ProjectKnowledgeRuntimeCapability.id, operations: ['ensureBinding'] },
  { type: 'runtime' as const, capability: KnowledgebaseRuntimeCapability.id, operations: ['search'] }
]
