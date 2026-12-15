import { createHash } from 'node:crypto'
import {
  ConnectorRuntimeCapability,
  WorkspaceFilesRuntimeCapability,
  type IAgentMiddlewareContext,
  type WorkspaceFilesApi
} from '@xpert-ai/plugin-sdk'
import { MailConfirmationStore } from './confirmation-store.js'
import { MAIL_AUTH_METHOD_ID } from './constants.js'
import { parseMailConnectorCredential } from './credential.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { MailRuntimeMiddleware } from './mail-runtime.middleware.js'
import { createMailTools } from './mail-tools.js'
import {
  createSelfSignedCertificate,
  TestImapServer,
  TestSmtpServer,
  type SelfSignedCertificate,
  type TestImapMessage
} from './real-protocol-servers.spec-helper.js'
import type { MailConnectorCredential } from './types.js'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: object) => target,
  ConnectorRuntimeCapability: { id: 'platform.connector' },
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' }
}))
jest.mock('@langchain/core/tools', () => ({
  tool: (handler: (input: unknown) => Promise<unknown>, config: { name: string }) => ({
    ...config,
    invoke: handler
  })
}))

type InvokableTool = {
  name: string
  invoke: (input: unknown) => Promise<unknown>
}

const GB18030_BODY = Buffer.from([
  0xc4, 0xfa, 0xba, 0xc3, 0xa3, 0xac, 0xc7, 0xeb, 0xb2, 0xe9, 0xca, 0xd5, 0xbc, 0xf2, 0xc0, 0xfa, 0xa1, 0xa3
])
const GB18030_LISI_DOCX = Buffer.from([
  0xc0, 0xee, 0xcb, 0xc4, 0x5f, 0xb8, 0xb4, 0xb5, 0xa9, 0x5f, 0xbc, 0xf2, 0xc0, 0xfa, 0x2e, 0x64, 0x6f, 0x63, 0x78
])

