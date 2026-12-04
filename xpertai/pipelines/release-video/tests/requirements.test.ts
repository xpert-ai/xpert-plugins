import 'reflect-metadata'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { ConflictException } from '@nestjs/common'
import { ContentDocumentsRuntimeCapability, ProjectFilesRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { VideoRequirements } from '../src/lib/requirements.js'
import { parseRequirements } from '../src/lib/requirements-parser.js'
import { bytesDigest } from '../src/lib/constants.js'
import { validateRequirementsReceipt } from '../src/lib/validation.js'
import { VideoService } from '../src/lib/service.js'
import { TEMPLATE_REF } from '../src/lib/constants.js'
import { prepareFiles } from '../src/lib/files.js'

const id = '11111111-1111-4111-a111-111111111111'
const c = { projectId: id, actor: { tenantId: id, organizationId: id, userId: id } }
const source = { kind: 'file' as const, path: 'video-briefs/project.md' }
const template = await readFile(new URL('../skills/release-video/assets/requirements-template.md', import.meta.url), 'utf8')
const markdown = template.replace('{{主题}}', 'Project 概念与使用').replace('{{受众}}', '初次使用者')
  .replace('{{GitHub 仓库 URL}}', 'https://github.com/xpert-ai/xpert.git')
  .replace('{{完整起始提交 SHA}}', 'a'.repeat(40)).replace('{{完整结束提交 SHA}}', 'b'.repeat(40))
  .replace('{{明确内容要求}}', '解释 Project 如何管理需求文件和交付。')

function fixture() {
  const storage = new Map<string, Buffer>([[source.path, Buffer.from(markdown)]])
  const calls: any[] = []
  const files = {
    mkdir: async () => {},
    read: async (input: any) => {
      calls.push(input)
      const buffer = storage.get(input.path)
      if (!buffer) throw Error('not found')
      return { buffer, sha256: bytesDigest(buffer) }
    },
    write: async (input: any) => {
      calls.push(input)
      const previous = storage.get(input.path)
      if ((previous ? bytesDigest(previous) : null) !== input.expectedHash) throw new ConflictException('changed')
      storage.set(input.path, Buffer.from(input.buffer))
    }
  }
  const documents = { preview: async (input: any) => {
    calls.push(input)
    return { revision: { resourceId: id, id }, markdown }
  } }
  const store = { access: async (scope: any, mode: any) => {
    calls.push({ scope, mode })
    if (scope.projectId !== c.projectId || scope.actor.tenantId !== c.actor.tenantId) throw Error('denied')
  }, capabilities: { require: (capability: any) => {
    if (capability === ProjectFilesRuntimeCapability) return files
    assert.equal(capability, ContentDocumentsRuntimeCapability)
    return documents
  } } }
  return { service: new VideoRequirements(store as any), storage, calls, store, documents }
}

test('parses explicit specifications and mandatory items, preserving creative prose as the source', () => {
  const result = parseRequirements(markdown)
  assert.equal(result.brief.topic, 'Project 概念与使用')
  assert.equal(result.brief.video.durationSeconds, 60)
  assert.equal(result.checks.length, 2)
  assert.deepEqual(result.checks, parseRequirements(markdown + '\n更多配色偏好：蓝色。').checks)
  assert.deepEqual(parseRequirements(markdown + '\n## 文案示例\n\n演示 {{variable}} 占位语法。').brief, result.brief)
  for (const invalid of [template, markdown.replace('| 宽度 | 1920 |', ''), markdown + '\n## 制作规格\n| 宽度 | 1080 |',
    markdown.replace('自动完成', '先确认分镜'), markdown.replace('- 无\n\n## 参考链接', '- ../secret | logo\n\n## 参考链接')])
    assert.throws(() => parseRequirements(invalid))
})

test('draft saves require current hash and preserve authentication scope; incomplete files remain editable', async () => {
  const f = fixture(), first = await f.service.read(c, source)
  await assert.rejects(f.service.save(c, { path: source.path, markdown: template, expectedHash: null }), /changed/)
  await f.service.save(c, { path: source.path, markdown: template, expectedHash: first.sha256 })
  assert.equal((await f.service.inspect(c, source)).ready, false)
  await assert.rejects(f.service.save(c, { path: source.path, markdown, expectedHash: first.sha256 }), /changed/)
  await assert.rejects(f.service.read({ ...c, projectId: 'foreign' }, source), /denied/)
  assert.ok(f.calls.filter((call) => call.path).every((call) => call.actor === c.actor && call.projectId === c.projectId))
})

test('saving returns validation of the persisted bytes without a second file read', async () => {
  const f = fixture()
  const saved = await f.service.save(c, { path: 'video-briefs/new.md', markdown, expectedHash: null })
  assert.equal(saved.ready, true)
  assert.equal(saved.sha256, bytesDigest(f.storage.get(saved.source.path)!))
  assert.deepEqual(saved.ready && saved.brief, parseRequirements(markdown).brief)
  assert.equal(f.calls.filter((call) => call.path && !call.buffer).length, 0)
  const draft = await f.service.save(c, { path: saved.source.path, markdown: template, expectedHash: saved.sha256 })
  assert.equal(draft.saved, true)
  assert.equal(draft.ready, false)
  assert.ok(!draft.ready && draft.issues.length > 0)
})

test('freezes exact document bytes including BOM and materials; edits cannot alter fixed inputs', async () => {
  const f = fixture()
  const text = '\ufeff' + markdown.replace('- 无\n\n## 参考链接', '- assets/logo.png | 品牌标志\n\n## 参考链接')
  f.storage.set(source.path, Buffer.from(text))
  f.storage.set('assets/logo.png', Buffer.from('original image'))
  const { sha256 } = await f.service.read(c, source), reference = { source, sha256 }
  await assert.rejects(f.service.freeze(c, id, { source, sha256: '0'.repeat(64) }), /REQUIREMENTS_CHANGED/)
  const brief = await f.service.freeze(c, id, reference)
  assert.equal(brief.requirements.sha256, reference.sha256)
  assert.equal(f.storage.get(brief.requirements.path)!.toString(), text)
  f.storage.set(source.path, Buffer.from(markdown + '\n修改偏好'))
  f.storage.set('assets/logo.png', Buffer.from('new image'))
  assert.equal(f.storage.get(brief.requirements.materials[0].path)!.toString(), 'original image')
  assert.equal(bytesDigest(f.storage.get(brief.requirements.path)!), reference.sha256)
  await assert.rejects(f.service.freeze(c, id, reference), /REQUIREMENTS_CHANGED/)
})

test('reads a named historical ContentDocument revision in the authorized Project', async () => {
  const f = fixture(), source = { kind: 'document' as const, documentId: id, revisionId: id }
  assert.equal((await f.service.inspect(c, source)).ready, true)
  assert.deepEqual(f.calls.at(-1), { ...c, resourceId: id, revisionId: id })
  f.documents.preview = async () => ({ revision: { resourceId: 'foreign', id }, markdown })
  await assert.rejects(f.service.read(c, source), /REVISION_MISMATCH/)
})

test('stage inputs use frozen requirements and detect tampering before dispatch', async () => {
  const f = fixture(), read = await f.service.read(c, source)
  const brief = await f.service.freeze(c, id, { source, sha256: read.sha256 })
  const evidence = { store: { ...f.store, current: async () => ({ brief }) } }
  const context = { ...c, subjects: [{}], work: { operationId: id } }
  f.storage.set(source.path, Buffer.from('new draft must not reach this run'))
  const inputs = await prepareFiles(evidence as any, context as any, 'research')
  assert.equal(f.storage.get(inputs.requirements!.path)!.toString(), markdown)
  assert.ok(f.storage.has(`.release-video/stages/${id}/skill/references/requirements-intake.md`))
  f.storage.set(brief.requirements.path, Buffer.from('tampered'))
  await assert.rejects(prepareFiles(evidence as any, context as any, 'research'), /SNAPSHOT_CHANGED/)
})

test('independent requirements receipt binds every required item to the exact document', async () => {
  const f = fixture(), read = await f.service.read(c, source), brief = await f.service.freeze(c, id, { source, sha256: read.sha256 })
  const receipt = { requirementsSha256: brief.requirements.sha256,
    checks: brief.requirements.checks.map((check) => ({ id: check.id, verdict: 'pass', evidence: '00:05 画面及旁白核查' })) }
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value))
  validateRequirementsReceipt(encode(receipt), brief, 'pass')
  for (const invalid of [{ ...receipt, requirementsSha256: '0'.repeat(64) }, { ...receipt, checks: receipt.checks.slice(1) },
    { ...receipt, checks: [receipt.checks[0], receipt.checks[0]] },
    { ...receipt, checks: receipt.checks.map((item) => ({ ...item, verdict: 'fail' })) }])
    assert.throws(() => validateRequirementsReceipt(encode(invalid), brief, 'pass'))
})

test('start replay uses the pinned receipt after draft edits and rejects reusing its ID for another document', async () => {
  const f = fixture(), reference = await f.service.read(c, source)
  let row: any, freezes = 0
  const store = { access: async () => ({ applicationKey: '@xpert-ai/pipeline-release-video:release-video', projectTypeKey: 'release_video' }),
    briefs: { findOneBy: async () => row, create: (value: any) => value, insert: async (value: any) => { row = value }, update: async () => {} },
    capabilities: { require: () => ({ binding: async () => ({ configuration: { binding: { templateRef: TEMPLATE_REF } } }),
      start: async () => ({ instanceId: id }) }) } }
  const service = new VideoService(store as any, {} as any, { freeze: async (...args: any[]) => {
    freezes++; return f.service.freeze(args[0], args[1], args[2])
  } } as any)
  const input = { requestId: id, bindingId: id, requirements: { source, sha256: reference.sha256 } }
  const first = await service.start(c, input)
  f.storage.set(source.path, Buffer.from('changed after launch'))
  assert.deepEqual(await service.start(c, input), first)
  assert.equal(freezes, 1)
  await assert.rejects(service.start(c, { ...input, requirements: { source, sha256: '0'.repeat(64) } }), /START_REQUEST_CHANGED/)
})
