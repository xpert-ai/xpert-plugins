import { z } from 'zod/v3'
import { DeliveryError } from './errors.js'

const sha = z.string().regex(/^[a-f0-9]{40}$/)
/** Evidence addresses immutable repository content, never a branch or a developer's description. */
export const sourceCitation = z.object({
  path: z.string().min(1).max(500),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  quote: z.string().min(1).max(2400),
  role: z.enum([
    'implementation', // Existing or changed behavior relevant to the requirement.
    'test', // Executable test definition; its name alone is not proof of its scope.
    'transport', // A real request crossing the required transport boundary.
    'isolation', // A separate service or environment when the requirement calls for one.
    'cleanup', // Release of resources owned by the test.
    'assertion', // The observable behavior and failure cases checked by the test.
    'runner', // Repository configuration that includes the cited tests in the test command.
  ]),
}).strict()
export const reviewChecklist = z.object({
  head: sha,
  checks: z.array(z.object({
    requirement: z.string().min(1).max(12000),
    verification: z.enum([
      'http_e2e', // Real HTTP interaction with an independently running service.
      'unit', // Direct function or component verification without a service boundary.
      'integration', // Verification across the explicitly required integration boundary.
      'code', // Behavior established by reading the implementation.
      'preservation', // Existing behavior that the change must preserve.
      'delivery', // An obligation whose evidence belongs to platform execution rather than code acceptance.
    ]),
    status: z.enum([
      'satisfied', // The pinned sources and test evidence establish this requirement.
      'missing', // An implementation or test gap that requires development changes.
      'deferred', // An obligation reserved for its owning execution stage, not a code-review approval.
    ]),
    finding: z.string().trim().min(1).max(1400),
    evidence: z.array(sourceCitation).max(16),
  }).strict()).min(1).max(40),
  testRun: z.object({ head: sha, context: z.string().min(1).max(200) }).strict().optional(),
}).strict()
export type ReviewChecklist = z.infer<typeof reviewChecklist>
export type ReviewSource = { path: string; content: string }

function invalid(code: string, location: string): never {
  const error = new DeliveryError(code)
  // Report positions and expected roles, never source text or credential-bearing material.
  error.message += ': ' + location
  throw error
}

/** Reject incomplete, ungrounded or internally inconsistent opinions before they become business evidence. */
export function validateReviewChecklist(
  brief: string,
  head: string,
  verdict: 'pass' | 'revise',
  checklist: ReviewChecklist,
  sources: ReviewSource[],
  selfTestContext?: string,
) {
  if (checklist.head !== head) throw new DeliveryError('review_evidence_sha_mismatch')
  const covered = new Uint8Array(brief.length)
  for (const [index, check] of checklist.checks.entries()) {
    const location = `checklist.checks[${index}]`
    const start = brief.indexOf(check.requirement)
    if (start < 0) invalid('review_requirement_must_quote_original', location + '.requirement')
    covered.fill(1, start, start + check.requirement.length)
    if (check.status === 'deferred' && check.verification !== 'delivery')
      throw new DeliveryError('review_cannot_defer_acceptance_requirement')
    if (check.verification === 'delivery' && check.status !== 'deferred')
      throw new DeliveryError('review_cannot_claim_later_delivery_completed')
    for (const [evidenceIndex, e] of check.evidence.entries()) {
      const source = sources.find(s => s.path === e.path)
      const lines = source?.content.split('\n') ?? []
      if (!source || e.endLine < e.startLine || e.endLine > lines.length ||
        !lines.slice(e.startLine - 1, e.endLine).join('\n').includes(e.quote)) {
        const offset = source?.content.indexOf(e.quote) ?? -1
        const unique = offset >= 0 && source!.content.indexOf(e.quote, offset + 1) < 0
        const startLine = unique ? source!.content.slice(0, offset).split('\n').length : 0
        const detail = unique
          ? `quote exists at startLine=${startLine}, endLine=${startLine + e.quote.split('\n').length - 1}; correct the range without changing the quote`
          : 'quote is absent or ambiguous; read this file at the pinned SHA and select a short exact quote with its actual line range'
        invalid('review_citation_does_not_match_pinned_source', `${location}.evidence[${evidenceIndex}]: ${detail}`)
      }
    }
    if (check.status === 'satisfied') {
      const roles = new Set(check.evidence.map(e => e.role))
      const required = check.verification === 'http_e2e'
        ? ['test', 'transport', 'isolation', 'cleanup', 'assertion', 'runner']
        : ['unit', 'integration'].includes(check.verification)
          ? ['test', 'assertion', 'runner'] : check.verification === 'preservation' ? ['implementation'] : []
      // Code inspection may establish a test-file or configuration change as well as production behavior.
      const missing = required.filter(role => !roles.has(role as z.infer<typeof sourceCitation>['role']))
      if (!check.evidence.length || missing.length)
        invalid('review_required_evidence_missing', location + '.evidence requires ' + (missing.join(', ') || 'a pinned source citation'))
      if (['http_e2e', 'unit', 'integration'].includes(check.verification) &&
        (!selfTestContext || checklist.testRun?.head !== head || checklist.testRun.context !== selfTestContext))
        invalid('review_pinned_test_receipt_required', location + ' requires checklist.testRun with the supplied head/context')
    }
  }
  // Coverage is lexical only. The reviewer owns the semantic interpretation of each original clause.
  const omitted = brief.split('').filter((_, i) => !covered[i]).join('')
  if (omitted.replace(/[\p{P}\p{Z}\s]/gu, '')) {
    const offsets = [...covered].flatMap((covered, index) => !covered && !/[\p{P}\p{Z}\s]/u.test(brief[index]!) ? [index] : [])
    invalid('review_requirements_not_fully_covered', `original brief has uncovered UTF-16 offsets ${offsets.slice(0,80).join(',')}; quote the remaining original clauses`)
  }
  const gaps = checklist.checks.some(c => c.status === 'missing')
  if ((verdict === 'pass' && gaps) || (verdict === 'revise' && !gaps))
    throw new DeliveryError('review_verdict_conflicts_with_checklist')
}
