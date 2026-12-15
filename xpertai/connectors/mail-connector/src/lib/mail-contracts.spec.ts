import { Readable } from 'node:stream'
import type { FetchMessageObject, ImapFlow } from 'imapflow'
import { MAIL_MAX_DOWNLOAD_BYTES, MAIL_MAX_SEARCH_MATCHES } from './constants.js'
import { normalizeMailSettings, parseImapCredential, parseMailConnectorCredential } from './credential.js'
import { normalizeMailProtocolError, normalizeMailSendError } from './errors.js'
import { MailConnectorStrategy } from './mail-connector.strategy.js'
import { createMailOperationProvider } from './mail-operations.js'
import {
  mapMessageSummary,
  matchesIncrementalSince,
  parseIncrementalSince,
  readBoundedStream,
  toAddressDtos
} from './mail-protocol-helpers.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { mailAccountFingerprint, MailReferenceService } from './mail-reference.service.js'
import { base64WireLimit, inspectBodyStructure, sanitizeFilename } from './mime-utils.js'

const credential = parseMailConnectorCredential({
  email: 'HR@example.test',
  password: ' private ',
  imapHost: ' IMAP.Example.Test ',
  smtpHost: ' SMTP.Example.Test '
})
const settings = normalizeMailSettings(credential)
const form = {
  email: ' HR@example.test ',
  username: ' hr@example.test ',
  imapHost: ' IMAP.example.test ',
  imapPort: ' 993 ',
  smtpHost: ' SMTP.example.test ',
  smtpPort: '465',
  imapSecurity: ' SSL ',
  smtpSecurity: ' TLS ',
  allowSelfSignedCert: ' false '
}
const context = {
  provider: 'mail',
  scope: { tenantId: 'local', organizationId: null },
  authMethodId: 'imap_smtp',
  bindingId: 'mail',
  credentials: { ...credential, smtpHost: '', smtpPort: 'bad', smtpSecurity: 'bad' }
}

