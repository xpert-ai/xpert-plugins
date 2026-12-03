// The Markdown is authoritative. Only explicitly named specification cells are interpreted;
// all creative prose travels unchanged to the producer and independent reviewer.
import { createHash } from 'node:crypto'
import { briefSchema } from './schemas.js'
import { filePath, requirementCheckSchema } from './requirements-schema.js'

export const MAX_REQUIREMENTS_BYTES = 64 * 1024
const fields = ['主题', '受众', '仓库', '起始提交', '结束提交', '时长（秒）', '宽度', '高度', '帧率', '语言', '音频', '流程'] as const
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export function parseRequirements(markdown: string) {
  if (Buffer.byteLength(markdown, 'utf8') > MAX_REQUIREMENTS_BYTES || markdown.includes('\0'))
    throw new Error('VIDEO_REQUIREMENTS_INVALID:文档过大或含有无效字符')
  const values = new Map<string, string>()
  const checks: Array<ReturnType<typeof requirementCheckSchema.parse>> = []
  const materials: Array<{ path: string; purpose: string }> = []
  let section = '', fenced = false
  for (const line of markdown.split(/\r?\n/u)) {
    if (/^\s*(```|~~~)/u.test(line)) { fenced = !fenced; continue }
    if (fenced) continue
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/u.exec(line)
    if (heading) { section = heading[1]; continue }
    if (section === '制作规格' && line.trim().startsWith('|')) {
      const cells = line.trim().replace(/^\||\|$/gu, '').split('|').map((cell) => cell.trim())
      if (cells.length !== 2) throw new Error('VIDEO_REQUIREMENTS_INVALID:制作规格每行必须有两列')
      const [key, value] = cells
      if ((key === '项目' && value === '要求') || /^:?-+:?$/u.test(key)) continue
      if (!fields.some((field) => field === key)) throw new Error(`VIDEO_REQUIREMENTS_INVALID:未知规格 ${key}`)
      if (values.has(key)) throw new Error(`VIDEO_REQUIREMENTS_INVALID:重复规格 ${key}`)
      if (!value) throw new Error(`VIDEO_REQUIREMENTS_INVALID:缺少 ${key}`)
      if (/^\{\{[^{}\n]+\}\}$/u.test(value)) throw new Error(`VIDEO_REQUIREMENTS_INVALID:请先填写 ${key}`)
      values.set(key, value)
    }
    const item = /^\s*[-*]\s+(.+)$/u.exec(line)?.[1].trim()
    if (!item) continue
    if (section === '必须包含' || section === '禁止出现' || section === '验收要求') {
      if (item === '无') continue
      if (item === '{{明确内容要求}}') throw new Error('VIDEO_REQUIREMENTS_INVALID:请先填写明确内容要求')
      const check = requirementCheckSchema.parse({ id: `req-${hash(section + '\n' + item).slice(0, 16)}`, section, text: item })
      if (checks.some((value) => value.id === check.id)) throw new Error('VIDEO_REQUIREMENTS_INVALID:重复要求')
      checks.push(check)
    }
    if (section === '素材文件') {
      if (item === '无') continue
      const separator = item.indexOf(' | ')
      if (separator < 1) throw new Error('VIDEO_REQUIREMENTS_INVALID:素材使用 路径 | 用途 格式')
      const path = filePath.parse(item.slice(0, separator)), purpose = item.slice(separator + 3).trim()
      if (!purpose || purpose.length > 1000 || materials.some((material) => material.path === path))
        throw new Error('VIDEO_REQUIREMENTS_INVALID:素材用途缺失或路径重复')
      materials.push({ path, purpose })
    }
  }
  const missing = fields.filter((key) => !values.has(key))
  if (missing.length) throw new Error(`VIDEO_REQUIREMENTS_INVALID:缺少规格 ${missing.join('、')}`)
  if (values.get('流程') !== '自动完成') throw new Error('VIDEO_REQUIREMENTS_INVALID:当前仅支持自动完成；使用向用户提问说明可选方式')
  if (!['无音频', '需要音频'].includes(values.get('音频')!)) throw new Error('VIDEO_REQUIREMENTS_INVALID:音频填写 无音频 或 需要音频；配音和音乐的具体要求写入正文')
  const number = (key: string) => {
    const value = values.get(key)!
    if (!/^\d+$/u.test(value)) throw new Error(`VIDEO_REQUIREMENTS_INVALID:${key} 必须是整数`)
    return Number(value)
  }
  if (!checks.length || checks.length > 30 || materials.length > 10) throw new Error('VIDEO_REQUIREMENTS_INVALID:需要 1–30 项明确要求，最多 10 个素材文件')
  const brief = briefSchema.parse({ topic: values.get('主题'), audience: values.get('受众'),
    repository: { url: values.get('仓库'), fromSha: values.get('起始提交'), toSha: values.get('结束提交') },
    video: { durationSeconds: number('时长（秒）'), width: number('宽度'), height: number('高度'), fps: number('帧率'),
      language: values.get('语言'), requireAudio: values.get('音频') === '需要音频' } })
  return { brief, checks, materials }
}
