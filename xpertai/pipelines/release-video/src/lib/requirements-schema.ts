import { z } from 'zod/v3'

export const filePath = z.string().min(1).max(300).refine(
  (value) => !value.startsWith('/') && !value.includes('\\') && !/[\u0000-\u001f]/u.test(value) &&
    value.split('/').every((part) => part !== '.' && part !== '..' && part !== ''),
  'Use a safe relative Project file path'
)
export const sha256 = z.string().regex(/^[a-f0-9]{64}$/)
export const requirementsSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('file'), path: filePath.refine((value) => value.endsWith('.md'), 'Markdown file required') }).strict(),
  z.object({ kind: z.literal('document'), documentId: z.string().uuid(), revisionId: z.string().uuid() }).strict()
])
export const requirementsReferenceSchema = z.object({ source: requirementsSourceSchema, sha256 }).strict()
export const requirementCheckSchema = z.object({
  id: z.string().regex(/^req-[a-f0-9]{16}$/), section: z.enum(['必须包含', '禁止出现', '验收要求']),
  text: z.string().min(1).max(2000)
}).strict()
export const requirementsSnapshotSchema = z.object({
  source: requirementsSourceSchema, sha256, path: filePath,
  checks: z.array(requirementCheckSchema).max(30),
  materials: z.array(z.object({ originalPath: filePath, path: filePath, sha256,
    size: z.number().int().positive().max(10 * 1024 * 1024), purpose: z.string().min(1).max(1000) }).strict()).max(10)
}).strict()
export type RequirementsSource = z.output<typeof requirementsSourceSchema>
export type RequirementsReference = z.output<typeof requirementsReferenceSchema>
export type RequirementsSnapshot = z.output<typeof requirementsSnapshotSchema>
