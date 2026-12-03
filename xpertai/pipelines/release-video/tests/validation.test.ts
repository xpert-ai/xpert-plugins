import { test } from 'node:test'
import assert from 'node:assert/strict'
import Ajv from 'ajv'
import { zodToJsonSchema } from 'zod-to-json-schema'
import {
  briefSchema,
  resultSchema,
  evidenceSchema,
  relativePath,
  fileSchema,
  MAX_FILE_BYTES,
  stageResultSchema
} from '../src/lib/schemas.js'
import { digest, requestIdentity, stageRoot } from '../src/lib/constants.js'
import { validateManifest, validateMediaReceipt, reviewOutcome } from '../src/lib/validation.js'
const id = '11111111-1111-4111-a111-111111111111'
const hash = 'a'.repeat(64)
const commit = 'b'.repeat(40)
const brief = briefSchema.parse({
  topic: '更新演示',
  repository: { url: 'https://github.com/xpert-ai/xpert.git', fromSha: 'a'.repeat(40), toSha: commit },
  video: { durationSeconds: 18, width: 1280, height: 720 }
})
const work = {
  instanceId: id,
  runId: id,
  roundId: id,
  nodeInstanceId: id,
  operationId: id,
  inputDigest: hash,
  generation: 1
}
const file = (name: string) => ({
  path: `${stageRoot(id)}/output/${name}`,
  sha256: hash,
  size: 100,
  mimeType: 'application/json'
})
const research = resultSchema.parse({
  schemaVersion: 1,
  stage: 'research',
  work,
  summary: '研究完成',
  files: [file('research.md')],
  payload: {
    repository: brief.repository,
    commits: [{ sha: commit, url: `https://github.com/xpert-ai/xpert/commit/${commit}`, summary: '更新工具进度展示' }],
    claims: [{ id: 'readable', text: '进度标题更清晰', commitShas: [commit] }],
    limitations: []
  }
})
const prior = evidenceSchema.parse({
  schemaVersion: 1,
  stage: 'research',
  work,
  briefId: id,
  taskId: id,
  taskRevision: 1,
  decisionId: id,
  reviewExecutionId: id,
  manifest: research,
  artifacts: [
    { ...file('stage-result.json'), artifactId: id, versionId: id, fileName: 'stage-result.json' },
    { ...file('research.md'), artifactId: id, versionId: id, fileName: 'research.md' }
  ]
})
const script = resultSchema.parse({
  schemaVersion: 1,
  stage: 'script',
  work,
  summary: '分镜完成',
  files: [file('script.md')],
  payload: {
    researchDigest: digest(prior),
    scenes: [
      { id: 'intro', durationSeconds: 8, text: '清晰的工具进度', claimIds: ['readable'] },
      { id: 'end', durationSeconds: 10, text: '了解更新', claimIds: [] }
    ],
    cta: '查看仓库'
  }
})
test('accepts valid researched claims and precisely timed scenes', () => {
  validateManifest(research, brief)
  validateManifest(script, brief, prior)
})
test('rejects changing commit range, fake commit URLs and unsupported claims', () => {
  assert.equal(research.stage, 'research')
  if (research.stage !== 'research') return
  assert.throws(
    () =>
      validateManifest(
        { ...research, payload: { ...research.payload, repository: { ...brief.repository, toSha: 'c'.repeat(40) } } },
        brief
      ),
    /range changed/
  )
  assert.throws(
    () =>
      validateManifest(
        {
          ...research,
          payload: {
            ...research.payload,
            commits: [{ ...research.payload.commits[0], url: 'https://example.com/fake' }]
          }
        },
        brief
      ),
    /URL/
  )
  assert.throws(
    () =>
      validateManifest(
        {
          ...research,
          payload: { ...research.payload, claims: [{ ...research.payload.claims[0], commitShas: ['c'.repeat(40)] }] }
        },
        brief
      ),
    /unresearched/
  )
})
test('rejects unverified script claims and mismatched research evidence', () => {
  if (script.stage !== 'script') return
  assert.throws(
    () => validateManifest({ ...script, payload: { ...script.payload, researchDigest: 'f'.repeat(64) } }, brief, prior),
    /digest changed/
  )
  assert.throws(
    () =>
      validateManifest(
        {
          ...script,
          payload: {
            ...script.payload,
            scenes: [{ ...script.payload.scenes[0], claimIds: ['invented'] }, script.payload.scenes[1]]
          }
        },
        brief,
        prior
      ),
    /unsupported claim/
  )
  assert.throws(
    () =>
      validateManifest(
        {
          ...script,
          payload: {
            ...script.payload,
            scenes: [{ ...script.payload.scenes[0], durationSeconds: 9 }, script.payload.scenes[1]]
          }
        },
        brief,
        prior
      ),
    /durations/
  )
})
test('rejects unsafe paths, duplicate basenames and another operation output', () => {
  for (const path of ['/etc/passwd', 'a/../b', 'a\\b', 'a//b', './a'])
    assert.equal(relativePath.safeParse(path).success, false)
  assert.throws(
    () =>
      validateManifest(
        { ...research, files: [file('a.txt'), { ...file('a.txt'), path: `${stageRoot(id)}/output/nested/a.txt` }] },
        brief
      ),
    /duplicate/
  )
  assert.throws(
    () => validateManifest({ ...research, files: [{ ...file('a.txt'), path: 'other/output/a.txt' }] }, brief),
    /outside/
  )
})
const receipt = {
  schemaVersion: 1,
  file: { path: 'final.mp4', sha256: hash, size: 100 },
  video: { codec: 'h264', width: 1280, height: 720, fps: 30, durationSeconds: 18, frames: 540 },
  audio: { present: false, streams: 0 },
  checks: { probe: true, decode: true, expectations: true }
}
const encode = (value: object) => Buffer.from(JSON.stringify(value))
test('media requires decoding, exact candidate bytes, dimensions, frames and requested audio', () => {
  validateMediaReceipt(encode(receipt), brief, { sha256: hash, size: 100 })
  assert.throws(
    () => validateMediaReceipt(encode(receipt), brief, { sha256: 'b'.repeat(64), size: 100 }),
    /different bytes/
  )
  assert.throws(() =>
    validateMediaReceipt(encode({ ...receipt, checks: { ...receipt.checks, decode: false } }), brief, {
      sha256: hash,
      size: 100
    })
  )
  assert.throws(
    () =>
      validateMediaReceipt(encode({ ...receipt, video: { ...receipt.video, frames: 1 } }), brief, {
        sha256: hash,
        size: 100
      }),
    /match brief/
  )
  assert.throws(
    () =>
      validateMediaReceipt(
        encode(receipt),
        { ...brief, video: { ...brief.video, requireAudio: true } },
        { sha256: hash, size: 100 }
      ),
    /audio/
  )
})
test('review refuses a different candidate or pass with unresolved findings', () => {
  const produced = evidenceSchema.parse({
    ...prior,
    stage: 'produce',
    manifest: {
      schemaVersion: 1,
      stage: 'produce',
      work,
      summary: '制作完成',
      files: ['final.mp4', 'source.tar.gz', 'media-check.json', 'poster.png'].map(file),
      payload: {
        scriptDigest: hash,
        videoPath: file('final.mp4').path,
        sourcePath: file('source.tar.gz').path,
        mediaCheckPath: file('media-check.json').path,
        posterPath: file('poster.png').path
      }
    }
  })
  const review = resultSchema.parse({
    schemaVersion: 1,
    stage: 'review',
    work,
    summary: '验收完成',
    files: [file('review.md'), file('media-check.json')],
    payload: {
      candidateDigest: digest(produced),
      verdict: 'pass',
      reportPath: file('review.md').path,
      mediaCheckPath: file('media-check.json').path,
      findings: []
    }
  })
  validateManifest(review, brief, produced)
  if (review.stage !== 'review') return
  assert.deepEqual(reviewOutcome(review), { status: 'accepted' })
  assert.deepEqual(
    reviewOutcome({ ...review, payload: { ...review.payload, verdict: 'fail', findings: ['需修正字幕'] } }),
    { status: 'rejected', code: 'VIDEO_REVIEW_FAILED' }
  )
  assert.throws(
    () => validateManifest({ ...review, payload: { ...review.payload, candidateDigest: hash } }, brief, produced),
    /candidate changed/
  )
  assert.throws(
    () => validateManifest({ ...review, payload: { ...review.payload, findings: ['文字溢出'] } }, brief, produced),
    /unresolved/
  )
})
test('retry identity is stable and isolated by project, tenant and request', () => {
  assert.equal(requestIdentity('tenant', null, 'project', id), requestIdentity('tenant', undefined, 'project', id))
  assert.notEqual(requestIdentity('tenant', null, 'project', id), requestIdentity('tenant', null, 'other', id))
  assert.notEqual(requestIdentity('tenant', null, 'project', id), requestIdentity('other', null, 'project', id))
})
test('video and source files must fit the 10 MiB Computer artifact export limit', () => {
  assert.equal(MAX_FILE_BYTES, 10485760)
  for (const name of ['final.mp4', 'source.tar.gz']) {
    assert.equal(fileSchema.safeParse({ ...file(name), size: 10485760 }).success, true)
    assert.equal(fileSchema.safeParse({ ...file(name), size: 10485761 }).success, false)
  }
  assert.equal(fileSchema.safeParse({ ...file('source.tar.gz'), size: 15607017 }).success, false)
})
test('stage manifests exclude themselves while the delivery evidence records their hash', () => {
  const parsed = resultSchema.safeParse({ ...research, files: [...research.files, file('stage-result.json')] })
  assert.equal(parsed.success, false)
  if (!parsed.success) assert.match(parsed.error.message, /Exclude stage-result.json/)
  assert.equal(resultSchema.safeParse(research).success, true)
  assert.equal(evidenceSchema.safeParse(prior).success, true)
  assert.equal(prior.artifacts[0].fileName, 'stage-result.json')
  assert.equal(prior.artifacts[0].sha256, hash)
})
test('emitted JSON Schema rejects output-relative and other-operation file paths before dispatch acceptance', () => {
  const schema = stageResultSchema('research', undefined, false, id)
  const validate = new Ajv({ strict: false }).compile(zodToJsonSchema(schema))
  assert.equal(validate(research), true)
  for (const path of ['research.md', 'output/research.md', `.release-video/stages/22222222-2222-4222-a222-222222222222/output/research.md`]) {
    const invalid = { ...research, files: [{ ...research.files[0], path }] }
    assert.equal(validate(invalid), false, path)
    assert.equal(schema.safeParse(invalid).success, false, path)
  }
})
test('host receipt validation shares the inspector duration and frame tolerances', () => {
  validateMediaReceipt(
    encode({ ...receipt, video: { ...receipt.video, durationSeconds: 18.09, frames: 542 } }),
    brief,
    { sha256: hash, size: 100 }
  )
  assert.throws(
    () =>
      validateMediaReceipt(encode({ ...receipt, video: { ...receipt.video, durationSeconds: 18.11 } }), brief, {
        sha256: hash,
        size: 100
      }),
    /match brief/
  )
  assert.throws(
    () =>
      validateMediaReceipt(encode({ ...receipt, video: { ...receipt.video, frames: 543 } }), brief, {
        sha256: hash,
        size: 100
      }),
    /match brief/
  )
})
test('emitted review JSON Schema rejects the observed MP4-hash substitution before domain submission', () => {
  // Digests from the real review failure: both are valid SHA-256 values, but only the sealed evidence digest is the candidate identity.
  const previousDigest = '76262d345de8c08c5df237db5d56a098ed60c372879a072ff0d74a913472cb0f'
  const videoSha256 = '59da4069d3f278b57e831cd0ee07eab2982e78d1c29dac7f0227c78d2bda3f84'
  const review = {
    schemaVersion: 1,
    stage: 'review',
    work,
    summary: '独立验收通过',
    files: [file('review-report.md'), file('media-check.json'), file('review-frames.png')],
    payload: {
      candidateDigest: previousDigest,
      verdict: 'pass',
      reportPath: file('review-report.md').path,
      mediaCheckPath: file('media-check.json').path,
      findings: []
    }
  }
  const wrong = { ...review, payload: { ...review.payload, candidateDigest: videoSha256 } }
  assert.equal(resultSchema.safeParse(review).success, true)
  assert.equal(resultSchema.safeParse(wrong).success, true)
  const validate = new Ajv({ strict: false, validateFormats: false }).compile(
    zodToJsonSchema(stageResultSchema('review', previousDigest))
  )
  assert.equal(validate(review), true)
  assert.equal(validate(wrong), false)
  assert.ok(
    validate.errors?.some((error) => error.instancePath === '/payload/candidateDigest' && error.keyword === 'const')
  )
})
test('emitted script and produce JSON Schemas also pin their upstream evidence digest', () => {
  const previousDigest = digest(prior)
  const produce = {
    schemaVersion: 1,
    stage: 'produce',
    work,
    summary: '制作完成',
    files: ['final.mp4', 'source.tar.gz', 'media-check.json', 'poster.png'].map(file),
    payload: {
      scriptDigest: previousDigest,
      videoPath: file('final.mp4').path,
      sourcePath: file('source.tar.gz').path,
      mediaCheckPath: file('media-check.json').path,
      posterPath: file('poster.png').path
    }
  }
  const cases = [
    { stage: 'script' as const, field: 'researchDigest', value: script },
    { stage: 'produce' as const, field: 'scriptDigest', value: produce }
  ]
  for (const item of cases) {
    const validate = new Ajv({ strict: false, validateFormats: false }).compile(
      zodToJsonSchema(stageResultSchema(item.stage, previousDigest))
    )
    assert.equal(validate(item.value), true, item.stage)
    assert.equal(validate({ ...item.value, payload: { ...item.value.payload, [item.field]: hash } }), false, item.stage)
    assert.ok(
      validate.errors?.some((error) => error.instancePath === `/payload/${item.field}` && error.keyword === 'const')
    )
  }
})
test('downstream stage schema generation rejects missing or invalid upstream digests', () => {
  assert.equal(stageResultSchema('research', null).safeParse(research).success, true)
  for (const stage of ['script', 'produce', 'review'] as const) {
    assert.throws(() => stageResultSchema(stage))
    assert.throws(() => stageResultSchema(stage, null))
    assert.throws(() => stageResultSchema(stage, 'not-a-sha256'))
  }
})