describe('Mail Connector read and delivery contracts', () => {
  it.each([false, true])('continues past a full search window with one match or none (newest matches: %s)', async (matchNewest) => {
    const candidates = Array.from({ length: MAIL_MAX_SEARCH_MATCHES + 2 }, (_, index) => (index + 1) * 2)
    const newest = candidates.at(-1)
    const scanned: number[] = []
    const client = {
      connect: jest.fn(),
      close: jest.fn(),
      mailbox: { uidValidity: 42 },
      getMailboxLock: async () => ({ release: jest.fn() }),
      search: jest.fn().mockResolvedValue(candidates),
      async *fetch(uids: number[]) {
        for (const uid of uids) {
          scanned.push(uid)
          if (uid === 6) continue // Expunged between SEARCH and FETCH.
          const matches = uid <= 4 || (matchNewest && uid === newest)
          yield { uid, envelope: { subject: matches ? 'Wanted' : 'Other' } }
        }
      }
    }
    const service = new MailProtocolService({ create: () => client as unknown as ImapFlow })
    const search = (cursor?: string) => service.searchEmails(credential, { subject: 'Wanted', limit: 1, cursor })
    const first = await search()
    expect(first.items.map((item) => item.uid)).toEqual(matchNewest ? [newest] : [])
    expect(scanned).toHaveLength(MAIL_MAX_SEARCH_MATCHES)
    expect(first.hasMore).toBe(true)
    const references = new MailReferenceService()
    expect(references.decodeCursor(first.nextCursor!, credential).beforeUid).toBe(6)

    const second = await search(first.nextCursor)
    expect(client.search).toHaveBeenLastCalledWith({ uid: '1:5' }, { uid: true })
    expect(second.items.map((item) => item.uid)).toEqual([4])
    expect(second.hasMore).toBe(true)
    expect(references.decodeCursor(second.nextCursor!, credential).beforeUid).toBe(4)
    const last = await search(second.nextCursor)
    expect(last.items.map((item) => item.uid)).toEqual([2])
    expect(last.hasMore).toBe(false)
    expect(last.nextCursor).toBeUndefined()
  })

  it('separates folded Base64 from decoded bytes and enforces the stream boundary across chunks', async () => {
    const decoded = 19 * 1024 * 1024
    const wire = 27_262_978
    const result = inspectBodyStructure({ type: 'application/pdf', disposition: 'attachment', encoding: 'BASE64', size: wire })
    expect(result.attachments[0]).toMatchObject({
      sizeBytes: decoded, estimatedDecodedSizeBytes: decoded, encodedSizeBytes: wire, transferEncoding: 'base64'
    })
    expect(wire).toBeGreaterThan(MAIL_MAX_DOWNLOAD_BYTES)
    expect(wire).toBeLessThan(base64WireLimit(MAIL_MAX_DOWNLOAD_BYTES))
    expect(MAIL_MAX_DOWNLOAD_BYTES).toBe(25 * 1024 * 1024)
    await expect(readBoundedStream(Readable.from(['123', '45']), 5)).resolves.toEqual(Buffer.from('12345'))
    const overflow = Readable.from(['123', '45', '6'])
    await expect(readBoundedStream(overflow, 5)).rejects.toMatchObject({ code: 'MAIL_ATTACHMENT_TOO_LARGE' })
    expect(overflow.destroyed).toBe(true)
  })

  it.each(['.pdf', '.docx', '.zip', '.PDF'])('keeps %s intact through RFC 2231 and UTF-16 boundaries', (suffix) => {
    const file = '简历' + 'x'.repeat(177 - suffix.length) + '😀' + suffix
    expect(file.length).toBe(181)
    const [part] = inspectBodyStructure({
      type: 'application/octet-stream', disposition: 'attachment',
      dispositionParameters: { 'filename*': "UTF-8''" + encodeURIComponent(file) }
    }).attachments
    expect(part.originalFilename).toBe(file)
    expect(part.filename).toBe(file.slice(0, 179 - suffix.length) + suffix)
    expect(sanitizeFilename('简'.repeat(220) + suffix)).toBe('简'.repeat(180 - suffix.length) + suffix)
  })

  it('filters with inclusive internal timestamps, falls back to Date and excludes undated exact matches', () => {
    const { searchDate, timestamp } = parseIncrementalSince('2026-12-07T20:00:00+08:00')
    expect(searchDate?.toISOString().slice(0, 10)).toBe('2026-12-06')
    const matches = (internalDate?: string, date?: Date) =>
      matchesIncrementalSince({ internalDate, envelope: { date } } as FetchMessageObject, timestamp)
    expect(matches('2026-12-07T11:59:59.999Z', new Date(timestamp + 1))).toBe(false)
    expect(matches('2026-12-07T12:00:00Z', new Date(timestamp - 1))).toBe(true)
    expect(matches('invalid', new Date(timestamp))).toBe(true)
    expect(matches(undefined, new Date(timestamp - 1))).toBe(false)
    expect(matches()).toBe(false)
    expect(matchesIncrementalSince({} as FetchMessageObject, parseIncrementalSince('2026-12-07').timestamp)).toBe(true)
  })

  it('validates only IMAP settings before reads while verify and send retain SMTP validation', async () => {
    const listFolders = jest.fn().mockResolvedValue({ items: [], truncated: false })
    const provider = createMailOperationProvider({ listFolders } as unknown as MailProtocolService)
    await provider.invoke('listFolders', {}, context)
    expect(listFolders).toHaveBeenCalledWith(parseImapCredential(credential), { limit: 100 })
    expect(listFolders.mock.calls[0][0]).not.toHaveProperty('smtpHost')
    for (const operation of ['verifyConnection', 'sendEmail']) {
      await expect(provider.invoke(operation, {}, context)).rejects.toMatchObject({ code: 'MAIL_CREDENTIAL_INVALID' })
    }
    const tls = normalizeMailProtocolError({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, {
      protocol: 'imap', host: credential.imapHost, port: 993, security: 'tls'
    })
    listFolders.mockRejectedValueOnce(tls)
    await expect(provider.invoke('listFolders', {}, context)).rejects.toMatchObject({ code: 'MAIL_TLS_CERTIFICATE_ERROR' })
  })

  it('normalizes equivalent forms and binds blank password reuse to the supplied previous settings', async () => {
    const verifyCredential = jest.fn().mockResolvedValue(undefined)
    const strategy = new MailConnectorStrategy({ verifyCredential } as unknown as MailProtocolService)
    const input = { authMethodId: 'imap_smtp', state: 'local', redirectUri: '', values: form }
    const previous = { data: credential }
    expect(normalizeMailSettings(form)).toEqual(settings)
    expect(settings).not.toHaveProperty('password')
    for (const password of [undefined, '', '  ']) {
      await strategy.connect({ ...input, values: { ...form, password } }, previous)
      expect(verifyCredential).toHaveBeenLastCalledWith(credential)
    }
    await expect(strategy.connect(input)).rejects.toMatchObject({ code: 'MAIL_CREDENTIAL_INVALID' })
    for (const change of [
      { smtpHost: 'other.test' }, { imapPort: '143' }, { username: 'other' },
      { allowSelfSignedCert: true }, { smtpSecurity: 'none' }, { extra: true }
    ]) {
      await expect(strategy.connect({ ...input, values: { ...form, ...change } }, previous))
        .rejects.toMatchObject({ code: 'MAIL_CREDENTIAL_INVALID' })
    }
    expect(verifyCredential).toHaveBeenCalledTimes(3)
  })

  it('binds message references and cursors to the account, folder, generation and UID without passwords', () => {
    const references = new MailReferenceService()
    const locator = { folder: '招聘'.repeat(256), uidValidity: 1001, uid: 11 }
    const messageRef = references.encodeMessage(locator, credential)
    const cursor = references.encodeCursor({ folder: 'INBOX', uidValidity: 1001, beforeUid: 11 }, credential)
    const raw = Buffer.from(messageRef, 'base64url').toString()
    expect(raw).not.toMatch(/private|example\.test/)
    const rotated = { ...credential, password: 'changed', imapHost: ' IMAP.example.test ' }
    expect(mailAccountFingerprint(rotated)).toBe(mailAccountFingerprint(credential))
    expect(references.decodeMessage(messageRef, rotated)).toMatchObject(locator)
    expect(references.decodeCursor(cursor, rotated).beforeUid).toBe(11)
    for (const change of [{ username: 'other' }, { imapHost: 'other' }, { imapPort: 999 }, { email: 'new@example.test' }]) {
      const other = { ...credential, ...change }
      expect(() => references.decodeMessage(messageRef, other)).toThrow(/MAIL_REFERENCE_STALE/)
      expect(() => references.decodeCursor(cursor, other)).toThrow(/MAIL_REFERENCE_STALE/)
    }
    for (const change of [{ v: 1 }, { uid: 12 }, { uidValidity: 1002 }, { folder: 'Other' }]) {
      const modified = Buffer.from(JSON.stringify({ ...JSON.parse(raw), ...change })).toString('base64url')
      expect(() => references.decodeMessage(modified, credential)).toThrow(/MAIL_REFERENCE_STALE/)
    }
    expect(() => references.decodeMessage('invalid-value', credential)).toThrow(/MAIL_REFERENCE_INVALID/)
  })

  it('parses Chinese display names, folded Reply-To headers and address groups without splitting quoted commas', () => {
    const word = '=?UTF-8?B?' + Buffer.from('张三').toString('base64') + '?='
    expect(toAddressDtos('"张三, 研发" <zhang@example.test>')).toEqual([{ name: '张三, 研发', address: 'zhang@example.test' }])
    const message = { uid: 11, headers: Buffer.from(
      'From: ' + word + ' <Zhang@example.test>\r\nReply-To: 团队: HR <hr@example.test>,\r\n 王五 <wang@example.test>;\r\n'
    ) } as FetchMessageObject
    const summary = mapMessageSummary('INBOX', 1, message, () => 'ref')
    expect(summary.from).toEqual([{ name: '张三', address: 'zhang@example.test' }])
    expect(summary.replyTo).toEqual([{ name: 'HR', address: 'hr@example.test' }, { name: '王五', address: 'wang@example.test' }])
  })

  it.each([
    [{ command: 'RCPT TO', code: 'EENVELOPE', responseCode: 550 }, 'MAIL_RECIPIENT_REJECTED'],
    [{ command: 'DATA', code: 'EMESSAGE', responseCode: 554 }, 'MAIL_SEND_REJECTED'],
    [{ command: 'AUTH', code: 'EAUTH', responseCode: 535 }, 'MAIL_AUTH_FAILED'],
    [{ command: 'CONN', code: 'ETIMEDOUT' }, 'MAIL_CONNECTION_TIMEOUT'],
    [{ code: 'EUNEXPECTED' }, 'MAIL_CONNECTION_FAILED']
  ] as const)('removes raw SMTP details for %j', (details, expected) => {
    const serverReply = 'smtp.internal.test:24659 user@example.test private'
    const error = normalizeMailSendError(Object.assign(new Error(serverReply), details, { response: serverReply }), {
      protocol: 'smtp', host: 'smtp.internal.test', port: 24659, security: 'tls'
    })
    expect(error.code).toBe(expected)
    expect(error.message).not.toMatch(/internal|24659|example|private/)
    expect(error.cause).toBeUndefined()
  })
})
