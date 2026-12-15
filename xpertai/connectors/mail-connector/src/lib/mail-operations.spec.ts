import { createHash } from 'node:crypto'
import type { ConnectorCredential } from '@xpert-ai/plugin-sdk'
import {
  MAIL_AUTH_METHOD_ID,
  MAIL_CONNECTOR_PROVIDER,
  MAIL_MAX_ATTACHMENT_BYTES,
  MAIL_MAX_INCREMENTAL_LIMIT
} from './constants.js'
import { MailConnectorError } from './errors.js'
import { MailConnectorStrategy } from './mail-connector.strategy.js'
import {
  createSelfSignedCertificate,
  TestImapServer,
  TestSmtpServer,
  type SelfSignedCertificate,
  type TestImapMessage
} from './real-protocol-servers.spec-helper.js'
import type {
  ConnectorOperationDescriptor,
  ConnectorOperationEffect,
  DownloadAttachmentOperationOutput,
  FetchIncrementalMessagesInput,
  FetchIncrementalMessagesResult,
  MailDetailDto,
  MailFolderDto,
  SendDeterministicEmailResult,
  SetMailFlagsOperationOutput,
  VerifyMailConnectionOutput
} from './types.js'
import type { SearchEmailsResult } from './mail-protocol.service.js'

const GB18030_BODY = Buffer.from([
  0xc4, 0xfa, 0xba, 0xc3, 0xa3, 0xac, 0xc7, 0xeb, 0xb2, 0xe9, 0xca, 0xd5, 0xbc, 0xf2, 0xc0, 0xfa, 0xa1, 0xa3
])
const GB18030_LISI_DOCX = Buffer.from([
  0xc0, 0xee, 0xcb, 0xc4, 0x5f, 0xb8, 0xb4, 0xb5, 0xa9, 0x5f, 0xbc, 0xf2, 0xc0, 0xfa, 0x2e, 0x64, 0x6f, 0x63, 0x78
])

type StoredBindingRecord = {
  id: string
  tenantId: string
  organizationId: string | null
  provider: string
  authorizationMode: 'shared' | 'personal'
  authMethodId: string
  encryptedCredential: ConnectorCredential
}

class HostGatewayError extends Error {
  constructor(
    readonly code: 'BINDING_NOT_FOUND' | 'BINDING_NOT_SHARED' | 'EFFECT_FORBIDDEN' | 'OPERATION_UNSUPPORTED',
    message: string
  ) {
    super(`[${code}] ${message}`)
    this.name = 'HostGatewayError'
  }
}

class SimulatedConnectorInvocationRuntimeService {
  private readonly bindings = new Map<string, StoredBindingRecord>()
  private readonly strategies = new Map<string, MailConnectorStrategy>()

  registerStrategy(strategy: MailConnectorStrategy): void {
    this.strategies.set(strategy.definition.provider, strategy)
  }

  registerBinding(record: StoredBindingRecord): void {
    this.bindings.set(record.id, record)
  }

  listOperations(provider: string): ConnectorOperationDescriptor[] {
    const strategy = this.strategies.get(provider)
    if (!strategy) {
      throw new HostGatewayError('BINDING_NOT_FOUND', `No strategy registered for provider '${provider}'.`)
    }
    return strategy.operations.list()
  }

