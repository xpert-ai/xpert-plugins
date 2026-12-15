import type { MessageStructureObject } from 'imapflow'
import { MAIL_MAX_DOWNLOAD_BYTES, MAIL_MAX_HTML_CHARS } from './constants.js'
import type { MailAttachmentDto, MailFolderRole } from './types.js'

const ENCODED_WORD_PATTERN = /=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g
const RFC2231_SINGLE_PATTERN = /^([^']*)'[^']*'(.*)$/
const HTML_META_CHARSET_PATTERN = /<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)\s*["']?/i

export type BodyStructureInspection = {
  textParts: MessageStructureObject[]
  htmlParts: MessageStructureObject[]
  attachments: MailAttachmentDto[]
  regularAttachments: MailAttachmentDto[]
}

export function normalizeCharsetLabel(charset?: string): string | undefined {
  if (!charset) {
    return undefined
  }
  const compact = charset.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!compact) {
    return undefined
  }
  if (compact === 'utf8' || compact === 'utf8mb4') return 'utf-8'
  if (compact === 'ascii' || compact === 'usascii') return 'utf-8'
  if (compact === 'gb2312' || compact === 'gbk' || compact === 'cp936' || compact === 'xcp936' || compact === 'csgb2312') {
    return 'gb18030'
  }
  if (compact === 'gb18030') return 'gb18030'
  if (compact === 'big5' || compact === 'big5hkscs') return 'big5'
  if (compact === 'shiftjis' || compact === 'sjis' || compact === 'windows31j' || compact === 'cp932') return 'shift_jis'
  if (compact === 'euckr' || compact === 'ksc56011987' || compact === 'cp949') return 'euc-kr'
  if (compact === 'iso88591' || compact === 'latin1') return 'windows-1252'
  return charset.trim().toLowerCase()
}

export function decodeBytesWithCharset(bytes: Uint8Array, charset?: string): string {
  const normalized = normalizeCharsetLabel(charset)
  if (normalized) {
    try {
      return new TextDecoder(normalized, { fatal: false }).decode(bytes)
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

export function decodeBodyBytes(
  buffer: Buffer,
  options: {
    downloadMetaCharset?: string
    structureCharset?: string
    isHtml?: boolean
  }
): string {
  const metaNormalized = normalizeCharsetLabel(options.downloadMetaCharset)
  if (metaNormalized === 'utf-8') {
    return buffer.toString('utf8')
  }

  const declared =
    normalizeCharsetLabel(options.downloadMetaCharset) ??
    normalizeCharsetLabel(options.structureCharset) ??
    (options.isHtml ? detectHtmlCharset(buffer) : undefined)

  if (declared) {
    return decodeBytesWithCharset(buffer, declared)
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return decodeBytesWithCharset(buffer, 'gb18030')
  }
}

export function decodeMimeText(input: string): string {
  if (!input || !input.includes('=?')) {
    return input
  }

  type Token =
    | { kind: 'text'; value: string }
    | { kind: 'word'; charset: string; bytes: Buffer }

  const tokens: Token[] = []
  let lastIndex = 0
  for (const match of input.matchAll(ENCODED_WORD_PATTERN)) {
    const index = match.index ?? 0
    if (index > lastIndex) {
      tokens.push({ kind: 'text', value: input.slice(lastIndex, index) })
    }
    const charset = normalizeCharsetLabel(match[1]) ?? 'utf-8'
    const encoding = match[2].toUpperCase()
    const payload = match[3]
    const bytes = encoding === 'B' ? decodeBase64Bytes(payload) : decodeQEncodingBytes(payload)
    tokens.push({ kind: 'word', charset, bytes })
    lastIndex = index + match[0].length
  }
  if (lastIndex < input.length) {
    tokens.push({ kind: 'text', value: input.slice(lastIndex) })
  }

  const output: string[] = []
  let pendingCharset: string | undefined
  let pendingChunks: Buffer[] = []

  const flushPending = () => {
    if (!pendingChunks.length) {
      return
    }
    output.push(decodeBytesWithCharset(Buffer.concat(pendingChunks), pendingCharset))
    pendingChunks = []
    pendingCharset = undefined
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.kind === 'text') {
      const prev = tokens[i - 1]
      const next = tokens[i + 1]
      if (/^\s+$/.test(token.value) && prev?.kind === 'word' && next?.kind === 'word') {
        continue
      }
      flushPending()
      output.push(token.value)
      continue
    }

    if (pendingCharset && pendingCharset === token.charset) {
      pendingChunks.push(token.bytes)
    } else {
      flushPending()
      pendingCharset = token.charset
      pendingChunks = [token.bytes]
    }
  }
  flushPending()

  return output.join('')
}

export function decodeRfc2231ParamValue(params: Record<string, string> | undefined, baseName: string): string | undefined {
  if (!params) {
    return undefined
  }
  const lowerEntries = Object.entries(params).map(([key, value]) => [key.toLowerCase(), value] as const)
  const continuations: Array<{ index: number; encoded: boolean; value: string }> = []

  for (const [key, value] of lowerEntries) {
    if (key === `${baseName}*`) {
      const decoded = decodeSingleRfc2231(value)
      if (decoded) {
        return decoded
      }
    }
    const match = key.match(new RegExp(`^${escapeRegExp(baseName)}\\*(\\d+)(\\*?)$`))
    if (match) {
      continuations.push({
        index: Number(match[1]),
        encoded: match[2] === '*',
        value
      })
    }
  }

  if (continuations.length) {
    continuations.sort((left, right) => left.index - right.index)
    let charset: string | undefined
    const decodedSegments: Buffer[] = []
    for (let i = 0; i < continuations.length; i++) {
      const segment = continuations[i]
      let text = segment.value
      if (i === 0 && segment.encoded) {
        const headerMatch = text.match(RFC2231_SINGLE_PATTERN)
        if (headerMatch) {
          charset = headerMatch[1] || 'utf-8'
          text = headerMatch[2]
        }
      }
      decodedSegments.push(segment.encoded ? decodePercentBytes(text) : Buffer.from(text, 'utf8'))
    }
    const combined = decodeBytesWithCharset(Buffer.concat(decodedSegments), charset ?? 'utf-8')
    return decodeMimeText(combined)
  }

  const plain = lowerEntries.find(([key]) => key === baseName)?.[1]
  if (!plain) {
    return undefined
  }
  const possibleRfc2231 = decodeSingleRfc2231(plain)
  return decodeMimeText(possibleRfc2231 ?? plain)
}

function attachmentName(node: MessageStructureObject): string | undefined {
  return decodeRfc2231ParamValue(node.dispositionParameters, 'filename') ||
    decodeRfc2231ParamValue(node.parameters, 'name')
}

export function resolveAttachmentFilename(node: MessageStructureObject, fallbackPart: string): string {
  return sanitizeFilename(attachmentName(node) || `attachment-${fallbackPart}`)
}

export function base64WireLimit(decodedBytes: number): number {
  return Math.ceil(decodedBytes * 1.45) + 4096
}

function attachmentSizes(node: MessageStructureObject) {
  const transferEncoding = node.encoding?.trim().toLowerCase()
  if (typeof node.size !== 'number') return transferEncoding ? { transferEncoding } : {}

  const encodedSizeBytes = node.size
  const wire = { encodedSizeBytes, ...(transferEncoding ? { transferEncoding } : {}) }
  if (transferEncoding === 'base64') {
    const lineBreakBytes = 2 * Math.floor(encodedSizeBytes / (76 + 2))
    const groups = Math.floor((encodedSizeBytes - lineBreakBytes) / 4)
    const estimatedDecodedSizeBytes = Math.max(0, groups * 3 - 2)
    const uncertainLimit = estimatedDecodedSizeBytes > MAIL_MAX_DOWNLOAD_BYTES &&
      encodedSizeBytes <= base64WireLimit(MAIL_MAX_DOWNLOAD_BYTES)
    return {
      ...wire,
      estimatedDecodedSizeBytes,
      ...(uncertainLimit ? {} : { sizeBytes: estimatedDecodedSizeBytes })
    }
  }
  if (transferEncoding && !['7bit', '8bit', 'binary'].includes(transferEncoding)) return wire
  return { ...wire, sizeBytes: encodedSizeBytes }
}

export function inspectBodyStructure(structure?: MessageStructureObject): BodyStructureInspection {
  const textParts: MessageStructureObject[] = []
  const htmlParts: MessageStructureObject[] = []
  const attachments: MailAttachmentDto[] = []

  if (!structure) {
    return { textParts, htmlParts, attachments, regularAttachments: [] }
  }

  const walk = (node: MessageStructureObject, inMultipartRelated: boolean) => {
    const mimeType = (node.type || 'application/octet-stream').toLowerCase()
    const isMultipart = mimeType.startsWith('multipart/')
    const nextInRelated = inMultipartRelated || mimeType === 'multipart/related'

    if (isMultipart) {
      for (const child of node.childNodes ?? []) {
        walk(child, nextInRelated)
      }
      return
    }

    const disposition = node.disposition?.toLowerCase()
    const contentId = cleanContentId(node.id)
    const explicitFilename = attachmentName(node)
    const partId = node.part || '1'

    const isBodyCandidate =
      (mimeType === 'text/plain' || mimeType === 'text/html') &&
      disposition !== 'attachment' &&
      !explicitFilename

    if (isBodyCandidate) {
      if (mimeType === 'text/plain') {
        textParts.push(node)
      } else {
        htmlParts.push(node)
      }
      return
    }

    const isAttachmentLike =
      disposition === 'attachment' ||
      Boolean(explicitFilename) ||
      disposition === 'inline' ||
      Boolean(contentId) ||
      mimeType === 'message/rfc822'

    if (isAttachmentLike) {
      const isInline =
        disposition !== 'attachment' &&
        ((Boolean(contentId) && (inMultipartRelated || mimeType.startsWith('image/') || disposition === 'inline')) ||
          (disposition === 'inline' && (mimeType.startsWith('image/') || inMultipartRelated)))

      const filename = sanitizeFilename(explicitFilename || `attachment-${partId}`)
      attachments.push({
        attachmentId: partId,
        filename,
        ...(!explicitFilename ? { generatedFilename: true as const } : {}),
        ...(explicitFilename && explicitFilename !== filename ? { originalFilename: explicitFilename } : {}),
        mimeType,
        ...attachmentSizes(node),
        isInline,
        ...(contentId ? { contentId } : {})
      })
    }
  }

  walk(structure, false)
  const regularAttachments = attachments.filter((item) => !item.isInline)
  return { textParts, htmlParts, attachments, regularAttachments }
}

export function sanitizeEmailHtml(html: string, maxChars: number = MAIL_MAX_HTML_CHARS): string {
  const cleaned = html
    .replaceAll('\u0000', '')
    .replace(/<(script|style|iframe|object|embed|form|noscript|head|title)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(meta|link|base|script|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(href|src|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, '')
    .trim()
  return cleaned.slice(0, maxChars)
}

export function resolveFolderRole(specialUse?: string, name?: string, path?: string): MailFolderRole | undefined {
  const normalizedSpecialUse = specialUse?.trim().toLowerCase()
  switch (normalizedSpecialUse) {
    case '\\inbox':
      return 'inbox'
    case '\\sent':
      return 'sent'
    case '\\drafts':
      return 'drafts'
    case '\\trash':
      return 'trash'
    case '\\junk':
      return 'junk'
    case '\\archive':
      return 'archive'
    case '\\flagged':
      return 'flagged'
    case '\\all':
      return 'all'
    default:
      break
  }

  const candidate = (name || path || '').trim().toLowerCase()
  if (candidate === 'inbox' || candidate === '收件箱') return 'inbox'
  if (['sent', 'sent items', 'sent messages', '已发送', '发件箱'].includes(candidate)) return 'sent'
  if (['drafts', 'draft', '草稿箱', '草稿'].includes(candidate)) return 'drafts'
  if (['trash', 'deleted', 'deleted items', 'deleted messages', '已删除', '废纸篓'].includes(candidate)) return 'trash'
  if (['junk', 'junk e-mail', 'spam', 'bulk mail', '垃圾邮件'].includes(candidate)) return 'junk'
  if (['archive', '归档'].includes(candidate)) return 'archive'
  return undefined
}

export function sanitizeFilename(value: string): string {
  const sanitized = value
    .normalize('NFKC')
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0)
      return code <= 31 || code === 127 || character === '/' || character === '\\' || character === ':'
        ? '_'
        : character
    })
    .join('')
    .replace(/\.\.+/g, '.')
    .trim()
  const limit = 180
  if (sanitized.length <= limit) return sanitized || 'attachment'
  const dot = sanitized.lastIndexOf('.')
  const suffix = dot > 0 ? sanitized.slice(dot) : ''
  if (suffix.length >= limit) return 'attachment'
  const stem = sanitized.slice(0, limit - suffix.length).replace(/[\uD800-\uDBFF]$/, '')
  return stem + suffix
}

function cleanContentId(value?: string): string | undefined {
  if (!value) {
    return undefined
  }
  const trimmed = value.trim().replace(/^<+|>+$/g, '').trim()
  return trimmed || undefined
}

function detectHtmlCharset(buffer: Buffer): string | undefined {
  const head = buffer.subarray(0, 4096).toString('latin1')
  const match = head.match(HTML_META_CHARSET_PATTERN)
  return normalizeCharsetLabel(match?.[1])
}

function decodeSingleRfc2231(value: string): string | undefined {
  const match = value.match(RFC2231_SINGLE_PATTERN)
  if (!match) {
    return undefined
  }
  const charset = normalizeCharsetLabel(match[1])
  if (!charset) {
    return undefined
  }
  return decodeBytesWithCharset(decodePercentBytes(match[2]), charset)
}

function decodePercentBytes(value: string): Buffer {
  const bytes: number[] = []
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '%' && i + 2 < value.length && /^[0-9a-fA-F]{2}$/.test(value.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(value.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      const encoded = Buffer.from(value[i], 'utf8')
      for (const byte of encoded) {
        bytes.push(byte)
      }
    }
  }
  return Buffer.from(bytes)
}

function decodeBase64Bytes(payload: string): Buffer {
  return Buffer.from(payload.replace(/\s+/g, ''), 'base64')
}

function decodeQEncodingBytes(payload: string): Buffer {
  const bytes: number[] = []
  for (let i = 0; i < payload.length; i++) {
    const ch = payload[i]
    if (ch === '_') {
      bytes.push(0x20)
    } else if (ch === '=' && i + 2 < payload.length && /^[0-9a-fA-F]{2}$/.test(payload.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(payload.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff)
    }
  }
  return Buffer.from(bytes)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
