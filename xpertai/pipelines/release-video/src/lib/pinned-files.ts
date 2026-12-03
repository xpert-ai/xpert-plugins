import type { ProjectFilesApi, ProjectPipelineContext } from '@xpert-ai/plugin-sdk'
import { bytesDigest } from './constants.js'
import { conflict } from './store.js'
export async function pinnedWrite(files: ProjectFilesApi, c: ProjectPipelineContext, path: string, buffer: Buffer) {
  const sha256 = bytesDigest(buffer)
  await files.mkdir({ ...c, path: path.split('/').slice(0, -1).join('/') })
  try { await files.write({ ...c, path, buffer, expectedHash: null }) }
  catch (error) {
    if (typeof error !== 'object' || error === null || !('getStatus' in error) ||
      typeof error.getStatus !== 'function' || error.getStatus() !== 409) throw error
    if ((await files.read({ ...c, path })).sha256 !== sha256) throw conflict(`VIDEO_PINNED_FILE_CHANGED:${path}`)
  }
  return { path, sha256 }
}
