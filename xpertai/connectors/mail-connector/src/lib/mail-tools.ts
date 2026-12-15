import type { WorkspaceFileLocator, WorkspaceFilesApi } from '@xpert-ai/plugin-sdk'
import { MailConfirmationStore } from './confirmation-store.js'
import { defineMailAgentTool, type MailAgentTool } from './define-agent-tool.js'
import { parseImapCredential, parseMailConnectorCredential } from './credential.js'
import { MailConnectorError } from './errors.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { mailAccountFingerprint } from './mail-reference.service.js'
import {
  downloadEmailAttachmentSchema,
  getEmailSchema,
  listMailFoldersSchema,
  replyEmailSchema,
  searchEmailsSchema,
  sendEmailSchema,
  setEmailFlagsSchema,
  type DownloadEmailAttachmentToolInput,
  type GetEmailToolInput,
  type ListMailFoldersToolInput,
  type MailFileDescriptorInput,
  type ReplyEmailToolInput,
  type SearchEmailsToolInput,
  type SendEmailToolInput,
  type SetEmailFlagsToolInput
} from './tool-schemas.js'
import type { MailAddressDto, MailConnectorCredential, MailSendAttachment, MailSendInput } from './types.js'

export type MailToolRuntime = {
  mailService: MailProtocolService
  confirmationStore: MailConfirmationStore
  getConnection: () => Promise<{ connectorId: string; credentials: Record<string, unknown> }>
  getWorkspaceFiles: () => Pick<WorkspaceFilesApi, 'readRuntimeBuffer' | 'writeRuntimeBuffer'>
}