function buildComplexRecruitingMessage(uid: number): {
  message: TestImapMessage
  pdfBytes: Buffer
  docxBytes: Buffer
  zipBytes: Buffer
} {
  const pdfBytes = Buffer.from('%PDF-1.7\nZhangSan SJTU Resume Content\n%%EOF', 'utf8')
  const docxBytes = Buffer.from('PK\x03\x04LiSi Fudan Resume Binary Payload', 'utf8')
  const zipBytes = Buffer.from('PK\x03\x04WangWu Portfolio 2026 Archive', 'utf8')
  const sigPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])

  const utf8PdfName = `=?UTF-8?B?${Buffer.from('张三_上海交大_简历.pdf', 'utf8').toString('base64')}?=`
  const gbDocxName = `=?GB18030?B?${GB18030_LISI_DOCX.toString('base64')}?=`
  const zipEncoded = encodeURIComponent('王五_作品集_2026.zip')
  const zipPart0 = `UTF-8''${zipEncoded.slice(0, 18)}`
  const zipPart1 = zipEncoded.slice(18)

  const htmlBody = Buffer.from(
    '<html><body><script>alert("xss")</script><p>您好，请查收候选人简历。</p><img src="cid:sig-logo@company.com"/></body></html>',
    'utf8'
  )

  const bodyStructureRaw = [
    '(',
    '(',
    '(',
    `("TEXT" "PLAIN" ("CHARSET" "GB18030") NIL NIL "BASE64" ${GB18030_BODY.toString('base64').length} 1 NIL NIL NIL NIL)`,
    `("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "BASE64" ${htmlBody.toString('base64').length} 1 NIL NIL NIL NIL)`,
    '"ALTERNATIVE" ("BOUNDARY" "alt-1") NIL NIL NIL)',
    `("IMAGE" "PNG" ("NAME" "signature_logo.png") "<sig-logo@company.com>" NIL "BASE64" ${sigPngBytes.toString('base64').length} NIL ("INLINE" ("FILENAME" "signature_logo.png")) NIL NIL)`,
    '"RELATED" ("BOUNDARY" "rel-1") NIL NIL NIL)',
    `("APPLICATION" "PDF" ("NAME" "${utf8PdfName}") NIL NIL "BASE64" ${pdfBytes.toString('base64').length} NIL ("ATTACHMENT" ("FILENAME" "${utf8PdfName}")) NIL NIL)`,
    `("APPLICATION" "VND.OPENXMLFORMATS-OFFICEDOCUMENT.WORDPROCESSINGML.DOCUMENT" ("NAME" "${gbDocxName}") NIL NIL "BASE64" ${docxBytes.toString('base64').length} NIL ("ATTACHMENT" ("FILENAME" "${gbDocxName}")) NIL NIL)`,
    `("APPLICATION" "ZIP" NIL NIL NIL "BASE64" ${zipBytes.toString('base64').length} NIL ("ATTACHMENT" ("FILENAME*0*" "${zipPart0}" "FILENAME*1*" "${zipPart1}")) NIL NIL)`,
    '"MIXED" ("BOUNDARY" "mix-1") NIL NIL NIL)'
  ].join('')

  const subjectEncoded = `=?UTF-8?B?${Buffer.from('应聘后端工程师-张三', 'utf8').toString('base64')}?=`
  const fromNameEncoded = `=?UTF-8?B?${Buffer.from('张三', 'utf8').toString('base64')}?=`

  const message: TestImapMessage = {
    uid,
    flags: new Set<string>(),
    internalDate: '11-Dec-2026 10:00:00 +0800',
    size: 4096,
    envelopeRaw: `("Fri, 11 Dec 2026 10:00:00 +0800" "${subjectEncoded}" (("${fromNameEncoded}" NIL "zhangsan" "candidate.cn")) (("${fromNameEncoded}" NIL "zhangsan" "candidate.cn")) (("${fromNameEncoded}" NIL "zhangsan" "candidate.cn")) (("HR" NIL "hr" "company.com")) NIL NIL "<root-0@company.com>" "<resume-uid-${uid}@candidate.cn>")`,
    bodyStructureRaw,
    headerFieldsRaw: `Message-ID: <resume-uid-${uid}@candidate.cn>\r\nIn-Reply-To: <root-0@company.com>\r\nReferences: <thread-root@company.com> <root-0@company.com>\r\n\r\n`,
    parts: {
      '1.1.1': {
        mimeHeaders: 'Content-Type: text/plain; charset="gb18030"\r\nContent-Transfer-Encoding: base64\r\n\r\n',
        bodyBytes: Buffer.from(GB18030_BODY.toString('base64'), 'ascii')
      },
      '1.1.2': {
        mimeHeaders: 'Content-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n',
        bodyBytes: Buffer.from(htmlBody.toString('base64'), 'ascii')
      },
      '1.2': {
        mimeHeaders:
          'Content-Type: image/png; name="signature_logo.png"\r\nContent-ID: <sig-logo@company.com>\r\nContent-Disposition: inline; filename="signature_logo.png"\r\nContent-Transfer-Encoding: base64\r\n\r\n',
        bodyBytes: Buffer.from(sigPngBytes.toString('base64'), 'ascii')
      },
      '2': {
        mimeHeaders: `Content-Type: application/pdf; name="${utf8PdfName}"\r\nContent-Disposition: attachment; filename="${utf8PdfName}"\r\nContent-Transfer-Encoding: base64\r\n\r\n`,
        bodyBytes: Buffer.from(pdfBytes.toString('base64'), 'ascii')
      },
      '3': {
        mimeHeaders: `Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document; name="${gbDocxName}"\r\nContent-Disposition: attachment; filename="${gbDocxName}"\r\nContent-Transfer-Encoding: base64\r\n\r\n`,
        bodyBytes: Buffer.from(docxBytes.toString('base64'), 'ascii')
      },
      '4': {
        mimeHeaders: `Content-Type: application/zip\r\nContent-Disposition: attachment; filename*0*=${zipPart0}; filename*1*=${zipPart1}\r\nContent-Transfer-Encoding: base64\r\n\r\n`,
        bodyBytes: Buffer.from(zipBytes.toString('base64'), 'ascii')
      }
    }
  }

  return { message, pdfBytes, docxBytes, zipBytes }
}

