import type { Readable } from 'node:stream'
import type { FetchMessageObject, MessageAddressObject, MessageStructureObject, SearchObject } from 'imapflow'
import addressparser from 'nodemailer/lib/addressparser/index.js'
import { convert } from 'html-to-text'
import { z } from 'zod/v3'
import {
  MAIL_LOGOUT_TIMEOUT_MS,
  MAIL_MAX_BODY_BYTES,
  MAIL_MAX_BODY_CHARS,
  MAIL_MAX_HTML_CHARS
} from './constants.js'
import { MailConnectorError, type MailProtocolErrorContext } from './errors.js'
import type { ImapClientFactory } from './imap-client.factory.js'
import { decodeBodyBytes, decodeMimeText, inspectBodyStructure, sanitizeEmailHtml } from './mime-utils.js'
import type { MailAddressDto, MailConnectorCredential, MailImapCredential, MailSummaryDto } from './types.js'

export type SearchFilterCriteria = {
  from?: string
  subject?: string
  since?: string
  before?: string
  unreadOnly?: boolean
  hasAttachment?: boolean
}

export async function safelyCloseImapClient(client: ReturnType<ImapClientFactory['create']>): Promise<void> {
  if (!client.usable) {
    client.close()
    return
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      client.logout(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('IMAP logout timeout')), MAIL_LOGOUT_TIMEOUT_MS)
        timer.unref?.()
      })
    ])
  } catch {
    client.close()
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
    client.close()
  }
}

function parseSearchDate(value: string, field: 'since' | 'before'): Date {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new MailConnectorError('MAIL_QUERY_INVALID', `The search ${field} date is invalid.`)
  }
  return date
}

export function parseIncrementalSince(value?: string): { searchDate?: Date; timestamp?: number } {
  if (value === undefined) return {}
  if (z.string().date().safeParse(value).success) return { searchDate: parseSearchDate(value, 'since') }
  if (!z.string().datetime({ offset: true }).safeParse(value).success) {
    throw new MailConnectorError('MAIL_QUERY_INVALID', 'The search since date is invalid.')
  }
  const searchDate = parseSearchDate(value, 'since')
  const timestamp = searchDate.getTime()
  searchDate.setUTCDate(searchDate.getUTCDate() - 1)
  return { searchDate, timestamp }
}

export function matchesIncrementalSince(message: FetchMessageObject, timestamp?: number): boolean {
  if (timestamp === undefined) return true
  const received = toIsoDate(message.internalDate) ?? toIsoDate(message.envelope?.date)
  return received !== undefined && Date.parse(received) >= timestamp
}

export function buildSearchCriteria(input: SearchFilterCriteria, beforeUid?: number): SearchObject {
  const since = input.since ? parseSearchDate(input.since, 'since') : undefined
  const before = input.before ? parseSearchDate(input.before, 'before') : undefined

  if (since && before && before <= since) {
    throw new MailConnectorError('MAIL_QUERY_INVALID', 'The search before date must be after the since date.')
  }
  if (since && before && before.getTime() - since.getTime() > 366 * 24 * 60 * 60 * 1_000) {
    throw new MailConnectorError('MAIL_QUERY_INVALID', 'The search date range cannot exceed 366 days.')
  }

  const criteria: SearchObject = {
    ...(since ? { since } : {}),
    ...(before ? { before } : {}),
    ...(input.unreadOnly ? { seen: false } : {}),
    ...(beforeUid ? { uid: `1:${beforeUid - 1}` } : {})
  }

  if (!Object.keys(criteria).length) {
    return { all: true }
  }
  return criteria
}

export function matchesSummaryFilters(summary: MailSummaryDto, input: SearchFilterCriteria): boolean {
  if (input.hasAttachment !== undefined && summary.hasAttachments !== input.hasAttachment) {
    return false
  }
  if (input.subject) {
    if (!normalizeSearchText(summary.subject).includes(normalizeSearchText(input.subject))) {
      return false
    }
  }
  if (input.from) {
    const expected = normalizeSearchText(input.from)
    const matched = summary.from.some((address) =>
      [address.name, address.address]
        .filter((value): value is string => typeof value === 'string')
        .some((value) => normalizeSearchText(value).includes(expected))
    )
    if (!matched) {
      return false
    }
  }
  return true
}

