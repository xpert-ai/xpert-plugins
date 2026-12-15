import { createHash } from 'node:crypto'
import { MAIL_MAX_DOWNLOAD_BYTES } from './constants.js'
import { parseMailConnectorCredential } from './credential.js'
import { MailConnectorStrategy } from './mail-connector.strategy.js'
import { MailProtocolService } from './mail-protocol.service.js'
import {
  createSelfSignedCertificate,
  TestImapServer,
  TestSmtpServer,
  type SelfSignedCertificate,
  type TestImapMessage
} from './real-protocol-servers.spec-helper.js'
import type {
  DownloadAttachmentOperationOutput,
  FetchIncrementalMessagesResult,
  MailConnectorCredential,
  MailDetailDto
} from './types.js'

const login = { validUsername: 'hr@example.test', validPassword: 'fixture-password' }
const address = '127.0.0.1'
const nameWord = '=?UTF-8?B?' + Buffer.from('张三').toString('base64') + '?='
const from = '(("' + nameWord + '" NIL "zhang" "example.test"))'
const replyTo = '(("HR" NIL "hr" "example.test")("王五" NIL "wang" "example.test"))'

function sample(uid: number, file = 'resume.pdf', bytes = Buffer.from('%PDF-1.7\nA\n%%EOF')): TestImapMessage {
  const wire = Buffer.from(bytes.toString('base64').replace(/.{76}/g, '$&\r\n'), 'ascii')
  const filename = "UTF-8''" + encodeURIComponent(file)
  return {
    uid,
    flags: new Set(),
    internalDate: '07-Dec-2026 13:00:00 +0000',
    size: wire.length,
    envelopeRaw: '("Mon, 07 Dec 2026 01:00:00 +0000" "CV" ' + from + ' ' + from + ' ' + replyTo +
      ' (("HR" NIL "hr" "example.test")) NIL NIL NIL "<' + uid + '@example.test>")',
    bodyStructureRaw: '(("TEXT" "PLAIN" NIL NIL NIL "7BIT" 2 1 NIL NIL NIL NIL)' +
      '("APPLICATION" "PDF" NIL NIL NIL "BASE64" ' + wire.length +
      ' NIL ("ATTACHMENT" ("FILENAME*" "' + filename + '")) NIL NIL)"MIXED" NIL NIL NIL)',
    headerFieldsRaw: 'From: ' + nameWord + ' <zhang@example.test>\r\n' +
      'Reply-To: HR <hr@example.test>,\r\n 王五 <wang@example.test>\r\n\r\n',
    parts: {
      '1': { mimeHeaders: 'Content-Type: text/plain\r\n\r\n', bodyBytes: Buffer.from('CV') },
      '2': {
        mimeHeaders: 'Content-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\n' +
          'Content-Disposition: attachment; filename*=' + filename + '\r\n\r\n',
        bodyBytes: wire
      }
    }
  }
}