  async invoke<TResult = unknown>(params: {
    scope: { tenantId: string; organizationId: string | null }
    bindingId: string
    operation: string
    input: Record<string, unknown>
    allowedEffects: ConnectorOperationEffect[]
    signal?: AbortSignal
  }): Promise<TResult> {
    const binding = this.bindings.get(params.bindingId)
    if (
      !binding ||
      binding.tenantId !== params.scope.tenantId ||
      binding.organizationId !== params.scope.organizationId
    ) {
      throw new HostGatewayError('BINDING_NOT_FOUND', `Connector binding '${params.bindingId}' not found in scope.`)
    }

    if (binding.authorizationMode !== 'shared') {
      throw new HostGatewayError(
        'BINDING_NOT_SHARED',
        `Programmatic connector invocation requires a shared binding, got '${binding.authorizationMode}'.`
      )
    }

    const strategy = this.strategies.get(binding.provider)
    if (!strategy) {
      throw new HostGatewayError('BINDING_NOT_FOUND', `No strategy registered for provider '${binding.provider}'.`)
    }

    const descriptor = strategy.operations.list().find((item) => item.name === params.operation)
    if (descriptor && !params.allowedEffects.includes(descriptor.effect)) {
      throw new HostGatewayError(
        'EFFECT_FORBIDDEN',
        `Operation '${params.operation}' requires effect '${descriptor.effect}', which is not permitted.`
      )
    }

    const resolvedCredential = strategy.resolveRuntimeCredential({
      authMethodId: binding.authMethodId,
      credential: binding.encryptedCredential
    })

    return (await strategy.operations.invoke(params.operation, params.input, {
      scope: params.scope,
      bindingId: binding.id,
      provider: binding.provider,
      authMethodId: binding.authMethodId,
      credentials: resolvedCredential as Record<string, unknown>,
      signal: params.signal
    })) as TResult
  }
}