export function toAddressDtos(addresses?: MessageAddressObject[] | string): MailAddressDto[] {
  const list = typeof addresses === 'string' ? addressparser(addresses, { flatten: true }) : addresses ?? []
  return list.flatMap((entry) => {
    const address = entry.address?.trim().toLowerCase()
    if (!address) return []
    const name = entry.name ? decodeMimeText(entry.name).trim() : ''
    return [{ ...(name ? { name } : {}), address }]
  })
}

function messageAddresses(message: FetchMessageObject, field: 'from' | 'replyTo'): MailAddressDto[] {
  const envelope = toAddressDtos(message.envelope?.[field])
  if (envelope.length || !message.headers) return envelope
  const key = field === 'from' ? 'from' : 'reply-to'
  const headers = message.headers.toString('utf8').replace(/\r?\n[ \t]+/g, ' ')
  return headers.split(/\r?\n/).flatMap((line) =>
    line.slice(0, key.length + 1).toLowerCase() === key + ':' ? toAddressDtos(line.slice(key.length + 1)) : []
  )
}

export async function downloadMessageBodies(
  client: ReturnType<ImapClientFactory['create']>,
  uid: number,
  inspection: ReturnType<typeof inspectBodyStructure>
): Promise<{ text: string; html?: string; truncated: boolean }> {
  let text = ''
  let html: string | undefined
  let truncated = false

  const plainNode = inspection.textParts[0]
  if (plainNode) {
    const plainResult = await downloadTextPart(client, uid, plainNode, false)
    text = plainResult.content.replaceAll('\u0000', '').trim()
    if (plainResult.truncated || text.length > MAIL_MAX_BODY_CHARS) {
      truncated = true
      text = text.slice(0, MAIL_MAX_BODY_CHARS)
    }
  }

  const htmlNode = inspection.htmlParts[0]
  if (htmlNode) {
    const htmlResult = await downloadTextPart(client, uid, htmlNode, true)
    const sanitized = sanitizeEmailHtml(htmlResult.content, MAIL_MAX_HTML_CHARS)
    html = sanitized
    if (htmlResult.truncated || htmlResult.content.length > MAIL_MAX_HTML_CHARS) {
      truncated = true
    }
    if (!text && sanitized) {
      const converted = convert(sanitized, {
        wordwrap: false,
        selectors: [
          { selector: 'img', format: 'skip' },
          { selector: 'script', format: 'skip' },
          { selector: 'style', format: 'skip' }
        ]
      })
        .replaceAll('\u0000', '')
        .trim()
      text = converted.slice(0, MAIL_MAX_BODY_CHARS)
      if (converted.length > MAIL_MAX_BODY_CHARS) {
        truncated = true
      }
    }
  }

  return { text, ...(html !== undefined ? { html } : {}), truncated }
}

export async function readBoundedStream(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  try {
    for await (const chunk of stream as AsyncIterable<Buffer | string>) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      total += buf.length
      if (total > maxBytes) {
        stream.destroy()
        throw new MailConnectorError(
          'MAIL_ATTACHMENT_TOO_LARGE',
          `The attachment exceeds the ${maxBytes}-byte download limit.`
        )
      }
      chunks.push(buf)
    }
    return Buffer.concat(chunks)
  } finally {
    if (!stream.destroyed) {
      stream.destroy()
    }
  }
}

export function parseReferencesHeader(headers?: Buffer): string[] {
  if (!headers) {
    return []
  }
  const raw = headers.toString('utf8').replace(/\r?\n[ \t]+/g, ' ')
  const matches: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (/^references\s*:/i.test(line)) {
      const value = line.replace(/^references\s*:/i, '')
      for (const token of value.match(/<[^<>\s]+>/g) ?? []) {
        const cleaned = cleanMessageId(token)
        if (cleaned && !matches.includes(cleaned)) {
          matches.push(cleaned)
        }
      }
    }
  }
  return matches
}

