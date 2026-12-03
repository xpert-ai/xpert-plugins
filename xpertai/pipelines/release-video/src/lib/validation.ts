import { z } from 'zod/v3'
import { canonical, digest, stageRoot } from './constants.js'
import { type Brief, type Evidence, type StageResult } from './schemas.js'
const mediaSchema = z.object({
  schemaVersion: z.literal(1),
  file: z.object({ path: z.string(), size: z.number().int().positive(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }),
  video: z.object({
    codec: z.literal('h264'),
    width: z.number(),
    height: z.number(),
    fps: z.number(),
    durationSeconds: z.number(),
    frames: z.number().int().positive()
  }),
  audio: z.object({ present: z.boolean(), streams: z.number().int().nonnegative() }),
  checks: z.object({ probe: z.literal(true), decode: z.literal(true), expectations: z.literal(true) })
})
const invalid = (reason: string): never => {
  throw new Error(`VIDEO_MATERIAL_INVALID:${reason}`)
}
export function validateManifest(result: StageResult, brief: Brief, previous?: Evidence) {
  const paths = new Set(result.files.map((file) => file.path))
  if (result.files.some((file) => !file.path.startsWith(`${stageRoot(result.work.operationId)}/output/`)))
    invalid('file outside operation output directory')
  if (
    paths.size !== result.files.length ||
    new Set(result.files.map((file) => file.path.split('/').at(-1))).size !== result.files.length
  )
    invalid('duplicate file paths or basenames')
  const requireFile = (path: string) => {
    if (!paths.has(path)) invalid(`missing file ${path}`)
  }
  if (result.stage === 'research') {
    if (canonical(result.payload.repository) !== canonical(brief.repository)) invalid('repository range changed')
    const commits = new Set(result.payload.commits.map((item) => item.sha))
    if (commits.size !== result.payload.commits.length) invalid('duplicate commit')
    const base = brief.repository.url.replace(/\.git$/, '')
    for (const commit of result.payload.commits)
      if (commit.url !== `${base}/commit/${commit.sha}`) invalid('commit URL does not match repository')
    if (new Set(result.payload.claims.map((claim) => claim.id)).size !== result.payload.claims.length)
      invalid('duplicate claim ID')
    for (const claim of result.payload.claims)
      if (claim.commitShas.some((sha) => !commits.has(sha))) invalid('claim references an unresearched commit')
  } else if (result.stage === 'script') {
    if (previous?.manifest.stage !== 'research' || result.payload.researchDigest !== digest(previous))
      invalid('research digest changed')
    const research = previous?.manifest
    if (research?.stage !== 'research') return invalid('research required')
    const claims = new Set(research.payload.claims.map((claim) => claim.id))
    for (const scene of result.payload.scenes)
      if (scene.claimIds.some((id) => !claims.has(id))) invalid('scene references an unsupported claim')
    if (
      Math.abs(
        result.payload.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) - brief.video.durationSeconds
      ) > 0.001
    )
      invalid('scene durations do not match brief')
  } else if (result.stage === 'produce') {
    if (previous?.manifest.stage !== 'script' || result.payload.scriptDigest !== digest(previous))
      invalid('script digest changed')
    for (const path of [
      result.payload.videoPath,
      result.payload.sourcePath,
      result.payload.mediaCheckPath,
      result.payload.posterPath
    ])
      requireFile(path)
    if (!result.payload.videoPath.endsWith('.mp4') || !result.payload.sourcePath.endsWith('.tar.gz'))
      invalid('MP4 and tar.gz source required')
  } else {
    if (previous?.manifest.stage !== 'produce' || result.payload.candidateDigest !== digest(previous))
      invalid('review candidate changed: copy context.previousDigest (sealed produce evidence), not the MP4 SHA-256')
    requireFile(result.payload.reportPath)
    requireFile(result.payload.mediaCheckPath)
    if (brief.requirements) {
      if (!result.payload.requirementsPath || !result.payload.requirementsCheckPath) invalid('requirements copy and checklist required')
      requireFile(result.payload.requirementsPath!)
      requireFile(result.payload.requirementsCheckPath!)
      const requirements = result.files.find((file) => file.path === result.payload.requirementsPath)
      if (requirements?.sha256 !== brief.requirements.sha256) invalid('review changed the requirements document')
    }
    if (result.payload.verdict === 'pass' && result.payload.findings.length)
      invalid('passing review has unresolved findings')
  }
}
export function validateMediaReceipt(content: Buffer, brief: Brief, video: { sha256: string; size: number }) {
  if (content.length > 64 * 1024) invalid('media receipt too large')
  const receipt = mediaSchema.parse(JSON.parse(content.toString('utf8')))
  const expected = brief.video
  if (receipt.file.sha256 !== video.sha256 || receipt.file.size !== video.size)
    invalid('media receipt checks different bytes')
  if (
    receipt.video.width !== expected.width ||
    receipt.video.height !== expected.height ||
    Math.abs(receipt.video.fps - expected.fps) > 0.01 ||
    Math.abs(receipt.video.durationSeconds - expected.durationSeconds) > Math.max(0.1, 2 / expected.fps) ||
    Math.abs(receipt.video.frames - expected.durationSeconds * expected.fps) > 2
  )
    invalid('media does not match brief')
  if (expected.requireAudio && !receipt.audio.present) invalid('required audio is absent')
  if (brief.requirements && !expected.requireAudio && receipt.audio.present) invalid('requirements prohibit audio')
  return receipt
}
export function validateRequirementsReceipt(content: Buffer, brief: Brief, verdict: 'pass' | 'fail') {
  if (!brief.requirements || content.length > 64 * 1024) invalid('requirements receipt missing or oversized')
  const receipt = z.object({
    requirementsSha256: z.string(),
    checks: z.array(z.object({ id: z.string(), verdict: z.enum(['pass', 'fail']), evidence: z.string().trim().min(1).max(4000) }).strict()).max(30)
  }).strict().parse(JSON.parse(content.toString('utf8')))
  if (receipt.requirementsSha256 !== brief.requirements!.sha256) invalid('requirements receipt checks another document')
  const expected = new Set(brief.requirements!.checks.map((check) => check.id))
  if (receipt.checks.length !== expected.size || new Set(receipt.checks.map((check) => check.id)).size !== expected.size ||
    receipt.checks.some((check) => !expected.has(check.id))) invalid('requirements checklist must cover every required item exactly once')
  if (verdict === 'pass' && receipt.checks.some((check) => check.verdict !== 'pass')) invalid('passing review has unmet requirements')
  return receipt
}
export function reviewOutcome(result: StageResult) {
  if (result.stage !== 'review') return { status: 'rejected' as const, code: 'VIDEO_REVIEW_EVIDENCE_REQUIRED' }
  return result.payload.verdict === 'pass'
    ? { status: 'accepted' as const }
    : { status: 'rejected' as const, code: 'VIDEO_REVIEW_FAILED' }
}