function buildInlineOnlyMessage(uid: number, subject = 'Notice Without Resume'): TestImapMessage {
  const sigPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const htmlBody = Buffer.from('<p>Just a company notice with signature logo.</p>', 'utf8')
  return {
    uid,
    flags: new Set<string>(['\\Seen']),
    internalDate: '11-Dec-2026 09:00:00 +0800',
    size: 512,
    envelopeRaw: `("Fri, 11 Dec 2026 09:00:00 +0800" "${subject}" (("Notice" NIL "notice" "company.com")) (("Notice" NIL "notice" "company.com")) NIL (("HR" NIL "hr" "company.com")) NIL NIL NIL "<notice-uid-${uid}@company.com>")`,
    bodyStructureRaw: `(("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "BASE64" ${htmlBody.toString('base64').length} 1 NIL NIL NIL NIL)("IMAGE" "PNG" ("NAME" "logo.png") "<logo@company.com>" NIL "BASE64" ${sigPngBytes.toString('base64').length} NIL ("INLINE" ("FILENAME" "logo.png")) NIL NIL) "RELATED" ("BOUNDARY" "rel-notice") NIL NIL NIL)`,
    headerFieldsRaw: `Message-ID: <notice-uid-${uid}@company.com>\r\n\r\n`,
    parts: {
      '1': {
        mimeHeaders: 'Content-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n',
        bodyBytes: Buffer.from(htmlBody.toString('base64'), 'ascii')
      },
      '2': {
        mimeHeaders:
          'Content-Type: image/png; name="logo.png"\r\nContent-ID: <logo@company.com>\r\nContent-Disposition: inline; filename="logo.png"\r\nContent-Transfer-Encoding: base64\r\n\r\n',
        bodyBytes: Buffer.from(sigPngBytes.toString('base64'), 'ascii')
      }
    }
  }
}

