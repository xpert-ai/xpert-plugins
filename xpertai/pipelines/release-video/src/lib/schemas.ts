import { z } from 'zod/v3'
import {
  projectPipelineWorkContextSchema,
  projectPipelineSubjectVersionSchema,
  projectPipelineOperationInputSchema
} from '@xpert-ai/contracts'
import { stages } from './constants.js'
import { requirementsSnapshotSchema } from './requirements-schema.js'
const sha = z.string().regex(/^[a-f0-9]{64}$/)
const commit = z.string().regex(/^[a-f0-9]{40}$/)
export const relativePath = z
  .string()
  .min(1)
  .max(300)
  .refine(
    (value) =>
      !value.startsWith('/') &&
      !value.includes('\\') &&
      !value.includes('\0') &&
      value.split('/').every((segment) => segment !== '..' && segment !== '.' && segment !== ''),
    'Use a safe relative Project file path'
  )
export const repositorySchema = z
  .object({
    url: z
      .string()
      .url()
      .refine(
        (value) => /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(value),
        'Public GitHub HTTPS repository required'
      ),
    fromSha: commit,
    toSha: commit
  })
  .strict()
  .refine((value) => value.fromSha !== value.toSha, 'Commit range must contain updates')
export const videoSchema = z
  .object({
    durationSeconds: z.number().int().min(10).max(180).default(45),
    width: z.number().int().min(320).max(3840).multipleOf(2).default(1920),
    height: z.number().int().min(240).max(2160).multipleOf(2).default(1080),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).default(30),
    language: z.string().min(2).max(30).default('zh-CN'),
    requireAudio: z.boolean().default(false)
  })
  .strict()
export const briefSchema = z
  .object({
    topic: z.string().min(1).max(2000),
    audience: z.string().min(1).max(500).default('开发者与产品团队'),
    repository: repositorySchema,
    video: videoSchema.default({}),
    requirements: requirementsSnapshotSchema.optional()
  })
  .strict()
// Computer-produced Artifact export caps one file at 10 MiB, below ProjectFiles.write's limit.
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const fileSchema = z
  .object({
    path: relativePath,
    sha256: sha,
    size: z.number().int().positive().max(MAX_FILE_BYTES),
    mimeType: z.string().min(1).max(120)
  })
  .strict()
const deliverableFileSchema = fileSchema.extend({
  path: relativePath.refine(
    (value) => value.split('/').at(-1) !== 'stage-result.json',
    'Exclude stage-result.json itself; its hash is recorded by the delivery Artifact'
  )
})
const base = {
  schemaVersion: z.literal(1),
  work: projectPipelineWorkContextSchema,
  summary: z.string().min(1).max(4000),
  files: z
    .array(deliverableFileSchema)
    .min(1)
    .max(20)
    .describe(
      'Delivered files excluding stage-result.json itself. The delivery Artifact records the manifest hash; do not add a self-hash.'
    )
}
export const researchSchema = z
  .object({
    ...base,
    stage: z.literal('research'),
    payload: z
      .object({
        repository: repositorySchema,
        commits: z
          .array(z.object({ sha: commit, url: z.string().url(), summary: z.string().min(1).max(1000) }).strict())
          .min(1)
          .max(100),
        claims: z
          .array(
            z
              .object({
                id: z.string().regex(/^[A-Za-z0-9_-]+$/),
                text: z.string().min(1).max(1000),
                commitShas: z.array(commit).min(1).max(20)
              })
              .strict()
          )
          .min(1)
          .max(30),
        limitations: z.array(z.string().max(1000)).max(20)
      })
      .strict()
  })
  .strict()
export const scriptSchema = z
  .object({
    ...base,
    stage: z.literal('script'),
    payload: z
      .object({
        researchDigest: sha.describe(
          'Copy context.previousDigest exactly: the sealed research evidence digest, not a report file hash.'
        ),
        scenes: z
          .array(
            z
              .object({
                id: z.string().min(1).max(100),
                durationSeconds: z.number().positive().max(180),
                text: z.string().min(1).max(2000),
                claimIds: z.array(z.string()).max(20)
              })
              .strict()
          )
          .min(2)
          .max(20),
        cta: z.string().min(1).max(500)
      })
      .strict()
  })
  .strict()
