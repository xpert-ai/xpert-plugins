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
  '执行边界：你就是运行在项目 Computer 内的 Codex CLI。直接使用自身的终端、文件编辑与测试工具完成任务；原需求中“通过 Computer/Codex”已由本次派发实现，不需要再次寻找 Computer、Codex 或 Xpert 协调工具。',
  'delivery_get_submitter、delivery_submit_pr 和 Project Task 工具由协调助手调用。插件已将提交器写入本项目目录，按任务书给出的项目相对路径读取并核对 SHA-256，然后用 node 执行。不得重写或转抄脚本。',
  '在当前任务提供的项目根目录操作。按任务书设置 DELIVERY_RECEIPT 并将回执写到 checkout 外。实际测试、推送、PR 和回执全部完成才报告交付成功。缺少回执时检查远端 PR 后恢复，不得仅返回说明文字当作已完成。',
].join('\n')
