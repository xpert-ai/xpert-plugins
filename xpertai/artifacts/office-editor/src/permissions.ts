import {
  CollaborationRuntimeCapability,
  ContentEditorsRuntimeCapability,
  ContentResourcesRuntimeCapability,
  ProjectAccessRuntimeCapability,
  WorkspaceFilesRuntimeCapability
} from '@xpert-ai/plugin-sdk'

export const permissions = [
  {
    type: 'runtime' as const,
    capability: ProjectAccessRuntimeCapability.id,
    operations: ['assertAssistant', 'assertEdit', 'assertManage', 'listReadable']
  },
  {
    type: 'runtime' as const,
    capability: ContentResourcesRuntimeCapability.id,
    operations: ['authorize', 'catalog.register']
  },
  {
    type: 'runtime' as const,
    capability: WorkspaceFilesRuntimeCapability.id,
    operations: [
      'deleteFile',
      'readBuffer',
      'readRuntimeBuffer',
      'resolveFile',
      'resolveRuntimeReference',
      'understandFile',
      'uploadBuffer'
    ]
  },
  {
    type: 'runtime' as const,
    capability: CollaborationRuntimeCapability.id,
    operations: [
      'applyUpdate',
      'createSession',
      'deleteDocument',
      'ensureDocument',
      'getDocument',
      'getDocumentState',
      'listPresence',
      'notifyRevision'
    ]
  },
  {
    type: 'runtime' as const,
    capability: ContentEditorsRuntimeCapability.id,
    operations: ['read', 'readFile', 'resolve', 'resolveFile', 'write', 'writeFile']
  }
]