export function formatFromAddress(credential: MailConnectorCredential): string | { name: string; address: string } {
  if (credential.senderName) {
    return {
      name: credential.senderName,
      address: credential.email
    }
  }
  return credential.email
}

export function imapErrorContext(credential: MailImapCredential): MailProtocolErrorContext {
  return {
    protocol: 'imap',
    host: credential.imapHost,
    port: credential.imapPort,
    security: credential.imapSecurity
  }
}

export function smtpErrorContext(credential: MailConnectorCredential): MailProtocolErrorContext {
  return {
    protocol: 'smtp',
    host: credential.smtpHost,
    port: credential.smtpPort,
    security: credential.smtpSecurity
  }
}

export function toIsoDate(value?: Date | string): string | undefined {
  if (!value) {
    return undefined
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

export function cleanMessageId(value?: string): string | undefined {
  const result = value?.trim()
  return result && result.length <= 998 ? result : undefined
}

export function normalizeSmtpAddresses(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((entry) => {
    if (typeof entry === 'string') {
      return [entry]
    }
    if (typeof entry === 'object' && entry !== null && 'address' in entry && typeof entry.address === 'string') {
      return [entry.address]
    }
    return []
  })
}

export function mapMessageSummary(
  folder: string,
  uidValidity: number,
  message: FetchMessageObject,
  encodeMessage: (input: { folder: string; uidValidity: number; uid: number }) => string,
  precomputed?: ReturnType<typeof inspectBodyStructure>
): MailSummaryDto {
  const inspection = precomputed ?? inspectBodyStructure(message.bodyStructure)
  const flags = message.flags ? [...message.flags].sort() : []
  const subject = decodeMimeText(message.envelope?.subject ?? '').trim() || '(no subject)'
  const messageId = cleanMessageId(message.envelope?.messageId)
  return {
    messageRef: encodeMessage({ folder, uidValidity, uid: message.uid }),
    ...(messageId ? { messageId } : {}),
    uid: message.uid,
    uidValidity,
    subject,
    from: messageAddresses(message, 'from'),
    to: toAddressDtos(message.envelope?.to),
    replyTo: messageAddresses(message, 'replyTo'),
    ...(toIsoDate(message.envelope?.date) ? { date: toIsoDate(message.envelope?.date) } : {}),
    ...(toIsoDate(message.internalDate) ? { receivedAt: toIsoDate(message.internalDate) } : {}),
    ...(typeof message.size === 'number' ? { size: message.size } : {}),
    flags,
    read: message.flags?.has('\\Seen') ?? false,
    starred: message.flags?.has('\\Flagged') ?? false,
    hasAttachments: inspection.regularAttachments.length > 0,
    attachmentCount: inspection.regularAttachments.length,
    attachments: inspection.attachments
  }
}

async function downloadTextPart(
  client: ReturnType<ImapClientFactory['create']>,
  uid: number,
  node: MessageStructureObject,
  isHtml: boolean
): Promise<{ content: string; truncated: boolean }> {
  const part = node.part || '1'
  const download = await client.download(uid, part, { uid: true, maxBytes: MAIL_MAX_BODY_BYTES })
  if (!download?.content) {
    return { content: '', truncated: false }
  }
  const buffer = await readStreamUpToLimit(download.content, MAIL_MAX_BODY_BYTES)
  const content = decodeBodyBytes(buffer, {
    downloadMetaCharset: download.meta?.charset,
    structureCharset: node.parameters?.charset,
    isHtml
  })
  return {
    content,
    truncated: buffer.length >= MAIL_MAX_BODY_BYTES
  }
}

async function readStreamUpToLimit(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  try {
    for await (const chunk of stream as AsyncIterable<Buffer | string>) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      if (total + buf.length > maxBytes) {
        const remaining = maxBytes - total
        if (remaining > 0) {
          chunks.push(buf.subarray(0, remaining))
        }
        stream.destroy()
        break
      }
      chunks.push(buf)
      total += buf.length
    }
    return Buffer.concat(chunks)
  } finally {
    if (!stream.destroyed) {
      stream.destroy()
    }
  }
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
}