export function createMailTools(runtime: MailToolRuntime): MailAgentTool[] {
  const imapCredential = async () => parseImapCredential((await runtime.getConnection()).credentials)
  const sendConnection = async () => {
    const { connectorId, credentials } = await runtime.getConnection()
    return { connectorId, credential: parseMailConnectorCredential(credentials) }
  }
  return [
    defineMailAgentTool<ListMailFoldersToolInput>(
      async (input) => runtime.mailService.listFolders(await imapCredential(), input),
      {
        name: 'list_mail_folders',
        description:
          'List mailbox folders with standard role classification (inbox, sent, drafts, trash, junk) and message/unread counts. Read-only.',
        schema: listMailFoldersSchema,
        verboseParsingErrors: true
      }
    ),
    defineMailAgentTool<SearchEmailsToolInput>(
      async (input) => runtime.mailService.searchEmails(await imapCredential(), input),
      {
        name: 'search_emails',
        description:
          'Search emails in a folder with optional sender, subject, date range, unreadOnly, and hasAttachment filters. Returns newest-first summaries with stable messageRef and attachmentCount. Read-only.',
        schema: searchEmailsSchema,
        verboseParsingErrors: true
      }
    ),
    defineMailAgentTool<GetEmailToolInput>(
      async (input) => runtime.mailService.getEmail(await imapCredential(), input.messageRef),
      {
        name: 'get_email',
        description:
          'Read one exact email by messageRef. Returns plain text, sanitized HTML, thread headers, and decoded attachment metadata without downloading attachment bytes. Read-only.',
        schema: getEmailSchema,
        verboseParsingErrors: true
      }
    ),
    defineMailAgentTool<DownloadEmailAttachmentToolInput>(
      async (input) =>
        runtime.mailService.downloadEmailAttachment(
          await imapCredential(),
          input.messageRef,
          input.attachmentId,
          runtime.getWorkspaceFiles()
        ),
      {
        name: 'download_email_attachment',
        description:
          'Download one attachment identified by messageRef and attachmentId into the current Workspace Files scope. Returns workspace file descriptor, filename, mimeType, sizeBytes, and sha256. Limited to 25 MiB.',
        schema: downloadEmailAttachmentSchema,
        verboseParsingErrors: true
      }
    ),
    defineMailAgentTool<SendEmailToolInput>(
      async (input) => {
        const connection = await sendConnection()
        const sendInput: MailSendInput = {
          operationId: requireToolString(input.operationId, 'operationId'),
          to: input.to ?? [],
          cc: input.cc,
          bcc: input.bcc,
          subject: requireToolString(input.subject, 'subject'),
          text: input.text,
          html: input.html,
          attachments: toSendAttachments(input.attachments)
        }
        return executeConfirmedSend(runtime, connection, 'send', sendInput, {
          confirmationHandle: input.confirmation_handle,
          confirmed: input.confirmed
        })
      },
      {
        name: 'send_email',
        description:
          'Prepare or send an email through the connected SMTP server. First call without confirmation fields returns confirmation_required with preview. Call again only after explicit user confirmation with identical arguments plus confirmation_handle and confirmed=true. Uses operationId for idempotency.',
        schema: sendEmailSchema,
        verboseParsingErrors: true
      }
    ),
    defineMailAgentTool<ReplyEmailToolInput>(
      async (input) => {
        const connection = await sendConnection()
        const credential = connection.credential
        const original = await runtime.mailService.getEmail(credential, input.messageRef)
        const primary = original.replyTo.length ? original.replyTo : original.from
        const to = uniqueAddresses(primary, credential.email)
        if (!to.length) {
          throw new MailConnectorError('MAIL_SEND_REJECTED', 'The original email does not contain a reply address.')
        }

        const replyAllTo = input.replyAll
          ? uniqueStrings([...to, ...uniqueAddresses(original.to, credential.email)])
          : to
        const cc = input.replyAll
          ? uniqueStrings(uniqueAddresses(original.cc, credential.email)).filter(
              (address) => !replyAllTo.includes(address)
            )
          : undefined
        const references = uniqueStrings([...original.references, original.inReplyTo, original.messageId].filter(isDefinedString))
        const sendInput: MailSendInput = {
          operationId: requireToolString(input.operationId, 'operationId'),
          to: replyAllTo,
          ...(cc?.length ? { cc } : {}),
          subject: buildReplySubject(original.subject),
          text: input.text,
          html: input.html,
          attachments: toSendAttachments(input.attachments),
          ...(original.messageId ? { inReplyTo: original.messageId } : {}),
          ...(references.length ? { references } : {})
        }

        return executeConfirmedSend(runtime, connection, 'reply', sendInput, {
          confirmationHandle: input.confirmation_handle,
          confirmed: input.confirmed
        })
      },
      {
        name: 'reply_email',
        description:
          'Prepare or send a reply while preserving In-Reply-To and References thread headers. First call returns confirmation_required; send only after explicit user confirmation with identical arguments plus confirmation_handle and confirmed=true.',
        schema: replyEmailSchema,
        verboseParsingErrors: true
      }
    ),
    defineMailAgentTool<SetEmailFlagsToolInput>(
      async (input) =>
        runtime.mailService.setFlags(await imapCredential(), input.messageRef, {
          read: input.read,
          starred: input.starred
        }),
      {
        name: 'set_email_flags',
        description: 'Set read/unread (\\Seen) or starred (\\Flagged) flags on one exact email by messageRef.',
        schema: setEmailFlagsSchema,
        verboseParsingErrors: true
      }
    )
  ]
}