export const produceSchema = z
  .object({
    ...base,
    stage: z.literal('produce'),
    payload: z
      .object({
        scriptDigest: sha.describe(
          'Copy context.previousDigest exactly: the sealed script evidence digest, not the script file hash.'
        ),
        videoPath: relativePath,
        sourcePath: relativePath,
        mediaCheckPath: relativePath,
        posterPath: relativePath
      })
      .strict()
  })
  .strict()
export const reviewSchema = z
  .object({
    ...base,
    stage: z.literal('review'),
    payload: z
      .object({
        candidateDigest: sha.describe(
          'Copy context.previousDigest exactly: the sealed produce evidence digest. This is NOT the MP4 SHA-256; the video hash belongs in media-check.json.file.sha256.'
        ),
        verdict: z.enum(['pass', 'fail']),
        reportPath: relativePath,
        mediaCheckPath: relativePath,
        requirementsPath: relativePath.optional(),
        requirementsCheckPath: relativePath.optional(),
        findings: z.array(z.string().max(2000)).max(30)
      })
      .strict()
  })
  .strict()
export const resultSchema = z.discriminatedUnion('stage', [researchSchema, scriptSchema, produceSchema, reviewSchema])
/** Expose dispatch-specific path and evidence constraints to the CLI's JSON Schema validator. */
export function stageResultSchema(stage: Stage, previousDigest?: string | null, documentBased = false, operationId?: string) {
  const files = operationId
    ? z.array(deliverableFileSchema.extend({
        path: z.string().min(1).max(300)
          .regex(new RegExp(`^\\.release-video/stages/${z.string().uuid().parse(operationId)}/output/.+`))
          .refine((value) => deliverableFileSchema.shape.path.safeParse(value).success, 'Use a safe Project-relative deliverable path')
          .describe('Full Project-relative path under this operation output directory; never just a basename or output-relative path.')
      })).min(1).max(20).describe(base.files.description!)
    : base.files
  if (stage === 'research') return researchSchema.extend({ files })
  const pinned = sha.parse(previousDigest)
  if (stage === 'script')
    return scriptSchema.extend({
      files,
      payload: scriptSchema.shape.payload.extend({
        researchDigest: z.literal(pinned).describe(scriptSchema.shape.payload.shape.researchDigest.description!)
      })
    })
  if (stage === 'produce')
    return produceSchema.extend({
      files,
      payload: produceSchema.shape.payload.extend({
        scriptDigest: z.literal(pinned).describe(produceSchema.shape.payload.shape.scriptDigest.description!)
      })
    })
  return reviewSchema.extend({
    files,
    payload: (documentBased ? reviewSchema.shape.payload.required({ requirementsPath: true, requirementsCheckPath: true }) : reviewSchema.shape.payload).extend({
      candidateDigest: z.literal(pinned).describe(reviewSchema.shape.payload.shape.candidateDigest.description!)
    })
  })
}
export const artifactSchema = fileSchema.extend({
  artifactId: z.string().uuid(),
  versionId: z.string().uuid(),
  fileName: z.string().min(1)
})
export const evidenceSchema = z
  .object({
    schemaVersion: z.literal(1),
    stage: z.enum(stages),
    work: projectPipelineWorkContextSchema,
    briefId: z.string().uuid(),
    taskId: z.string().uuid(),
    taskRevision: z.number().int(),
    decisionId: z.string().uuid(),
    reviewExecutionId: z.string().uuid(),
    manifest: resultSchema,
    artifacts: z.array(artifactSchema).min(2).max(21)
  })
  .strict()
export const storedContextSchema = z
  .object({
    actor: z.object({
      tenantId: z.string().uuid(),
      organizationId: z.string().uuid().nullable().optional(),
      userId: z.string().uuid()
    }),
    projectId: z.string().uuid(),
    work: projectPipelineWorkContextSchema,
    idempotencyKey: z.string(),
    subjects: z.array(projectPipelineSubjectVersionSchema).length(1),
    inputs: z.record(projectPipelineOperationInputSchema),
    parameters: z.object({}).strict(),
    executor: z.object({
      userId: z.string().uuid().optional(),
      xpertId: z.string().uuid(),
      workspaceId: z.string().uuid(),
      publishedVersion: z.string(),
      executionId: z.string().uuid(),
      conversationId: z.string().uuid()
    })
  })
  .strict()
export type Brief = z.output<typeof briefSchema>
export type Stage = (typeof stages)[number]
export type StageResult = z.output<typeof resultSchema>
export type Evidence = z.output<typeof evidenceSchema>
