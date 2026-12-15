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

// Input hints may be omitted; stored evidence always retains its resolved SHA and ranges.
export const reviewSubmission = reviewChecklist.extend({
  head: sha.optional().describe('Optional pinned SHA assertion. If supplied, it must match the current review candidate.'),
  checks: z.array(reviewChecklist.shape.checks.element.extend({
    evidence: z.array(sourceCitation.partial({ startLine: true, endLine: true })).max(16),
  })).min(1).max(40),
})
export type ReviewSubmission = z.infer<typeof reviewSubmission>
type ReviewIssue = { code: string; location: string }

export class ReviewValidationError extends DeliveryError {
  constructor(readonly issues: ReviewIssue[]) {
    super(issues.length === 1 ? issues[0]!.code : 'review_validation_failed')
    this.message += ': ' + issues.map(issue => `${issue.code} at ${issue.location}`).join('; ')
  }
  toResult() {
    return {
      status: 'needs_correction' as const,
      reviewRecorded: false,
      roundAdvanced: false,
      error: { code: this.code, message: this.message },
      issues: this.issues,
      recovery: 'Correct the listed issues and resubmit in this review round. No opinion was recorded. Missing source material is a technical issue, not a reason to invent a defect.',
    }
  }
}

function invalid(code: string, location: string): ReviewIssue {
  return { code, location }
}

/** Reject incomplete, ungrounded or internally inconsistent opinions before they become business evidence. */
export function validateReviewChecklist(
  brief: string,
  head: string,
  verdict: 'pass' | 'revise',
  submitted: ReviewSubmission,
  sources: ReviewSource[],
  selfTestContext?: string,
) {
  // Parse into a fresh object: failed validation must not mutate the submitted report.
  const checklist = reviewSubmission.parse(submitted)
  checklist.head ??= head
  const issues: ReviewIssue[] = []
  if (checklist.head !== head) issues.push(invalid('review_evidence_sha_mismatch', 'checklist.head'))
  const requiresTestRun = checklist.checks.some(check => check.status === 'satisfied' &&
    ['http_e2e', 'unit', 'integration'].includes(check.verification))
  if (!checklist.testRun && requiresTestRun && selfTestContext)
    checklist.testRun = { head, context: selfTestContext }
  if ((requiresTestRun || checklist.testRun) &&
      (!selfTestContext || checklist.testRun?.head !== head || checklist.testRun.context !== selfTestContext))
    issues.push(invalid('review_pinned_test_receipt_required', 'checklist.testRun must match the verified candidate head/context'))
  for (const [index, check] of checklist.checks.entries()) {
    const location = `checklist.checks[${index}]`
    const start = brief.indexOf(check.requirement)
    if (start < 0) issues.push(invalid('review_requirement_must_quote_original', location + '.requirement'))
    if (check.status === 'deferred' && check.verification !== 'delivery')
      issues.push(invalid('review_cannot_defer_acceptance_requirement', location + '.verification'))
    if (check.verification === 'delivery' && check.status !== 'deferred')
      issues.push(invalid('review_cannot_claim_later_delivery_completed', location + '.status'))
    for (const [evidenceIndex, e] of check.evidence.entries()) {
      const source = sources.find(s => s.path === e.path)
      const lines = source?.content.split('\n') ?? []
      if (!source || e.startLine === undefined || e.endLine === undefined || e.endLine < e.startLine || e.endLine > lines.length ||
        !lines.slice(e.startLine - 1, e.endLine).join('\n').includes(e.quote)) {
        const offset = source?.content.indexOf(e.quote) ?? -1
        const unique = offset >= 0 && source!.content.indexOf(e.quote, offset + 1) < 0
        if (unique && checklist.head === head) {
          // The quote is the immutable anchor. Correct stale line hints in memory;
          // this removes mechanical retries without weakening the pinned-source check.
          const startLine = source!.content.slice(0, offset).split('\n').length
          e.startLine = startLine
          e.endLine = startLine + e.quote.split('\n').length - 1
        } else {
          const detail = 'quote is absent or ambiguous; read this file at the pinned SHA and select a short exact quote with its actual line range'
          issues.push(invalid('review_citation_does_not_match_pinned_source', `${location}.evidence[${evidenceIndex}]: ${detail}`))
        }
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
        issues.push(invalid('review_required_evidence_missing', location + '.evidence requires ' + (missing.join(', ') || 'a pinned source citation')))
    }
  }
  // The reviewer judges semantic coverage. Character coverage cannot distinguish acceptance
  // criteria from headings, nor prove that a fully quoted requirement was actually reviewed.
  const gaps = checklist.checks.some(c => c.status === 'missing')
  if ((verdict === 'pass' && gaps) || (verdict === 'revise' && !gaps))
    issues.push(invalid('review_verdict_conflicts_with_checklist', 'verdict'))
  if (issues.length) throw new ReviewValidationError(issues)
  return reviewChecklist.parse(checklist)
}