describe('Mail contracts through loopback TLS', () => {
  const strategy = new MailConnectorStrategy()
  const servers: Array<TestImapServer | TestSmtpServer> = []
  let tlsCert: SelfSignedCertificate
  let imap: TestImapServer
  let smtp: TestSmtpServer
  let credential: MailConnectorCredential

  async function start<T extends TestImapServer | TestSmtpServer>(server: T): Promise<T> {
    servers.push(server)
    await server.start()
    return server
  }

  beforeAll(() => {
    tlsCert = createSelfSignedCertificate()
  })

  beforeEach(async () => {
    imap = await start(new TestImapServer({ ...login, mode: 'tls', tlsCert }))
    smtp = await start(new TestSmtpServer({ ...login, mode: 'tls', tlsCert }))
    credential = parseMailConnectorCredential({
      email: login.validUsername, password: login.validPassword,
      imapHost: address, imapPort: imap.port, smtpHost: address, smtpPort: smtp.port, allowSelfSignedCert: true
    })
  })

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.stop()))
  })

  function invoke<T = unknown>(operation: string, input: Record<string, unknown> = {}, data: Record<string, unknown> = credential) {
    const authMethodId = 'imap_smtp'
    return strategy.operations.invoke(operation, input, {
      scope: { tenantId: 'local', organizationId: null }, provider: 'mail', bindingId: 'test', authMethodId,
      credentials: strategy.resolveRuntimeCredential({ authMethodId, credential: { data } })
    }) as Promise<T>
  }

  it.each([19 * 1024 * 1024, MAIL_MAX_DOWNLOAD_BYTES, MAIL_MAX_DOWNLOAD_BYTES + 1])(
    'CE9-05 checks %i decoded bytes, even if the caller requests more than 25 MiB', async (size) => {
      const bytes = Buffer.alloc(size, 32)
      bytes.write('%PDF-1.7\n')
      bytes.write('\n%%EOF', size - 6)
      const message = sample(11, 'resume.pdf', bytes)
      imap.addMessage(message)
      const page = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages', { onlyWithAttachments: true })
      const [item] = page.items
      expect(item.attachments[0].encodedSizeBytes).toBe(message.parts['2'].bodyBytes.length)
      expect(item.attachments[0].encodedSizeBytes).toBeGreaterThan(MAIL_MAX_DOWNLOAD_BYTES)
      expect(item.attachments[0].sizeBytes).toBeLessThanOrEqual(MAIL_MAX_DOWNLOAD_BYTES)
      const pending = invoke<DownloadAttachmentOperationOutput>('downloadAttachment', {
        messageRef: item.messageRef, attachmentId: '2', encoding: 'base64', maxBytes: size
      })
      if (size > MAIL_MAX_DOWNLOAD_BYTES) {
        await expect(pending).rejects.toMatchObject({ code: 'MAIL_ATTACHMENT_TOO_LARGE' })
      } else {
        expect(item.attachments[0].sizeBytes).toBe(size)
        const downloaded = await pending
        expect(downloaded.sizeBytes).toBe(size)
        expect(downloaded.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
        expect(Buffer.from(downloaded.contentBase64, 'base64').equals(bytes)).toBe(true)
      }
    }, 120_000
  )

  it('CE9-05 rejects an excessive wire size without fetching the body', async () => {
    const message = sample(11)
    message.bodyStructureRaw = message.bodyStructureRaw.replace(/"BASE64" \d+/, '"BASE64" 41943040')
    imap.addMessage(message)
    const page = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages')
    await expect(invoke('downloadAttachment', { messageRef: page.items[0].messageRef, attachmentId: '2' }))
      .rejects.toMatchObject({ code: 'MAIL_ATTACHMENT_TOO_LARGE' })
  })

  it('CE9-16 keeps the exact extension in both the summary and download of long RFC 2231 names', async () => {
    const names = ['简历' + 'x'.repeat(175) + '.pdf', '中'.repeat(220) + '.docx', '😀'.repeat(130) + '.zip']
    names.forEach((name, index) => imap.addMessage(sample(index + 1, name)))
    const page = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages')
    expect(page.items).toHaveLength(3)
    for (const [index, item] of page.items.entries()) {
      const original = names[index]
      const [part] = item.attachments
      expect(part.originalFilename).toBe(original)
      expect(part.filename.endsWith(original.slice(original.lastIndexOf('.')))).toBe(true)
      expect(part.filename.length).toBeLessThanOrEqual(180)
      const download = await invoke<DownloadAttachmentOperationOutput>('downloadAttachment', {
        messageRef: item.messageRef, attachmentId: '2'
      })
      expect(download.filename).toBe(part.filename)
    }
  })

  it('CE9-17 applies inclusive timestamps after SINCE, counts filtered UIDs and handles a date-line crossing', async () => {
    const dates = [
      '07-Dec-2026 01:00:00 +0000', '07-Dec-2026 12:00:00 +0000', '07-Dec-2026 13:00:00 +0000',
      '07-Dec-2026 11:59:59 +0000'
    ]
    dates.forEach((internalDate, i) => imap.addMessage({ ...sample(i + 1), internalDate }))
    const since = '2026-12-07T12:00:00.000Z'
    const page = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages', { since })
    expect(imap.searchQueries[0]).toMatch(/SINCE "?06-Dec-2026/)
    expect(page.items.map((item) => item.uid)).toEqual([2, 3])
    expect(page).toMatchObject({ scannedCandidateCount: 4, remainingCandidateCount: 0, cursor: { lastSeenUid: 4 } })
    imap.addMessage({ ...sample(5), internalDate: '06-Dec-2026 23:30:00 -0200' })
    const cross = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages', {
      since: '2026-12-07T01:00:00Z', cursor: page.cursor
    })
    expect(cross.items.map((item) => item.uid)).toEqual([5])
  })

  it('CE9-06/13 and CE3-07 read without SMTP, retain all addresses and surface IMAP authentication and TLS errors', async () => {
    imap.addMessage(sample(11))
    const bad = { ...credential, smtpHost: '', smtpPort: 'broken', smtpSecurity: 'bad' }
    await expect(invoke('listFolders', {}, bad)).resolves.toHaveProperty('items')
    const page = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages', {}, bad)
    expect(page.email).toBe(login.validUsername)
    expect(page.accountFingerprint).toMatch(/^[a-f0-9]{64}$/)
    const [message] = page.items
    expect(message.from).toEqual([{ name: '张三', address: 'zhang@example.test' }])
    expect(message.replyTo).toEqual([{ name: 'HR', address: 'hr@example.test' }, { name: '王五', address: 'wang@example.test' }])
    const ref = { messageRef: message.messageRef }
    for (const operation of ['getMessage', 'getEmail']) {
      const detail = await invoke<MailDetailDto>(operation, ref, bad)
      expect(detail.from).toEqual(message.from)
      expect(detail.replyTo).toEqual(message.replyTo)
    }
    await expect(invoke('searchEmails', { from: '张三' }, bad)).resolves.toMatchObject({ items: [ref] })
    await expect(invoke('downloadAttachment', { ...ref, attachmentId: '2' }, bad)).resolves.toMatchObject({ filename: 'resume.pdf' })
    expect(smtp.authAttempts).toBe(0)
    const broken = await start(new TestSmtpServer({ ...login, validPassword: 'different', tlsCert, mode: 'tls' }))
    const badAuth = { ...credential, smtpPort: broken.port }
    await expect(invoke('fetchIncrementalMessages', {}, badAuth)).resolves.toHaveProperty('email')
    expect(broken.authAttempts).toBe(0)
    await expect(invoke('verifyConnection', {}, badAuth)).rejects.toMatchObject({ code: 'MAIL_AUTH_FAILED' })
    expect(broken.authAttempts).toBeGreaterThan(0)
    await expect(invoke('listFolders', {}, { ...bad, allowSelfSignedCert: false }))
      .rejects.toMatchObject({ code: 'MAIL_TLS_CERTIFICATE_ERROR' })
    await expect(invoke('listFolders', {}, { ...bad, password: 'wrong' })).rejects.toMatchObject({ code: 'MAIL_AUTH_FAILED' })
  })

  it('CE9-07 verifies a blank-password resubmission against both TLS servers and stops changed targets', async () => {
    const input = { authMethodId: 'imap_smtp', state: 'test', redirectUri: '' }
    const connected = await strategy.connect({ ...input, values: credential })
    if (connected.status !== 'active') throw new Error('Expected an active connection')
    const values = {
      email: login.validUsername, password: ' ', username: ' ' + login.validUsername + ' ',
      imapHost: ' ' + address, smtpHost: address + ' ', imapSecurity: ' SSL ', smtpSecurity: ' TLS ',
      imapPort: ' ' + imap.port + ' ', smtpPort: String(smtp.port), allowSelfSignedCert: ' true '
    }
    const reconnect = await strategy.connect({ ...input, values }, connected.credential)
    expect(reconnect.status).toBe('active')
    expect(smtp.authAttempts).toBe(2)
    expect(imap.commands.filter((name) => name === 'NOOP')).toHaveLength(2)
    await expect(strategy.connect({ ...input, values: { ...values, smtpPort: imap.port } }, connected.credential))
      .rejects.toMatchObject({ code: 'MAIL_CREDENTIAL_INVALID' })
    expect(smtp.authAttempts).toBe(2)
  })

  it('CE9-01 rejects the old reference before accessing another mailbox with the same folder, generation, UID and part', async () => {
    imap.addMessage(sample(11, 'A.pdf'))
    const other = await start(new TestImapServer({ ...login, mode: 'tls', tlsCert, messages: [sample(11, 'B.pdf')] }))
    const b = { ...credential, imapPort: other.port }
    const page = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages')
    const ref = { messageRef: page.items[0].messageRef }
    const request = { ...ref, attachmentId: '2' }
    await expect(invoke('downloadAttachment', request)).resolves.toMatchObject({ filename: 'A.pdf' })
    await expect(invoke('downloadAttachment', request, b)).rejects.toMatchObject({ code: 'MAIL_REFERENCE_STALE' })
    await expect(invoke('getEmail', ref, b)).rejects.toMatchObject({ code: 'MAIL_REFERENCE_STALE' })
    await expect(invoke('setFlags', { ...ref, read: true }, b)).rejects.toMatchObject({ code: 'MAIL_REFERENCE_STALE' })
    await expect(invoke('downloadAttachment', {
      folder: page.folder, uidValidity: page.uidValidity, uid: 11, attachmentId: '2', accountFingerprint: page.accountFingerprint
    }, b)).rejects.toMatchObject({ code: 'MAIL_REFERENCE_STALE' })
    expect(other.commands).toHaveLength(0)
    const fresh = await invoke<FetchIncrementalMessagesResult>('fetchIncrementalMessages', {}, b)
    expect(fresh.items[0].attachments[0].filename).toBe('B.pdf')
    expect(fresh.accountFingerprint).not.toBe(page.accountFingerprint)
    imap.uidValidity += 1
    await expect(invoke('downloadAttachment', request)).rejects.toMatchObject({ code: 'MAIL_REFERENCE_STALE' })
  })

  it.each([
    [{ rejectAllRecipients: true }, 'MAIL_RECIPIENT_REJECTED'],
    [{ stallGreeting: true }, 'MAIL_CONNECTION_TIMEOUT'],
    [{ stallRecipients: true }, 'MAIL_CONNECTION_TIMEOUT'],
    [{ validPassword: 'rejected' }, 'MAIL_AUTH_FAILED']
  ] as const)('CE9-15 classifies and sanitizes real SMTP failures %j', async (options, code) => {
    const server = await start(new TestSmtpServer({ ...login, mode: 'tls', tlsCert, ...options }))
    const pending = new MailProtocolService().sendDeterministicEmail({
      credential: { ...credential, smtpPort: server.port },
      to: ['applicant@example.test'], subject: 'Test', text: 'Test'
    }, { greetingTimeoutMs: 500, socketTimeoutMs: 1000 })
    await expect(pending).rejects.toMatchObject({ code, message: expect.not.stringMatching(/127\.0\.0\.1|example\.test|User unknown/) })
    expect(server.receivedMessages).toHaveLength(0)
  })
})