describe('Real-socket IMAP4rev1 and ESMTP protocol integration', () => {
  let tlsCert: SelfSignedCertificate
  const activeServers: Array<{ stop: () => Promise<void> }> = []
  const service = new MailProtocolService()

  beforeAll(() => {
    tlsCert = createSelfSignedCertificate()
  })

  afterEach(async () => {
    while (activeServers.length) {
      const server = activeServers.pop()
      await server?.stop()
    }
  })

  async function startImap(options: ConstructorParameters<typeof TestImapServer>[0]): Promise<TestImapServer> {
    const server = new TestImapServer(options)
    await server.start()
    activeServers.push(server)
    return server
  }

  async function startSmtp(options: ConstructorParameters<typeof TestSmtpServer>[0]): Promise<TestSmtpServer> {
    const server = new TestSmtpServer(options)
    await server.start()
    activeServers.push(server)
    return server
  }

  it('verifies IMAP+SMTP over implicit TLS, enforces self-signed cert policy, diagnoses 535 auth failure and greeting timeout', async () => {
    const imap = await startImap({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'correct-password'
    })
    const smtp = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'correct-password'
    })

    const baseCredential: MailConnectorCredential = parseMailConnectorCredential({
      email: 'hr@company.com',
      password: 'correct-password',
      senderName: 'HR Recruiting',
      imapHost: '127.0.0.1',
      imapPort: imap.port,
      imapSecurity: 'tls',
      smtpHost: '127.0.0.1',
      smtpPort: smtp.port,
      smtpSecurity: 'tls',
      allowSelfSignedCert: true
    })

    await expect(service.verifyCredential(baseCredential)).resolves.toBeUndefined()
    expect(imap.commands).toContain('NOOP')
    expect(imap.commands).toContain('LOGOUT')

    await expect(
      service.verifyCredential({ ...baseCredential, allowSelfSignedCert: false })
    ).rejects.toMatchObject({
      code: 'MAIL_TLS_CERTIFICATE_ERROR',
      message: expect.stringContaining('IMAP 收件服务')
    })

    await expect(
      service.verifyCredential({ ...baseCredential, password: 'wrong-password' })
    ).rejects.toMatchObject({
      code: 'MAIL_AUTH_FAILED',
      message: expect.stringContaining('IMAP 收件服务')
    })

    const smtpDifferentPass = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'different-smtp-password'
    })
    await expect(
      service.verifyCredential({ ...baseCredential, smtpPort: smtpDifferentPass.port })
    ).rejects.toMatchObject({
      code: 'MAIL_AUTH_FAILED',
      message: expect.stringMatching(/SMTP 发件服务.*535/)
    })

    const silentTlsSmtp = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'correct-password',
      silentTlsPort: true
    })
    await expect(
      service.verifyCredential(
        {
          ...baseCredential,
          smtpPort: silentTlsSmtp.port,
          smtpSecurity: 'none'
        },
        { connectionTimeoutMs: 600, greetingTimeoutMs: 600, socketTimeoutMs: 1_000 }
      )
    ).rejects.toMatchObject({
      code: 'MAIL_CONNECTION_TIMEOUT',
      message: expect.stringContaining('超时')
    })

    const starttlsImap = await startImap({
      mode: 'starttls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'correct-password'
    })
    const starttlsSmtp = await startSmtp({
      mode: 'starttls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'correct-password'
    })
    await expect(
      service.verifyCredential({
        ...baseCredential,
        imapPort: starttlsImap.port,
        imapSecurity: 'starttls',
        smtpPort: starttlsSmtp.port,
        smtpSecurity: 'starttls'
      })
    ).resolves.toBeUndefined()
  })

  it('handles nested MIME, GB18030 body, UTF-8/GB18030/RFC2231 Chinese attachments, inline image separation, WorkspaceFiles download, and flags', async () => {
    const noticeMsg = buildInlineOnlyMessage(1)
    const { message: resumeMsg, pdfBytes, docxBytes, zipBytes } = buildComplexRecruitingMessage(2)

    const imap = await startImap({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'secret',
      uidValidity: 1001,
      messages: [noticeMsg, resumeMsg]
    })
    const smtp = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'secret'
    })

    const credential = parseMailConnectorCredential({
      email: 'hr@company.com',
      password: 'secret',
      imapHost: '127.0.0.1',
      imapPort: imap.port,
      imapSecurity: 'tls',
      smtpHost: '127.0.0.1',
      smtpPort: smtp.port,
      smtpSecurity: 'tls',
      allowSelfSignedCert: true
    })

    const folders = await service.listFolders(credential)
    expect(folders.items).toContainEqual(expect.objectContaining({ path: 'Outgoing', role: 'sent', specialUse: '\\Sent' }))
    const archive = folders.items.find((item) => item.path === 'Archive')
    expect(archive).toBeDefined()
    expect(archive).not.toHaveProperty('role')
    expect(archive).not.toHaveProperty('specialUse')
    expect(folders.items.map((item) => item.role).filter(Boolean).sort()).toEqual(['drafts', 'inbox', 'junk', 'sent', 'trash'])
    expect(folders.items.find((item) => item.role === 'inbox')?.messageCount).toBe(2)

    const withAttachmentsOnly = await service.searchEmails(credential, { hasAttachment: true })
    expect(withAttachmentsOnly.items).toHaveLength(1)
    expect(withAttachmentsOnly.items[0].uid).toBe(2)
    expect(withAttachmentsOnly.items[0].subject).toBe('应聘后端工程师-张三')
    expect(withAttachmentsOnly.items[0].hasAttachments).toBe(true)
    expect(withAttachmentsOnly.items[0].attachmentCount).toBe(3)
    expect(withAttachmentsOnly.items[0].messageId).toBe('<resume-uid-2@candidate.cn>')

    const detail = await service.getEmail(credential, withAttachmentsOnly.items[0].messageRef)
    expect(detail.text).toBe('您好，请查收简历。')
    expect(detail.html).toContain('您好，请查收候选人简历。')
    expect(detail.html).not.toMatch(/<script/i)
    expect(detail.references).toEqual(['<thread-root@company.com>', '<root-0@company.com>'])
    expect(detail.attachments).toHaveLength(4)

    const inlineLogo = detail.attachments.find((item) => item.attachmentId === '1.2')
    expect(inlineLogo).toMatchObject({
      filename: 'signature_logo.png',
      mimeType: 'image/png',
      isInline: true,
      contentId: 'sig-logo@company.com'
    })

    const regularFilenames = detail.attachments.filter((item) => !item.isInline).map((item) => item.filename)
    expect(regularFilenames).toEqual(['张三_上海交大_简历.pdf', '李四_复旦_简历.docx', '王五_作品集_2026.zip'])

    const writtenFiles = new Map<string, Buffer>()
    const workspaceFiles: Pick<WorkspaceFilesApi, 'writeRuntimeBuffer'> = {
      writeRuntimeBuffer: jest.fn(async (input) => {
        const filePath = input.path || `mail-attachments/${input.originalName}`
        writtenFiles.set(filePath, input.buffer)
        return {
          name: input.originalName || 'attachment',
          filePath,
          workspacePath: `/workspace/${filePath}`,
          mimeType: input.mimeType || 'application/octet-stream',
          size: input.buffer.length,
          catalog: 'projects' as const,
          reference: {
            source: 'platform.workspace.files' as const,
            filePath,
            workspacePath: `/workspace/${filePath}`,
            originalName: input.originalName || 'attachment',
            mimeType: input.mimeType || 'application/octet-stream',
            size: input.buffer.length
          }
        }
      })
    }

    const pdfDownloaded = await service.downloadEmailAttachment(
      credential,
      detail.messageRef,
      '2',
      workspaceFiles
    )
    expect(pdfDownloaded.filename).toBe('张三_上海交大_简历.pdf')
    expect(pdfDownloaded.sha256).toBe(createHash('sha256').update(pdfBytes).digest('hex'))
    expect(writtenFiles.get(pdfDownloaded.filePath)?.equals(pdfBytes)).toBe(true)

    const docxDownloaded = await service.downloadAttachmentBuffer({
      credential,
      folder: 'INBOX',
      uidValidity: 1001,
      uid: 2,
      attachmentId: '3'
    })
    expect(docxDownloaded.filename).toBe('李四_复旦_简历.docx')
    expect(docxDownloaded.buffer.equals(docxBytes)).toBe(true)
    expect(docxDownloaded.sha256).toBe(createHash('sha256').update(docxBytes).digest('hex'))

    const zipDownloaded = await service.downloadAttachmentBuffer({
      credential,
      folder: 'INBOX',
      uidValidity: 1001,
      uid: 2,
      attachmentId: '4'
    })
    expect(zipDownloaded.filename).toBe('王五_作品集_2026.zip')
    expect(zipDownloaded.buffer.equals(zipBytes)).toBe(true)

    await expect(
      service.downloadAttachmentBuffer({
        credential,
        folder: 'INBOX',
        uidValidity: 1001,
        uid: 2,
        attachmentId: '2',
        maxBytes: 10
      })
    ).rejects.toMatchObject({ code: 'MAIL_ATTACHMENT_TOO_LARGE' })

    const updatedFlags = await service.setFlags(credential, detail.messageRef, { read: true, starred: true })
    expect(updatedFlags).toEqual({ messageRef: detail.messageRef, status: 'updated', read: true, starred: true })
    expect(imap.messages.get(2)?.flags.has('\\Seen')).toBe(true)
    expect(imap.messages.get(2)?.flags.has('\\Flagged')).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(imap.openSockets.size).toBe(0)
    expect(smtp.openSockets.size).toBe(0)
  })

  it('tracks incremental UIDVALIDITY/UID watermarks across new arrivals, empty polls, and UIDVALIDITY resets', async () => {
    const msg1 = buildInlineOnlyMessage(1, 'Initial Notice')
    const msg2 = buildComplexRecruitingMessage(2).message

    const imap = await startImap({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'secret',
      uidValidity: 1001,
      messages: [msg1, msg2]
    })

    const credential = parseMailConnectorCredential({
      email: 'hr@company.com',
      password: 'secret',
      imapHost: '127.0.0.1',
      imapPort: imap.port,
      imapSecurity: 'tls',
      smtpHost: '127.0.0.1',
      smtpPort: 465,
      smtpSecurity: 'tls',
      allowSelfSignedCert: true
    })

    const first = await service.fetchIncrementalMessages({ credential, folder: 'INBOX' })
    expect(first.uidValidity).toBe(1001)
    expect(first.uidValidityReset).toBe(false)
    expect(first.items.map((item) => item.uid)).toEqual([1, 2])
    expect(first.cursor).toEqual({ uidValidity: 1001, lastSeenUid: 2 })

    const emptyPoll = await service.fetchIncrementalMessages({
      credential,
      folder: 'INBOX',
      cursor: first.cursor
    })
    expect(emptyPoll.items).toEqual([])
    expect(emptyPoll.uidValidityReset).toBe(false)
    expect(emptyPoll.cursor).toEqual({ uidValidity: 1001, lastSeenUid: 2 })

    imap.addMessage(buildComplexRecruitingMessage(3).message)
    const second = await service.fetchIncrementalMessages({
      credential,
      folder: 'INBOX',
      cursor: first.cursor
    })
    expect(second.items.map((item) => item.uid)).toEqual([3])
    expect(second.cursor).toEqual({ uidValidity: 1001, lastSeenUid: 3 })

    imap.addMessage(buildInlineOnlyMessage(4, 'Inline Only Newsletter'))
    const attachmentFiltered = await service.fetchIncrementalMessages({
      credential,
      folder: 'INBOX',
      cursor: second.cursor,
      onlyWithAttachments: true
    })
    expect(attachmentFiltered.items).toEqual([])
    expect(attachmentFiltered.cursor).toEqual({ uidValidity: 1001, lastSeenUid: 4 })

    imap.uidValidity = 2002
    imap.messages.clear()
    imap.addMessage(buildComplexRecruitingMessage(10).message)
    const resetPoll = await service.fetchIncrementalMessages({
      credential,
      folder: 'INBOX',
      cursor: attachmentFiltered.cursor
    })
    expect(resetPoll.uidValidity).toBe(2002)
    expect(resetPoll.uidValidityReset).toBe(true)
    expect(resetPoll.items.map((item) => item.uid)).toEqual([10])
    expect(resetPoll.cursor).toEqual({ uidValidity: 2002, lastSeenUid: 10 })
  })

  it('does not resend after the SMTP server received DATA but disconnected before its acknowledgement', async () => {
    const smtp = await startSmtp({
      mode: 'tls', tlsCert, validUsername: 'hr@example.test', validPassword: 'fixture', disconnectAfterData: true
    })
    const credentials = {
      email: 'hr@example.test', password: 'fixture', imapHost: '127.0.0.1',
      smtpHost: '127.0.0.1', smtpPort: smtp.port, allowSelfSignedCert: true
    }
    const tools = createMailTools({
      mailService: service,
      confirmationStore: new MailConfirmationStore(),
      getConnection: async () => ({ connectorId: 'conn', credentials }),
      getWorkspaceFiles: () => {
        throw new Error('No attachments expected')
      }
    }) as unknown as InvokableTool[]
    const send = tools.find((item) => item.name === 'send_email')!
    const args = {
      operationId: '44444444-4444-4444-8444-444444444444',
      to: ['alice@example.test'], subject: 'Lost acknowledgement', text: 'Hello'
    }
    const preview = (await send.invoke(args)) as { confirmationHandle: string }
    const confirmed = { ...args, confirmation_handle: preview.confirmationHandle, confirmed: true }
    const receipt = await send.invoke(confirmed)
    expect(receipt).toMatchObject({ deliveryState: 'unknown', operationId: args.operationId })
    await expect(send.invoke(confirmed)).resolves.toEqual(receipt)
    await expect(send.invoke(args)).resolves.toEqual(receipt)
    expect(smtp.receivedMessages).toHaveLength(1)
  })

  it('delivers confirmed send_email tool calls and deterministic HTML emails over real SMTP TLS sockets', async () => {
    const imap = await startImap({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'secret'
    })
    const smtp = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'secret'
    })

    const rawCredential = {
      email: 'hr@company.com',
      username: 'hr@company.com',
      password: 'secret',
      senderName: '华域招聘组',
      imapHost: '127.0.0.1',
      imapPort: imap.port,
      imapSecurity: 'tls',
      smtpHost: '127.0.0.1',
      smtpPort: smtp.port,
      smtpSecurity: 'tls',
      allowSelfSignedCert: true
    }
    const credential = parseMailConnectorCredential(rawCredential)

    const confirmationStore = new MailConfirmationStore()
    const middleware = new MailRuntimeMiddleware(service, confirmationStore).createMiddleware(
      {},
      {
        workspaceId: 'ws-real',
        runtime: {
          capabilities: {
            get: (cap: { id: string }) => {
              if (cap.id === ConnectorRuntimeCapability.id) {
                return {
                  getConnectorCredential: async () => ({
                    connectorId: 'conn-real',
                    authMethodId: MAIL_AUTH_METHOD_ID,
                    credentials: rawCredential
                  })
                }
              }
              if (cap.id === WorkspaceFilesRuntimeCapability.id) {
                return {
                  readRuntimeBuffer: async () => ({
                    name: 'offer.txt',
                    filePath: 'offer.txt',
                    workspacePath: '/workspace/offer.txt',
                    mimeType: 'text/plain',
                    size: 13,
                    catalog: 'projects' as const,
                    buffer: Buffer.from('Offer details', 'utf8'),
                    reference: {
                      source: 'platform.workspace.files' as const,
                      filePath: 'offer.txt',
                      workspacePath: '/workspace/offer.txt'
                    }
                  }),
                  writeRuntimeBuffer: jest.fn()
                }
              }
              return undefined
            }
          }
        }
      } as unknown as IAgentMiddlewareContext
    )

    const tools = (middleware.tools ?? []) as unknown as InvokableTool[]
    const sendTool = tools.find((item) => item.name === 'send_email')!
    const sendArgs = {
      operationId: '33333333-3333-4333-8333-333333333333',
      to: ['candidate@example.com'],
      subject: '面试邀请通知',
      html: '<p>您好，诚邀您参加下周二面试。</p>',
      attachments: [{ path: '/workspace/offer.txt', name: 'offer.txt' }]
    }

    const preview = (await sendTool.invoke(sendArgs)) as { status: string; confirmationHandle: string }
    expect(preview.status).toBe('confirmation_required')
    expect(smtp.receivedMessages).toHaveLength(0)

    const receipt = await sendTool.invoke({
      ...sendArgs,
      confirmation_handle: preview.confirmationHandle,
      confirmed: true
    })
    expect(receipt).toMatchObject({
      operationId: sendArgs.operationId,
      deliveryState: 'accepted',
      accepted: ['candidate@example.com'],
      rejected: []
    })
    expect(smtp.receivedMessages).toHaveLength(1)
    expect(smtp.receivedMessages[0].rcptTo).toEqual(['<candidate@example.com>'])
    expect(smtp.receivedMessages[0].rawData).toContain('33333333-3333-4333-8333-333333333333.xpert@company.com')
    expect(smtp.receivedMessages[0].rawData).toContain('offer.txt')

    const deterministic = await service.sendDeterministicEmail({
      credential,
      to: ['applicant@example.com'],
      subject: '应聘结果通知',
      html: '<p>感谢您投递简历，经综合评估暂不匹配当前岗位。</p>',
      text: '感谢您投递简历，经综合评估暂不匹配当前岗位。'
    })
    expect(deterministic.accepted).toEqual(['applicant@example.com'])
    expect(deterministic.rejected).toEqual([])
    expect(deterministic.response).toContain('250')
    expect(smtp.receivedMessages).toHaveLength(2)
    expect(smtp.receivedMessages[1].rawData).toContain('Content-Type: text/html')
    expect(smtp.receivedMessages[1].rawData).toContain('hr@company.com')

    const rejectingSmtp = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'secret',
      rejectAllRecipients: true
    })
    await expect(
      service.sendDeterministicEmail({
        credential: { ...credential, smtpPort: rejectingSmtp.port },
        to: ['unknown@example.com'],
        subject: 'Will Reject',
        text: 'Hello'
      })
    ).rejects.toMatchObject({ code: 'MAIL_RECIPIENT_REJECTED' })
  })
})