async function executeConfirmedSend(
  runtime: MailToolRuntime,
  connection: { connectorId: string; credential: MailConnectorCredential },
  operation: 'send' | 'reply',
  input: MailSendInput,
  confirmation: { confirmationHandle?: string; confirmed?: true }
) {
  const { credential } = connection
  const sendOperation = {
    connectorId: connection.connectorId,
    operationId: input.operationId,
    arguments: {
      operation,
      sender: {
        accountFingerprint: mailAccountFingerprint(credential),
        senderName: credential.senderName,
        smtpHost: credential.smtpHost,
        smtpPort: credential.smtpPort,
        smtpSecurity: credential.smtpSecurity,
        allowSelfSignedCert: credential.allowSelfSignedCert
      },
      ...toConfirmationArguments(input)
    }
  }

  if (!confirmation.confirmationHandle) {
    const recorded = runtime.confirmationStore.getRecordedReceipt(sendOperation)
    if (recorded) return recorded
    const created = runtime.confirmationStore.create({
      connectorId: connection.connectorId,
      operation,
      arguments: sendOperation.arguments
    })
    return {
      status: 'confirmation_required' as const,
      confirmationHandle: created.handle,
      expiresAt: created.expiresAt,
      preview: {
        operation,
        from: connection.credential.senderName
          ? `${connection.credential.senderName} <${connection.credential.email}>`
          : connection.credential.email,
        to: input.to,
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject: input.subject,
        bodyPreview: (input.text || input.html || '').slice(0, 2_000),
        attachments: (input.attachments ?? []).map((attachment) => attachment.filename || 'workspace file')
      }
    }
  }
  if (confirmation.confirmed !== true) {
    throw new MailConnectorError('MAIL_CONFIRMATION_INVALID', 'Explicit structured user confirmation is required.')
  }

  return runtime.confirmationStore.sendOnce(sendOperation, () => {
    runtime.confirmationStore.take({
      handle: confirmation.confirmationHandle,
      connectorId: connection.connectorId,
      operation,
      arguments: sendOperation.arguments
    })

    const workspaceFiles = input.attachments?.length
      ? runtime.getWorkspaceFiles()
      : {
          readRuntimeBuffer: () => {
            throw new MailConnectorError('MAIL_RUNTIME_UNAVAILABLE', 'Workspace Files is required for email attachments.')
          }
        }
    return runtime.mailService.sendEmailFromWorkspace(credential, input, workspaceFiles)
  })
}

function toConfirmationArguments(input: MailSendInput): Record<string, unknown> {
  return {
    operationId: input.operationId,
    to: input.to,
    cc: input.cc ?? [],
    bcc: input.bcc ?? [],
    subject: input.subject,
    text: input.text ?? null,
    html: input.html ?? null,
    attachments: (input.attachments ?? []).map((attachment) => ({
      locator: attachment.locator,
      filename: attachment.filename ?? null
    })),
    inReplyTo: input.inReplyTo ?? null,
    references: input.references ?? []
  }
}

function requireToolString(value: string | undefined, name: string): string {
  if (!value) {
    throw new MailConnectorError('MAIL_RUNTIME_UNAVAILABLE', `Validated tool field '${name}' is missing.`)
  }
  return value
}

function toSendAttachments(files?: MailFileDescriptorInput[]): MailSendAttachment[] | undefined {
  if (!files?.length) {
    return undefined
  }
  return files.map((file) => ({
    locator: toWorkspaceFileLocator(file),
    ...(file.originalName || file.name ? { filename: file.originalName || file.name } : {})
  }))
}

function toWorkspaceFileLocator(file: MailFileDescriptorInput): WorkspaceFileLocator {
  if (file.fileRef?.workspacePath || file.fileRef?.filePath) {
    return file.fileRef as WorkspaceFileLocator
  }
  const path = file.path || file.workspacePath || file.filePath
  if (!path) {
    throw new MailConnectorError('MAIL_RUNTIME_UNAVAILABLE', 'A valid Xpert workspace file reference is required.')
  }
  return {
    path,
    originalName: file.originalName || file.name,
    mimeType: file.mimeType,
    size: file.size
  }
}

function uniqueAddresses(addresses: MailAddressDto[], ownEmail: string): string[] {
  return uniqueStrings(
    addresses.map((address) => address.address.toLowerCase()).filter((address) => address !== ownEmail.toLowerCase())
  )
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)]
}

function isDefinedString(value: string | undefined): value is string {
  return typeof value === 'string' && !!value
}

function buildReplySubject(subject: string): string {
  return /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`
}
