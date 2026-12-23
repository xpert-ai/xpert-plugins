import {
  ArtifactsRuntimeCapability,
  CollaborationRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectFilesRuntimeCapability,
  SandboxJobsRuntimeCapability,
  WorkspaceFilesRuntimeCapability
} from '@xpert-ai/plugin-sdk'

export const permissions = [
  { type: 'user' as const, operations: ['read' as const] },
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
      'readRuntimeBuffer',
      'resolveFile',
      'resolveRuntimeReference',
      'uploadBuffer'
    ]
  },
  {
    type: 'runtime' as const,
    capability: CollaborationRuntimeCapability.id,
    operations: [
      'applyUpdate',
      'createSession',
      'ensureDocument',
      'getDocument',
      'getDocumentState',
      'listPresence'
    ]
  },
  {
    type: 'runtime' as const,
    capability: SandboxJobsRuntimeCapability.id,
    operations: ['cancel', 'getActionHealth', 'getJob']
  },
  {
    type: 'runtime' as const,
    capability: ProjectFilesRuntimeCapability.id,
    operations: ['mkdir', 'read', 'write']
  },
  {
    type: 'runtime' as const,
    capability: ArtifactsRuntimeCapability.id,
    operations: ['createArtifact', 'createArtifactLink', 'createArtifactVersion', 'revokeArtifactLink']
  }
]
