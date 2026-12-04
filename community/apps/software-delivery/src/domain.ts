import { localizedText, text } from './i18n.js'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { z } from 'zod/v3'
import { reviewChecklist } from './review-report.js'
export const pkg = createRequire(import.meta.url)('../package.json') as {
  name: string
  version: string
  xpert: { plugin: { level: 'system'; artifactNamespace: string } }
}
export const ns = pkg.xpert.plugin.artifactNamespace
export const type = {
  applicationKey: pkg.name + ':delivery',
  projectTypeKey: 'delivery',
}
export const ref = (key: string) => ns + '.' + key + '@1'
export const roles = {
  coordinator: text('roles.coordinator'),
  developer: text('roles.developer'),
  reviewer: text('roles.reviewer'),
}
export type Role = keyof typeof roles
export const agent = (r: Role) => 'delivery_' + r
export const template = (r: Role) => 'software-delivery-' + r
export function digest(value: unknown): string {
  const canonical = (v: unknown): string =>
    Array.isArray(v)
      ? '[' + v.map(canonical).join(',') + ']'
      : v && typeof v === 'object'
      ? '{' +
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => JSON.stringify(k) + ':' + canonical(x))
          .join(',') +
        '}'
      : JSON.stringify(v)
  return createHash('sha256').update(canonical(value)).digest('hex')
}
export const sha = z.string().regex(/^[a-f0-9]{40}$/)
const url = z
  .string()
  .url()
  .refine((v) => {
    const u = new URL(v)
    return (
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(
            u.hostname,
          )))
    )
  }, 'Use HTTPS or a local Computer address')
const slug = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/)
export const targetSchema = z
  .object({
    projectId: z.string().uuid(),
    repository: z
      .string()
      .regex(/^[\w-]+\/[\w.-]+$/)
      .refine((v) => !v.endsWith('/..') && !v.endsWith('/.')),
    api: url,
    cloneUrl: url,
    base: z.string().regex(/^[\w][\w./-]*$/),
    versionUrl: url,
    shortVersionUrl: url.optional(),
    credential: slug,
    ciContext: slug,
    releaseContext: slug,
    ciUser: slug,
    releaseUser: slug,
  })
  .strict()
export type Target = z.infer<typeof targetSchema>
const environment = targetSchema
  .pick({
    versionUrl: true,
    shortVersionUrl: true,
    ciContext: true,
    ciUser: true,
    releaseContext: true,
    releaseUser: true,
  })
  .extend({ name: z.string().trim().min(1).max(100) })
  .strict()
export const connectionSchema = z
  .object({
    key: slug,
    organizationId: z.string().uuid(),
    api: url,
    cloneRoot: url,
    credential: slug,
    environments: z
      .array(environment)
      .min(1)
      .refine(
        (items) => new Set(items.map((e) => e.name)).size === items.length,
      ),
  })
  .strict()
export const config = z
  .object({
    targets: z.array(targetSchema).default([]),
    connections: z.array(connectionSchema).default([]),
  })
  .refine(
    (v) =>
      new Set(v.connections.map((c) => c.organizationId + '/' + c.key)).size ===
      v.connections.length,
    'Duplicate organization connection',
  )
  .superRefine((v, c) => {
    if (new Set(v.targets.map((t) => t.projectId)).size !== v.targets.length)
      c.addIssue({ code: 'custom', message: 'One delivery target per Project' })
  })
export const CONFIG = 'software_delivery.config'
export const risk = z.enum([
  'routine',
  'data_deletion',
  'downtime',
  'spend',
  'external_message',
  'product_direction',
  'credentials',
  'permissions',
  'ambiguous',
])
export const assessment = z
  .object({
    kind: z.literal('assessment'),
    risk,
    summary: z.string().trim().min(1).max(1400),
  })
  .strict()
export const candidate = z
  .object({
    kind: z.literal('candidate'),
    number: z.number().int().positive(),
    head: sha,
    base: sha,
    taskId: z.string().uuid().optional(),
    selfTestContext: z.string().optional(),
    testSummary: z.string().min(1).max(1400),
    summary: z.string().min(1).max(1400),
  })
  .strict()
export const maxReviewRounds = 3
const roundOpinion = z
  .object({
    round: z.number().int().min(1).max(maxReviewRounds),
    head: sha,
    verdict: z.enum(['pass', 'revise']),
    summary: z.string().trim().min(1).max(3200),
  })
  .strict()
export const review = z
  .object({
    kind: z.literal('review'),
    rounds: z.array(roundOpinion).min(1).max(maxReviewRounds).optional(),
    number: z.number().int().positive(),
    head: sha,
    base: sha,
    verdict: z.enum(['pass', 'revise']),
    summary: z.string().trim().min(1).max(3200),
    checklist: reviewChecklist.optional(),
  })
  .strict()
export const observation = z
  .object({
    kind: z.enum(['checks', 'merge', 'release', 'verified']),
    number: z.number().int().positive(),
    head: sha,
    commit: sha,
    summary: z.string().min(1).max(1800),
  })
  .strict()
export const evidence = z.union([assessment, candidate, review, observation])
export type Evidence = z.infer<typeof evidence>
export const branch = (id: string) => 'delivery/' + id
export const steps = [
  'assess',
  'develop',
  'review',
  'advance',
  'develop1',
  'review1',
  'develop2',
  'review2',
  'develop3',
  'review3',
  'checks',
  'merge',
  'release',
  'verify',
] as const
export type Step = (typeof steps)[number]
export const lane = (s: Step) =>
  s === 'assess' || s.startsWith('review')
    ? 'reviewer'
    : s.startsWith('develop')
    ? 'developer'
    : 'service'
export const candidateStep = (s: Step): Step =>
  s === 'review' ? 'develop' : (('develop' + s.slice(-1)) as Step)
export const previousReview = (s: Step) =>
  s === 'develop2' ? 'review1' : s === 'develop3' ? 'review2' : null
export const limitChoices = {
  rescope: localizedText('decisions.rescope'),
  stop: localizedText('decisions.end'),
}
export const decisionKind = 'software_delivery.decision'
