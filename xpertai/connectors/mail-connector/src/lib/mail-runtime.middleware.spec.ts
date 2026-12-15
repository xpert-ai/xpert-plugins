import {
  ConnectorRuntimeCapability,
  WorkspaceFilesRuntimeCapability,
  type IAgentMiddlewareContext,
  type WorkspaceFilesApi
} from '@xpert-ai/plugin-sdk'
import { MailConfirmationStore } from './confirmation-store.js'
import { MAIL_AUTH_METHOD_ID, MAIL_RUNTIME_MIDDLEWARE_NAME } from './constants.js'
import type { MailProtocolService } from './mail-protocol.service.js'
import { MailRuntimeMiddleware } from './mail-runtime.middleware.js'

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

type MockTool = {
  name: string
  invoke: (input: unknown) => Promise<unknown>
}

describe('MailRuntimeMiddleware', () => {
  const credentialData = {
    email: 'hr@company.com',
    username: 'hr@company.com',
    password: 'secret',
    senderName: 'HR Team',
    imapHost: 'imap.company.com',
    imapPort: 993,
    imapSecurity: 'tls',
    smtpHost: 'smtp.company.com',
    smtpPort: 465,
    smtpSecurity: 'tls',
    allowSelfSignedCert: false
  }

  it('registers all 7 standard mail tools and resolves WorkspaceFilesApi freshly on every call', async () => {
    const mailService = {
      listFolders: jest.fn().mockResolvedValue({ items: [], truncated: false }),
      searchEmails: jest.fn().mockResolvedValue({ folder: 'INBOX', uidValidity: 1, items: [], hasMore: false }),
      getEmail: jest.fn().mockResolvedValue({
        messageRef: 'ref-1',
        messageId: '<msg-2@candidate.com>',
        inReplyTo: '<msg-1@company.com>',
        references: ['<msg-0@company.com>', '<msg-1@company.com>'],
        uid: 2,
        uidValidity: 1,
        subject: 'Frontend Engineer Application',
        from: [{ name: 'Alice', address: 'alice@candidate.com' }],
        to: [{ address: 'hr@company.com' }],
        cc: [],
        replyTo: [],
        flags: [],
        read: false,
        starred: false,
        hasAttachments: true,
        attachmentCount: 1,
        text: 'Please see attached resume.',
        truncated: false,
        attachments: []
      }),
      downloadEmailAttachment: jest.fn().mockResolvedValue({
        name: 'resume.pdf',
        filename: 'resume.pdf',
        filePath: 'mail-attachments/2-2-resume.pdf',
        workspacePath: '/workspace/mail-attachments/2-2-resume.pdf',
        fileRef: {
          source: 'platform.workspace.files',
          filePath: 'mail-attachments/2-2-resume.pdf',
          workspacePath: '/workspace/mail-attachments/2-2-resume.pdf'
        },
        mimeType: 'application/pdf',
        sizeBytes: 100,
        sha256: 'abc',
        isInline: false
      }),
      sendEmailFromWorkspace: jest.fn().mockResolvedValue({
        operationId: '11111111-1111-4111-8111-111111111111',
        messageId: '<11111111-1111-4111-8111-111111111111.xpert@company.com>',
        deliveryState: 'accepted',
        accepted: ['alice@candidate.com'],
        rejected: []
      }),
      setFlags: jest.fn().mockResolvedValue({ messageRef: 'ref-1', status: 'updated', read: true })
    } as unknown as MailProtocolService

    const filesScopeA = {
      readRuntimeBuffer: jest.fn(),
      writeRuntimeBuffer: jest.fn()
    } as unknown as WorkspaceFilesApi
    const filesScopeB = {
      readRuntimeBuffer: jest.fn(),
      writeRuntimeBuffer: jest.fn()
    } as unknown as WorkspaceFilesApi

    let activeFiles = filesScopeA
    const capabilitiesGet = jest.fn((cap: { id: string }) => {
      if (cap.id === ConnectorRuntimeCapability.id) {
        return {
          getConnectorCredential: jest.fn().mockResolvedValue({
            connectorId: 'conn-1',
            authMethodId: MAIL_AUTH_METHOD_ID,
            credentials: credentialData
          })
        }
      }
      if (cap.id === WorkspaceFilesRuntimeCapability.id) {
        return activeFiles
      }
      return undefined
    })

    const context = {
      workspaceId: 'ws-1',
      runtime: {
        capabilities: { get: capabilitiesGet }
      }
    } as unknown as IAgentMiddlewareContext

    const confirmationStore = new MailConfirmationStore()
    const middlewareStrategy = new MailRuntimeMiddleware(mailService, confirmationStore)
    expect(middlewareStrategy.meta.name).toBe(MAIL_RUNTIME_MIDDLEWARE_NAME)
    expect(middlewareStrategy.meta.builtin).toBe(true)

    const middleware = middlewareStrategy.createMiddleware({}, context)
    const tools = (middleware.tools ?? []) as unknown as MockTool[]
    expect(tools.map((item) => item.name)).toEqual([
      'list_mail_folders',
      'search_emails',
      'get_email',
      'download_email_attachment',
      'send_email',
      'reply_email',
      'set_email_flags'
    ])

    expect(capabilitiesGet).not.toHaveBeenCalled()

    const downloadTool = tools.find((item) => item.name === 'download_email_attachment')!
    await downloadTool.invoke({ messageRef: 'ref-1', attachmentId: '2' })
    activeFiles = filesScopeB
    await downloadTool.invoke({ messageRef: 'ref-1', attachmentId: '2' })

    const downloadCalls = (mailService.downloadEmailAttachment as jest.Mock).mock.calls
    expect(downloadCalls).toHaveLength(2)
    expect(capabilitiesGet.mock.calls.filter(([cap]) => cap.id === WorkspaceFilesRuntimeCapability.id)).toHaveLength(2)

    const sendTool = tools.find((item) => item.name === 'send_email')!
    const sendArgs = {
      operationId: '11111111-1111-4111-8111-111111111111',
      to: ['alice@candidate.com'],
      subject: 'Interview Invitation',
      html: '<p>Hello Alice</p>'
    }
    const preview = (await sendTool.invoke(sendArgs)) as { status: string; confirmationHandle: string }
    expect(preview.status).toBe('confirmation_required')
    expect(mailService.sendEmailFromWorkspace).not.toHaveBeenCalled()

    const firstReceipt = await sendTool.invoke({
      ...sendArgs,
      confirmation_handle: preview.confirmationHandle,
      confirmed: true
    })
    expect(firstReceipt).toMatchObject({ deliveryState: 'accepted' })
    expect(mailService.sendEmailFromWorkspace).toHaveBeenCalledTimes(1)

    const idempotentRetry = await sendTool.invoke(sendArgs)
    expect(idempotentRetry).toEqual(firstReceipt)
    expect(mailService.sendEmailFromWorkspace).toHaveBeenCalledTimes(1)

    await expect(
      sendTool.invoke({ ...sendArgs, subject: 'Tampered Subject' })
    ).rejects.toThrow(/MAIL_IDEMPOTENCY_CONFLICT/)

    const replyTool = tools.find((item) => item.name === 'reply_email')!
    const replyArgs = {
      operationId: '22222222-2222-4222-8222-222222222222',
      messageRef: 'ref-1',
      replyAll: false,
      text: 'Thank you for applying!'
    }
    const replyPreview = (await replyTool.invoke(replyArgs)) as { status: string; confirmationHandle: string }
    expect(replyPreview.status).toBe('confirmation_required')

    await replyTool.invoke({
      ...replyArgs,
      confirmation_handle: replyPreview.confirmationHandle,
      confirmed: true
    })
    const replyCall = (mailService.sendEmailFromWorkspace as jest.Mock).mock.calls[1][1]
    expect(replyCall.subject).toBe('Re: Frontend Engineer Application')
    expect(replyCall.inReplyTo).toBe('<msg-2@candidate.com>')
    expect(replyCall.references).toEqual(['<msg-0@company.com>', '<msg-1@company.com>', '<msg-2@candidate.com>'])
  })
})
