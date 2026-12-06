import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { ConflictException } from '@nestjs/common'
import type { ProjectFilesApi, ProjectFileScope } from '@xpert-ai/plugin-sdk'
export const submitter = readFileSync(
  new URL('../bin/submit-tested-pr.mjs', import.meta.url),
  'utf8',
)
export const submitterHash = createHash('sha256')
  .update(submitter)
  .digest('hex')
export const submitterPath =
  'delivery/submit-tested-pr-' + submitterHash.slice(0, 12) + '.mjs'

// The host owns the volume mapping. Never make the model copy executable bytes.
export async function stageSubmitter(files: ProjectFilesApi, scope: ProjectFileScope, caseId: string) {
  const folder = 'delivery/' + caseId
  const path = folder + '/submit-tested-pr-' + submitterHash + '.mjs'
  await files.mkdir({ ...scope, path: folder })
  try {
    const written = await files.write({ ...scope, path, buffer: Buffer.from(submitter), expectedHash: null })
    if (written.sha256 !== submitterHash) throw new Error('delivery_submitter_write_mismatch')
  } catch (error) {
    if (!(error instanceof ConflictException)) throw error
    const existing = await files.read({ ...scope, path })
    if (createHash('sha256').update(existing.buffer).digest('hex') !== submitterHash)
      throw new ConflictException('delivery_submitter_changed')
  }
  return { path, sha256: submitterHash }
}
export const cliExecutionInstructions = [
  'Execution boundary: you are Codex CLI running inside the project Computer. Use your own terminal, file editing and testing tools to complete the task. This dispatch already fulfills the requirement to work through Computer/Codex; do not look for additional Computer, Codex or Xpert coordination tools.',
  'The coordinating Assistant calls delivery_get_submitter, delivery_submit_pr and Project Task tools. The plugin has written the submitter into this project directory. Read it at the project-relative path in the task brief, verify its SHA-256, then execute it with node. Do not rewrite or transcribe the script.',
  'Run node <submitter-path> --preflight <cloneUrl> before implementation to check the Computer Git helper and repository access. This is read-only. If it fails, retain the concrete diagnostic and resolve that cause; do not expose or substitute credentials. Submission repeats the check before tests and reports the evidence and effects of this attempt if interrupted.',
  'Work in the project root provided by the current task. Set DELIVERY_RECEIPT as instructed and write the receipt outside the checkout. Report successful delivery only after actual tests, push, PR submission and receipt creation have all completed. If the receipt is missing, inspect the remote PR before recovering; explanatory text alone does not constitute completion.',
].join('\n')
