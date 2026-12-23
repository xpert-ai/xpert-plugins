import { CollaborationRuntimeCapability, WorkspaceFilesRuntimeCapability } from '@xpert-ai/plugin-sdk'

export const permissions = [
  { type: 'speech_to_text' as const, operations: ['transcribe' as const] },
  {
    type: 'runtime' as const,
    capability: WorkspaceFilesRuntimeCapability.id,
    operations: ['appData', 'deleteFile', 'readRuntimeBuffer', 'writeRuntimeBuffer']
  },
  {
    type: 'runtime' as const,
    capability: CollaborationRuntimeCapability.id,
    operations: ['applyUpdate', 'createSession', 'deleteDocument', 'ensureDocument', 'getDocumentState']
  }
]
