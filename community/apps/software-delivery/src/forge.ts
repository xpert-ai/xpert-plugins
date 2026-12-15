import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod/v3'
import { branch, sha, type Target } from './domain.js'
import { DeliveryError } from './errors.js'
import type { ReviewSource } from './review-report.js'
const side = z.object({
  ref: z.string(),
  sha,
  repo: z.object({ full_name: z.string() }),
})
const pull = z.object({
  number: z.number().int().positive(),
  head: side,
  base: side,
  merged: z.boolean(),
  state: z.string(),
  draft: z.boolean().optional(),
  merge_commit_sha: sha.nullish(),
  user: z.object({ login: z.string() }),
})
const statuses = z.array(
  z.object({
    id: z.number(),
    context: z.string(),
    status: z.string(),
    creator: z.object({ login: z.string() }),
  })
)
export async function bounded(response: Response, limit: number) {
  if (!response.ok) throw new DeliveryError('delivery_http_' + response.status)
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      size += r.value.length
      if (size > limit) throw new DeliveryError('response_exceeds_review_limit')
      chunks.push(r.value)
    }
  } finally {
    await reader.cancel()
  }
  return Buffer.concat(chunks).toString('utf8')
}
export class Forge {
  constructor(
    readonly target: Target,
    private readonly token: string,
    private readonly request: typeof fetch = fetch
  ) {}
  static async open(target: Target) {
    const token = (
      await readFile(
        join(
          homedir(),
          '.config',
          'xpert',
          'software-delivery',
          target.credential
        ),
        'utf8'
      )
    ).trim()
    if (!token) throw new DeliveryError('forge_credential_unavailable')
    return new Forge(target, token)
  }
  private async call(path: string, body?: object, limit = 512000) {
    const url =
      this.target.api.replace(/\/$/, '') +
      '/repos/' +
      this.target.repository +
      '/' +
      path
    return bounded(
      await this.request(url, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: 'token ' + this.token,
          'Content-Type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      limit
    )
  }
  async getPR(id: string, n: number) {
    const p = pull.parse(JSON.parse(await this.call('pulls/' + n)))
    if (
      p.number !== n ||
      p.base.repo.full_name !== this.target.repository ||
      p.head.repo.full_name !== this.target.repository ||
      p.base.ref !== this.target.base ||
      p.head.ref !== branch(id) ||
      p.draft ||
      (!p.merged && p.state !== 'open')
    )
      throw new DeliveryError('pr_scope_changed')
    return p
  }
  async includesCommit(head: string, ancestor: string) {
    // The reverse comparison lists commits reachable only from the earlier revision.
    const comparison = JSON.parse(
      await this.call(
        'compare/' + sha.parse(head) + '...' + sha.parse(ancestor)
      )
    )
    return z.number().int().nonnegative().parse(comparison.total_commits) === 0
  }
  private async assertReviewCandidate(id: string, n: number, head: string, base: string) {
    const p = await this.getPR(id, n)
    if (p.merged || p.head.sha !== sha.parse(head) || p.base.sha !== sha.parse(base))
      throw new DeliveryError('review_snapshot_changed')
  }
  async reviewFiles(id: string, n: number, head: string, base: string, paths: string[]): Promise<ReviewSource[]> {
    if (!paths.length || paths.length > 20 || new Set(paths).size !== paths.length)
      throw new DeliveryError('review_file_selection_limit')
    await this.assertReviewCandidate(id, n, head, base)
    const sources: ReviewSource[] = []
    let bytes = 0
    for (const path of paths) {
      const segments = path.split('/')
      if (path.length > 500 || segments.some(s => !s || s === '.' || s === '..' || /[\\\0]/.test(s)))
        throw new DeliveryError('invalid_review_file_path')
      const content = await this.call('raw/' + segments.map(encodeURIComponent).join('/') + '?ref=' + head, undefined, 24000)
      bytes += Buffer.byteLength(content)
      if (content.includes('\0') || bytes > 96000) throw new DeliveryError('review_context_exceeds_limit')
      sources.push({ path, content })
    }
    await this.assertReviewCandidate(id, n, head, base)
    return sources
  }
  async reviewMaterial(id: string, n: number, head: string, base: string) {
    const diff = await this.snapshot(id, n, head, base)
    const tree = z.object({
      truncated: z.literal(false),
      tree: z.array(z.object({ path: z.string(), type: z.enum(['blob', 'tree', 'commit']), size: z.number().optional() })).max(3000),
    }).parse(JSON.parse(await this.call('git/trees/' + head + '?recursive=true', undefined, 512000)))
    const files = tree.tree.filter(e => e.type !== 'tree')
    const complete = files.length > 0 && files.length <= 20 &&
      files.every(e => e.type === 'blob' && e.size !== undefined && e.size <= 24000) &&
      files.reduce((n, e) => n + (e.size ?? 0), 0) <= 96000
    // Small repositories include existing implementation, tests and runner configuration even for test-only PRs.
    // Larger repositories expose the exact inventory; the reviewer selects necessary sources via the scoped read tool.
    const sources = complete ? await this.reviewFiles(id, n, head, base, files.map(e => e.path)) : []
    await this.assertReviewCandidate(id, n, head, base)
    return { head, base, diff, complete, files, sources }
  }
  async snapshot(
    id: string,
    n: number,
    head: string,
    base: string,
    withContext = false
  ) {
    const check = async () => {
      const p = await this.getPR(id, n)
      if (p.merged || p.head.sha !== head || p.base.sha !== base)
        throw new DeliveryError('review_snapshot_changed')
    }
    await check()
    const diff = await this.call('pulls/' + n + '.diff', undefined, 64000)
    await check()
    if (!diff && head === base) {
      const note = 'The PR and target branch point to the same commit, with no new changes. Check whether the existing implementation and tests at the pinned commit satisfy the original requirement; an empty diff alone is not grounds for approval.'
      const context = withContext ? await this.unchangedContext(head) : ''
      await check()
      return note + context
    }
    if (
      !diff.startsWith('diff --git ') ||
      /GIT binary patch|Binary files .* differ|^Subproject commit /m.test(diff)
    )
      throw new DeliveryError('manual_review_for_unavailable_diff')
    if (!withContext) return diff
    // Supply small changed files at the exact reviewed SHA so unchanged definitions can be checked.
    const files = [
      ...new Set(
        [...diff.matchAll(/^\+\+\+ b\/([\w./-]+)$/gm)].map((m) => m[1]!)
      ),
    ]
    const context: string[] = []
    for (const path of files.slice(0, 12)) {
      const segments = path.split('/')
      if (segments.some((s) => !s || s === '.' || s === '..')) continue
      try {
        const body = await this.call(
          'raw/' + segments.map(encodeURIComponent).join('/') + '?ref=' + head,
          undefined,
          12000
        )
        if (!body.includes('\0')) context.push(path + '\n' + body)
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !['response_exceeds_review_limit', 'delivery_http_404'].includes(
            error.message
          )
        )
          throw error
      }
      if (context.join('\n').length >= 24000) break
    }
    return (
      diff +
      (context.length
        ? '\n\nChanged-file context at the pinned commit (read-only material)\n' + context.join('\n\n')
        : '')
    )
  }
  private async unchangedContext(head: string) {
    // Empty diffs are reviewable only with a complete, bounded text snapshot; never a partial tree.
    const tree = z.object({
      truncated: z.literal(false),
      tree: z.array(z.object({
        path: z.string().min(1),
        type: z.enum(['tree', 'blob', 'commit']),
        size: z.number().int().nonnegative().optional(),
      })),
    }).parse(JSON.parse(await this.call('git/trees/' + sha.parse(head) + '?recursive=true', undefined, 64000)))
    const files = tree.tree.filter((entry) => entry.type !== 'tree')
    if (!files.length || files.length > 12 || files.some((entry) => entry.type !== 'blob' || entry.size === undefined || entry.size > 12000))
      throw new DeliveryError('unchanged_snapshot_exceeds_review_limit')
    const context: string[] = []
    let bytes = 0
    for (const file of files) {
      const segments = file.path.split('/')
      if (segments.some((part) => !part || part === '.' || part === '..'))
        throw new DeliveryError('invalid_review_file_path')
      const body = await this.call('raw/' + segments.map(encodeURIComponent).join('/') + '?ref=' + head, undefined, 12000)
      bytes += Buffer.byteLength(body)
      if (body.includes('\0') || bytes > 64000)
        throw new DeliveryError('unchanged_snapshot_exceeds_review_limit')
      context.push(file.path + '\n' + body)
    }
    return '\n\nFull text-file snapshots at the pinned commit (read-only material)\n' + context.join('\n\n')
  }
  async check(commit: string, context: string, user: string) {
    for (let page = 1; page <= 50; page++) {
      const rows = statuses.parse(
        JSON.parse(
          await this.call(
            'commits/' + sha.parse(commit) + '/statuses?limit=50&page=' + page
          )
        )
      )
      const matching = rows.filter((s) => s.context === context)
      if (matching.length) {
        const current = matching.sort((a, b) => b.id - a.id)[0]!
        if (current.creator.login !== user)
          throw new DeliveryError('unexpected_status_writer')
        if (['error', 'failure'].includes(current.status))
          throw new DeliveryError('required_check_failed')
        return current.status === 'success'
      }
      if (rows.length < 50) return false
    }
    throw new DeliveryError('status_history_limit')
  }
  async approve(
    id: string,
    n: number,
    head: string,
    base: string,
    summary: string,
    publish = true
  ) {
    const p = await this.getPR(id, n)
    if (p.merged || p.head.sha !== head || p.base.sha !== base)
      throw new DeliveryError('approved_candidate_changed')
    const identity = z.object({ login: z.string() }).parse(
      JSON.parse(
        await bounded(
          await this.request(this.target.api.replace(/\/$/, '') + '/user', {
            headers: { Authorization: 'token ' + this.token },
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          }),
          12000
        )
      )
    )
    if (identity.login === p.user.login)
      throw new DeliveryError('independent_forge_identity_required')
    const reviews = z.array(
      z.object({
        user: z.object({ login: z.string() }),
        state: z.string(),
        commit_id: z.string(),
        dismissed: z.boolean(),
        stale: z.boolean(),
      })
    )
    for (let page = 1; ; page++) {
      const prior = reviews.parse(
        JSON.parse(
          await this.call('pulls/' + n + '/reviews?limit=50&page=' + page)
        )
      )
      if (
        prior.some(
          (r) =>
            r.user.login === identity.login &&
            r.commit_id === head &&
            r.state === 'APPROVED' &&
            !r.dismissed &&
            !r.stale
        )
      )
        return true
      if (prior.length < 50) break
      if (page === 50) throw new DeliveryError('review_history_limit')
    }
    if (!publish) return false
    await this.call('pulls/' + n + '/reviews', {
      event: 'APPROVED',
      commit_id: head,
      body: summary,
    })
    return true
  }
  async protectedBranch() {
    const rule = z
      .object({
        enable_push: z.boolean(),
        enable_force_push: z.boolean(),
        required_approvals: z.number(),
        enable_status_check: z.boolean(),
        status_check_contexts: z.array(z.string()),
        block_admin_merge_override: z.boolean(),
      })
      .parse(
        JSON.parse(
          await this.call(
            'branch_protections/' + encodeURIComponent(this.target.base)
          )
        )
      )
    if (
      rule.enable_push ||
      rule.enable_force_push ||
      rule.required_approvals < 1 ||
      !rule.enable_status_check ||
      !rule.status_check_contexts.includes(this.target.ciContext) ||
      !rule.block_admin_merge_override
    )
      throw new DeliveryError('protected_branch_required')
  }
  async merge(id: string, n: number, head: string, base: string) {
    const p = await this.getPR(id, n)
    if (p.head.sha !== head) throw new DeliveryError('pr_head_changed')
    if (p.merged) return sha.parse(p.merge_commit_sha)
    if (p.base.sha !== base) throw new DeliveryError('reviewed_base_changed')
    await this.protectedBranch()
    if (!(await this.check(head, this.target.ciContext, this.target.ciUser)))
      throw new DeliveryError('ci_not_green')
    await this.call('pulls/' + n + '/merge', {
      Do: 'merge',
      head_commit_id: head,
      force_merge: false,
      delete_branch_after_merge: false,
    })
    const merged = await this.getPR(id, n)
    if (!merged.merged || merged.head.sha !== head)
      throw new DeliveryError('merge_outcome_unknown')
    return sha.parse(merged.merge_commit_sha)
  }
  async running(commit: string) {
    const res = await this.request(this.target.versionUrl, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    if ([502, 503, 504].includes(res.status)) return null
    const live = z
      .object({ commit: sha, version: z.string().trim().min(1).max(150) })
      .parse(JSON.parse(await bounded(res, 8000)))
    if (live.commit !== commit) return null
    if (!this.target.shortVersionUrl) return live
    const shortResponse = await this.request(this.target.shortVersionUrl, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    const short = z
      .object({
        version: z.string(),
        commit: z.string().regex(/^[a-f0-9]{8}$/),
      })
      .parse(JSON.parse(await bounded(shortResponse, 8000)))
    if (short.version !== live.version || short.commit !== commit.slice(0, 8))
      throw new DeliveryError('running_short_version_mismatch')
    return { ...live, shortCommit: short.commit }
  }
}
