import { createHash } from 'node:crypto'
import type { ProjectPipelineJsonValue } from '@xpert-ai/contracts'
export const PLUGIN_NAME = '@xpert-ai/pipeline-release-video'
export const NAMESPACE = 'release_video'
export const PROVIDER = 'ReleaseVideoMiddleware'
export const FEATURE = 'release-video'
export const TYPE = { applicationKey: `${PLUGIN_NAME}:release-video`, projectTypeKey: 'release_video' }
export const TEMPLATE_REF = 'release_video.production@1.3.4'
export const stages = ['research', 'script', 'produce', 'review'] as const
export const refs = {
  subject: 'release_video.brief@1',
  subjectSchema: 'release_video.brief-schema@1',
  evidence: 'release_video.evidence@1',
  evidenceSchema: 'release_video.stage-evidence@1',
  reviewCompletion: 'release_video.review-completion@1',
  research: 'release_video.research@1',
  script: 'release_video.script@1',
  produce: 'release_video.produce@1',
  review: 'release_video.review@1'
}
export const label = (en_US: string, zh_Hans: string) => ({ en_US, zh_Hans })
export function canonical(value: ProjectPipelineJsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.keys(value)
    .sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(',')}}`
}
export const digest = (value: ProjectPipelineJsonValue) => createHash('sha256').update(canonical(value)).digest('hex')
export const bytesDigest = (value: Buffer) => createHash('sha256').update(value).digest('hex')
export const stageRoot = (operationId: string) => `.release-video/stages/${operationId}`
export function requestIdentity(
  tenantId: string,
  organizationId: string | null | undefined,
  projectId: string,
  requestId: string
) {
  const hash = createHash('sha256')
    .update(JSON.stringify([tenantId, organizationId ?? null, projectId, requestId]))
    .digest('hex')
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}