function buildRecruitingEmailFixture(uid: number): {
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
    '<html><body><p>您好，请查收候选人简历附件。</p><img src="cid:sig-logo@company.com"/></body></html>',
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
    envelopeRaw: `("Fri, 11 Dec 2026 10:00:00 +0800" "${subjectEncoded}" (("${fromNameEncoded}" NIL "zhangsan" "candidate.cn")) (("${fromNameEncoded}" NIL "zhangsan" "candidate.cn")) (("${fromNameEncoded}" NIL "Reply" "candidate.cn")) (("HR" NIL "hr" "company.com")) NIL NIL "<root-0@company.com>" "<resume-uid-${uid}@candidate.cn>")`,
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

function buildInlineOnlyEmailFixture(uid: number): TestImapMessage {
  const sigPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const htmlBody = Buffer.from('<p>Weekly company announcement with inline signature image only.</p>', 'utf8')
  return {
    uid,
    flags: new Set<string>(['\\Seen']),
    internalDate: '11-Dec-2026 09:00:00 +0800',
    size: 512,
    envelopeRaw: `("Fri, 11 Dec 2026 09:00:00 +0800" "Company Notice" (("Notice" NIL "notice" "company.com")) (("Notice" NIL "notice" "company.com")) NIL (("HR" NIL "hr" "company.com")) NIL NIL NIL "<notice-uid-${uid}@company.com>")`,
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

describe('MailConnectorStrategy.operations programmatic invocation over real TLS IMAP/SMTP', () => {
  let tlsCert: SelfSignedCertificate
  const activeServers: Array<{ stop: () => Promise<void> }> = []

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

  async function startMailGateway(messages: TestImapMessage[]) {
    const imap = await startImap({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'vault-secret-password',
      uidValidity: 4004,
      messages
    })
    const smtp = await startSmtp({
      mode: 'tls',
      tlsCert,
      validUsername: 'hr@company.com',
      validPassword: 'vault-secret-password'
    })

    const strategy = new MailConnectorStrategy()
    const connected = await strategy.connect({
      authMethodId: MAIL_AUTH_METHOD_ID,
      state: 'connect-state-1',
      redirectUri: 'https://host.example/callback',
      values: {
        email: 'hr@company.com',
        password: 'vault-secret-password',
        senderName: 'HR Recruiting',
        imapHost: '127.0.0.1',
        imapPort: String(imap.port),
        imapSecurity: 'tls',
        smtpHost: '127.0.0.1',
        smtpPort: String(smtp.port),
        smtpSecurity: 'tls',
        allowSelfSignedCert: 'true'
      }
    })
    expect(connected.status).toBe('active')
    if (connected.status !== 'active') {
      throw new Error('Expected active connector credential')
    }

    const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
    const gateway = new SimulatedConnectorInvocationRuntimeService()
    gateway.registerStrategy(strategy)
    gateway.registerBinding({
      id: 'binding-shared-mail',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      provider: MAIL_CONNECTOR_PROVIDER,
      authorizationMode: 'shared',
      authMethodId: MAIL_AUTH_METHOD_ID,
      encryptedCredential: connected.credential
    })
    gateway.registerBinding({
      id: 'binding-personal-mail',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      provider: MAIL_CONNECTOR_PROVIDER,
      authorizationMode: 'personal',
      authMethodId: MAIL_AUTH_METHOD_ID,
      encryptedCredential: connected.credential
    })

    const fetchIncremental = (input: Omit<FetchIncrementalMessagesInput, 'credential'>) =>
      gateway.invoke<FetchIncrementalMessagesResult>({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'fetchIncrementalMessages',
        input,
        allowedEffects: ['read']
      })
    return { imap, smtp, scope, gateway, fetchIncremental }
  }

  it('drains only messages since the requested date in ascending UID pages with exact progress', async () => {
    const { imap, fetchIncremental } = await startMailGateway([
      buildInlineOnlyEmailFixture(2),
      buildRecruitingEmailFixture(5).message,
      { ...buildInlineOnlyEmailFixture(7), internalDate: '10-Dec-2026 23:59:59 +0800' },
      buildInlineOnlyEmailFixture(9),
      buildRecruitingEmailFixture(13).message,
      buildInlineOnlyEmailFixture(21)
    ])
    const since = '2026-12-11T08:00:00+08:00'
    const first = await fetchIncremental({ since, limit: 2 })
    expect(first.items.map((item) => item.uid)).toEqual([2, 5])
    expect(first.items[0].replyTo).toEqual([])
    expect(first.items[0].from).toEqual([{ name: 'Notice', address: 'notice@company.com' }])
    expect(first).toMatchObject({
      totalCandidateCount: 6,
      scannedCandidateCount: 2,
      remainingCandidateCount: 4,
      hasMore: true,
      cursor: { uidValidity: 4004, lastSeenUid: 5 }
    })
    const second = await fetchIncremental({ since, limit: 2, cursor: first.cursor })
    expect(second.items.map((item) => item.uid)).toEqual([9, 13])
    expect(second).toMatchObject({
      totalCandidateCount: 4,
      scannedCandidateCount: 3,
      remainingCandidateCount: 1,
      hasMore: true,
      cursor: { uidValidity: 4004, lastSeenUid: 13 }
    })
    const last = await fetchIncremental({ since, limit: 2, cursor: second.cursor })
    expect(last.items.map((item) => item.uid)).toEqual([21])
    expect(last).toMatchObject({
      totalCandidateCount: 1,
      scannedCandidateCount: 1,
      remainingCandidateCount: 0,
      hasMore: false,
      cursor: { uidValidity: 4004, lastSeenUid: 21 }
    })
    const empty = await fetchIncremental({ since, limit: 2, cursor: last.cursor })
    expect(empty).toMatchObject({
      items: [],
      totalCandidateCount: 0,
      scannedCandidateCount: 0,
      remainingCandidateCount: 0,
      hasMore: false,
      cursor: last.cursor
    })
    expect(imap.searchQueries).toHaveLength(4)
    for (const [index, start] of [1, 6, 14, 22].entries()) {
      expect(imap.searchQueries[index]).toContain(`UID ${start}:*`)
      expect(imap.searchQueries[index]).toMatch(/\bSINCE "?10-Dec-2026"?/i)
    }
  })

  it('stops on the last accepted attachment and leaves trailing non-matches for the next page', async () => {
    const { fetchIncremental } = await startMailGateway([
      buildInlineOnlyEmailFixture(1),
      buildRecruitingEmailFixture(3).message,
      buildInlineOnlyEmailFixture(6),
      buildRecruitingEmailFixture(7).message,
      buildInlineOnlyEmailFixture(8)
    ])
    const options = { onlyWithAttachments: true, limit: 1 }
    const first = await fetchIncremental(options)
    expect(first).toMatchObject({
      items: [{ uid: 3 }],
      totalCandidateCount: 5,
      scannedCandidateCount: 2,
      remainingCandidateCount: 3,
      hasMore: true,
      cursor: { uidValidity: 4004, lastSeenUid: 3 }
    })
    const second = await fetchIncremental({ ...options, cursor: first.cursor })
    expect(second).toMatchObject({
      items: [{ uid: 7 }],
      totalCandidateCount: 3,
      scannedCandidateCount: 2,
      remainingCandidateCount: 1,
      hasMore: true,
      cursor: { uidValidity: 4004, lastSeenUid: 7 }
    })
    const last = await fetchIncremental({ ...options, cursor: second.cursor })
    expect(last).toMatchObject({
      items: [],
      totalCandidateCount: 1,
      scannedCandidateCount: 1,
      remainingCandidateCount: 0,
      hasMore: false,
      cursor: { uidValidity: 4004, lastSeenUid: 8 }
    })
  })

  it('continues beyond the maximum page size with a date-only since and rejects invalid dates', async () => {
    const limit = MAIL_MAX_INCREMENTAL_LIMIT
    const messages = Array.from({ length: limit + 1 }, (_, index) => buildInlineOnlyEmailFixture(index + 1))
    const { fetchIncremental } = await startMailGateway(messages)
    for (const since of ['not-a-date', '2026-02-30', '']) {
      await expect(fetchIncremental({ since })).rejects.toMatchObject({ code: 'MAIL_QUERY_INVALID' })
    }
    const since = '2026-12-11'
    const first = await fetchIncremental({ since, limit })
    expect(first).toMatchObject({
      totalCandidateCount: limit + 1,
      scannedCandidateCount: limit,
      remainingCandidateCount: 1,
      hasMore: true,
      cursor: { lastSeenUid: limit }
    })
    const last = await fetchIncremental({ since, limit, cursor: first.cursor })
    expect(last.hasMore).toBe(false)
    expect([...first.items, ...last.items].map(({ uid }) => uid)).toEqual(messages.map(({ uid }) => uid))
  })

  it('executes all canonical operations end-to-end through the simulated host gateway with strict effect, binding, validation, and abort guards', async () => {
    const inlineNotice = buildInlineOnlyEmailFixture(1)
    const { message: resumeMessage, pdfBytes, docxBytes, zipBytes } = buildRecruitingEmailFixture(2)
    const { imap, smtp, scope, gateway, fetchIncremental } = await startMailGateway([inlineNotice, resumeMessage])
    const descriptors = gateway.listOperations(MAIL_CONNECTOR_PROVIDER)
    expect(descriptors).toHaveLength(9)
    expect(descriptors.filter((item) => item.effect === 'read')).toHaveLength(7)
    expect(descriptors.filter((item) => item.effect === 'write')).toHaveLength(1)
    expect(descriptors.filter((item) => item.effect === 'external_send')).toHaveLength(1)
    expect(descriptors.map((item) => ({ name: item.name, effect: item.effect }))).toEqual([
      { name: 'verifyConnection', effect: 'read' },
      { name: 'listFolders', effect: 'read' },
      { name: 'searchEmails', effect: 'read' },
      { name: 'getEmail', effect: 'read' },
      { name: 'getMessage', effect: 'read' },
      { name: 'fetchIncrementalMessages', effect: 'read' },
      { name: 'downloadAttachment', effect: 'read' },
      { name: 'setFlags', effect: 'write' },
      { name: 'sendEmail', effect: 'external_send' }
    ])

    const verified = await gateway.invoke<VerifyMailConnectionOutput>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'verifyConnection',
      input: {
        timeouts: {
          connectionTimeoutMs: 5_000,
          greetingTimeoutMs: 5_000,
          socketTimeoutMs: 10_000
        }
      },
      allowedEffects: ['read']
    })
    expect(verified).toEqual({
      ok: true,
      email: 'hr@company.com',
      imapHost: '127.0.0.1',
      imapPort: imap.port,
      smtpHost: '127.0.0.1',
      smtpPort: smtp.port
    })
    expect(JSON.stringify(verified)).not.toContain('vault-secret-password')

    const folders = await gateway.invoke<{ items: MailFolderDto[]; truncated: boolean }>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'listFolders',
      input: { limit: 20 },
      allowedEffects: ['read']
    })
    expect(folders.truncated).toBe(false)
    expect(folders.items.find((folder) => folder.role === 'inbox')?.messageCount).toBe(2)

    const incremental = await fetchIncremental({ folder: 'INBOX', onlyWithAttachments: true })
    expect(incremental.uidValidity).toBe(4004)
    expect(incremental.uidValidityReset).toBe(false)
    expect(incremental.hasMore).toBe(false)
    expect(incremental.cursor).toEqual({ uidValidity: 4004, lastSeenUid: 2 })
    expect(incremental.items).toHaveLength(1)
    expect(incremental.items[0].uid).toBe(2)
    expect(incremental.items[0].from).toEqual([{ name: '张三', address: 'zhangsan@candidate.cn' }])
    expect(incremental.items[0].replyTo).toEqual([{ name: '张三', address: 'reply@candidate.cn' }])
    expect(incremental.items[0].subject).toBe('应聘后端工程师-张三')
    expect(incremental.items[0].attachments.filter((item) => !item.isInline).map((item) => item.filename)).toEqual([
      '张三_上海交大_简历.pdf',
      '李四_复旦_简历.docx',
      '王五_作品集_2026.zip'
    ])

    const searched = await gateway.invoke<SearchEmailsResult>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'searchEmails',
      input: { folder: 'INBOX', hasAttachment: true, unreadOnly: true },
      allowedEffects: ['read']
    })
    expect(searched.items).toHaveLength(1)
    expect(searched.items[0].messageRef).toBe(incremental.items[0].messageRef)
    expect(searched.items[0].replyTo).toEqual(incremental.items[0].replyTo)
    expect(searched.items[0].attachments).toEqual(incremental.items[0].attachments)
    const searchedRegularAttachments = searched.items[0].attachments.filter((item) => !item.isInline)
    expect(searchedRegularAttachments).toHaveLength(3)
    expect(searchedRegularAttachments).toEqual([
      expect.objectContaining({
        attachmentId: '2',
        filename: '张三_上海交大_简历.pdf',
        mimeType: 'application/pdf',
        sizeBytes: expect.any(Number),
        isInline: false
      }),
      expect.objectContaining({
        attachmentId: '3',
        filename: '李四_复旦_简历.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: expect.any(Number),
        isInline: false
      }),
      expect.objectContaining({
        attachmentId: '4',
        filename: '王五_作品集_2026.zip',
        mimeType: 'application/zip',
        sizeBytes: expect.any(Number),
        isInline: false
      })
    ])

    const detail = await gateway.invoke<MailDetailDto>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'getEmail',
      input: { messageRef: incremental.items[0].messageRef },
      allowedEffects: ['read']
    })
    expect(detail.text).toBe('您好，请查收简历。')
    expect(detail.replyTo).toEqual(incremental.items[0].replyTo)
    expect(detail.attachments).toHaveLength(4)

    const messageRef = incremental.items[0].messageRef
    const expectedDownloads = [
      { attachmentId: '2', filename: '张三_上海交大_简历.pdf', bytes: pdfBytes },
      { attachmentId: '3', filename: '李四_复旦_简历.docx', bytes: docxBytes },
      { attachmentId: '4', filename: '王五_作品集_2026.zip', bytes: zipBytes }
    ]

    for (const expected of expectedDownloads) {
      const downloaded = await gateway.invoke<DownloadAttachmentOperationOutput>({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'downloadAttachment',
        input: {
          messageRef,
          attachmentId: expected.attachmentId,
          encoding: 'base64'
        },
        allowedEffects: ['read']
      })

      expect(downloaded.buffer).toBeUndefined()
      expect(downloaded.filename).toBe(expected.filename)
      expect(downloaded.isInline).toBe(false)
      expect(downloaded.sizeBytes).toBe(expected.bytes.length)
      const decoded = Buffer.from(downloaded.contentBase64, 'base64')
      expect(decoded.equals(expected.bytes)).toBe(true)
      expect(downloaded.sha256).toBe(createHash('sha256').update(expected.bytes).digest('hex'))
    }

    const downloadedWithBuffer = await gateway.invoke<DownloadAttachmentOperationOutput>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'downloadAttachment',
      input: {
        folder: 'INBOX',
        uidValidity: 4004,
        uid: 2,
        attachmentId: '2'
      },
      allowedEffects: ['read']
    })
    expect(Buffer.isBuffer(downloadedWithBuffer.buffer)).toBe(true)
    expect(downloadedWithBuffer.buffer?.equals(pdfBytes)).toBe(true)
    expect(Buffer.from(downloadedWithBuffer.contentBase64, 'base64').equals(pdfBytes)).toBe(true)

    const updatedFlags = await gateway.invoke<SetMailFlagsOperationOutput>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'setFlags',
      input: { messageRef, read: true },
      allowedEffects: ['read', 'write']
    })
    expect(updatedFlags).toEqual({
      messageRef,
      status: 'updated',
      read: true
    })
    expect(imap.messages.get(2)?.flags.has('\\Seen')).toBe(true)

    const offerAttachmentBytes = Buffer.from('Interview Schedule: Tuesday 10:00 AM', 'utf8')
    const sent = await gateway.invoke<SendDeterministicEmailResult>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'sendEmail',
      input: {
        to: ['zhangsan@candidate.cn'],
        cc: ['hiring-manager@company.com'],
        replyTo: 'recruiting@company.com',
        subject: '面试邀请通知-后端工程师',
        html: '<p>张三您好，欢迎参加面试。</p>',
        inReplyTo: '<resume-uid-2@candidate.cn>',
        references: ['<thread-root@company.com>', '<resume-uid-2@candidate.cn>'],
        attachments: [
          {
            filename: 'interview-schedule.txt',
            contentBase64: offerAttachmentBytes.toString('base64'),
            contentType: 'text/plain'
          },
          {
            filename: 'guide.bin',
            content: Uint8Array.from([0xde, 0xad, 0xbe, 0xef]),
            contentType: 'application/octet-stream'
          }
        ]
      },
      allowedEffects: ['read', 'write', 'external_send']
    })
    expect(sent.accepted).toEqual(['zhangsan@candidate.cn', 'hiring-manager@company.com'])
    expect(sent.rejected).toEqual([])
    expect(sent.response).toContain('250')
    expect(sent.messageId).toMatch(/^<.+@company\.com>$/)
    expect(smtp.receivedMessages).toHaveLength(1)
    expect(smtp.receivedMessages[0].rawData).toContain('Content-Type: text/html')
    expect(smtp.receivedMessages[0].rawData).toContain('interview-schedule.txt')
    expect(smtp.receivedMessages[0].rawData).toContain('guide.bin')
    expect(JSON.stringify(sent)).not.toContain('vault-secret-password')

    const sentSingleRecipient = await gateway.invoke<SendDeterministicEmailResult>({
      scope,
      bindingId: 'binding-shared-mail',
      operation: 'sendEmail',
      input: {
        to: 'Candidate@Example.com',
        cc: 'lead@company.com',
        bcc: 'audit@company.com',
        subject: 'Offer Confirmation',
        text: 'Welcome aboard!'
      },
      allowedEffects: ['external_send']
    })
    expect(sentSingleRecipient.accepted).toEqual(['candidate@example.com', 'lead@company.com', 'audit@company.com'])
    expect(sentSingleRecipient.rejected).toEqual([])
    expect(sentSingleRecipient.response).toContain('250')
    expect(smtp.receivedMessages).toHaveLength(2)
    expect(smtp.receivedMessages[1].rcptTo).toEqual([
      '<candidate@example.com>',
      '<lead@company.com>',
      '<audit@company.com>'
    ])

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'sendEmail',
        input: {
          to: ['zhangsan@candidate.cn'],
          subject: 'Blocked Send',
          text: 'Should be blocked'
        },
        allowedEffects: ['read']
      })
    ).rejects.toMatchObject({ code: 'EFFECT_FORBIDDEN' })
    expect(smtp.receivedMessages).toHaveLength(2)

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'setFlags',
        input: { messageRef, starred: true },
        allowedEffects: ['read']
      })
    ).rejects.toMatchObject({ code: 'EFFECT_FORBIDDEN' })

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-personal-mail',
        operation: 'verifyConnection',
        input: {},
        allowedEffects: ['read']
      })
    ).rejects.toMatchObject({ code: 'BINDING_NOT_SHARED' })

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'deleteMailbox',
        input: {},
        allowedEffects: ['read', 'write', 'external_send']
      })
    ).rejects.toMatchObject({
      name: 'MailConnectorError',
      code: 'MAIL_QUERY_INVALID',
      message: expect.stringContaining("Unsupported mail connector operation 'deleteMailbox'.")
    })

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'sendEmail',
        input: {
          to: ['not-an-email'],
          subject: 'Invalid Recipient',
          text: 'Hello'
        },
        allowedEffects: ['external_send']
      })
    ).rejects.toThrow(MailConnectorError)

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'sendEmail',
        input: {
          to: 'not-an-email',
          subject: 'Invalid Single Recipient',
          text: 'Hello'
        },
        allowedEffects: ['external_send']
      })
    ).rejects.toMatchObject({ code: 'MAIL_QUERY_INVALID' })

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'sendEmail',
        input: {
          to: ['zhangsan@candidate.cn'],
          subject: 'Invalid Base64',
          text: 'Hello',
          attachments: [{ filename: 'bad.txt', contentBase64: '!!!invalid-base64!!!' }]
        },
        allowedEffects: ['external_send']
      })
    ).rejects.toMatchObject({ code: 'MAIL_QUERY_INVALID' })

    const halfLimitPlusOne = Math.floor(MAIL_MAX_ATTACHMENT_BYTES / 2) + 1
    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'sendEmail',
        input: {
          to: ['zhangsan@candidate.cn'],
          subject: 'Oversized Total Attachments',
          text: 'Hello',
          attachments: [
            { filename: 'part1.bin', content: Buffer.alloc(halfLimitPlusOne, 1) },
            { filename: 'part2.bin', content: Buffer.alloc(halfLimitPlusOne, 2) }
          ]
        },
        allowedEffects: ['external_send']
      })
    ).rejects.toMatchObject({ code: 'MAIL_ATTACHMENT_TOO_LARGE' })

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'setFlags',
        input: { messageRef },
        allowedEffects: ['write']
      })
    ).rejects.toMatchObject({ code: 'MAIL_QUERY_INVALID' })

    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'downloadAttachment',
        input: { messageRef, folder: 'INBOX', uid: 2, attachmentId: '2' },
        allowedEffects: ['read']
      })
    ).rejects.toMatchObject({ code: 'MAIL_QUERY_INVALID' })

    const abortController = new AbortController()
    abortController.abort(new Error('caller cancelled'))
    const commandsBeforeAbort = imap.commands.length
    await expect(
      gateway.invoke({
        scope,
        bindingId: 'binding-shared-mail',
        operation: 'listFolders',
        input: {},
        allowedEffects: ['read'],
        signal: abortController.signal
      })
    ).rejects.toMatchObject({
      code: 'MAIL_CONNECTION_FAILED',
      message: expect.stringContaining('caller cancelled')
    })
    expect(imap.commands.length).toBe(commandsBeforeAbort)
  })
})
