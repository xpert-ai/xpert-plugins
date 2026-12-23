import {
  ArtifactsRuntimeCapability,
  AssistantMiddlewareAccessRuntimeCapability,
  ContentEditorsRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectFilesRuntimeCapability,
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
    capability: WorkspaceFilesRuntimeCapability.id,
    operations: [
      'deleteFile',
      'readBuffer',
      'resolveFile',
      'resolveRuntimeReference',
      'understandFile',
      'uploadBuffer'
    ]
  },
  {
    type: 'runtime' as const,
    capability: ArtifactsRuntimeCapability.id,
    operations: [
      'createArtifact',
      'ensureArtifactShare',
      'ensureArtifactVersion',
      'findArtifactBySource',
      'getArtifactShare',
      'listArtifactVersions',
      'revokeArtifactShare'
    ]
  },
  {
    type: 'runtime' as const,
    capability: ContentEditorsRuntimeCapability.id,
    operations: ['createSession', 'read', 'readFile', 'resolve', 'resolveFile', 'write', 'writeFile']
  },
  { type: 'runtime' as const, capability: ProjectFilesRuntimeCapability.id, operations: ['read', 'write'] },
  {
    type: 'runtime' as const,
    capability: AssistantMiddlewareAccessRuntimeCapability.id,
    operations: ['assertAccess']
  }
]
