import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { FetchMessageObject, MailboxLockObject } from 'imapflow'
import type { Options as MailOptions } from 'nodemailer/lib/mailer/index.js'
import type { WorkspaceFilesApi } from '@xpert-ai/plugin-sdk'
import {
  MAIL_DEFAULT_INCREMENTAL_LIMIT,
  MAIL_DEFAULT_SEARCH_LIMIT,
  MAIL_MAX_ATTACHMENT_BYTES,
  MAIL_MAX_DOWNLOAD_BYTES,
  MAIL_MAX_FOLDER_COUNT,
  MAIL_MAX_INCREMENTAL_LIMIT,
  MAIL_MAX_SEARCH_LIMIT,
  MAIL_MAX_SEARCH_MATCHES,
  MAIL_MAX_TOTAL_ATTACHMENT_BYTES,
  MAIL_SEARCH_FETCH_BATCH_SIZE
} from './constants.js'
import {
  isUncertainSmtpDelivery,
  MailConnectorError,
  normalizeMailProtocolError,
  normalizeMailSendError
} from './errors.js'
import { ImapClientFactory } from './imap-client.factory.js'
import {
  buildSearchCriteria,
  cleanMessageId,
  downloadMessageBodies,
  formatFromAddress,
  imapErrorContext,
  mapMessageSummary,
  matchesIncrementalSince,
  matchesSummaryFilters,
  normalizeSmtpAddresses,
  parseIncrementalSince,
  parseReferencesHeader,
  readBoundedStream,
  safelyCloseImapClient,
  smtpErrorContext,
  toAddressDtos
} from './mail-protocol-helpers.js'
import { mailAccountFingerprint, MailReferenceService } from './mail-reference.service.js'
import { base64WireLimit, decodeMimeText, inspectBodyStructure, resolveFolderRole, sanitizeFilename } from './mime-utils.js'
import { SmtpClientFactory } from './smtp-client.factory.js'
import type {
  DownloadAttachmentBufferInput,
  DownloadedAttachmentBuffer,
  DownloadedWorkspaceAttachment,
  FetchIncrementalMessagesInput,
  FetchIncrementalMessagesResult,
  MailClientTimeouts,
  MailConnectorCredential,
  MailDetailDto,
  MailFolderDto,
  MailImapCredential,
  MailIncrementalMessageDto,
  MailSendInput,
  MailSendReceipt,
  MailSummaryDto,
  SendDeterministicEmailInput,
  SendDeterministicEmailResult
} from './types.js'

export type ListMailFoldersInput = {
  limit?: number
}

export type SearchEmailsInput = {
  folder?: string
  from?: string
  subject?: string
  since?: string
  before?: string
  unreadOnly?: boolean
  hasAttachment?: boolean
  cursor?: string
  limit?: number
}

export type SearchEmailsResult = {
  folder: string
  uidValidity: number
  items: MailSummaryDto[]
  hasMore: boolean
  nextCursor?: string
}

@Injectable()
export class MailProtocolService {
  constructor(
    private readonly imapClientFactory: ImapClientFactory = new ImapClientFactory(),
    private readonly smtpClientFactory: SmtpClientFactory = new SmtpClientFactory(),
    private readonly references: MailReferenceService = new MailReferenceService()
  ) {}

  async verifyCredential(credential: MailConnectorCredential, timeouts?: MailClientTimeouts): Promise<void> {
    await this.withImap(
      credential,
      async (client) => {
        await client.noop()
      },
      { timeouts }
    )

    const smtpContext = smtpErrorContext(credential)
    const transport = this.smtpClientFactory.create(credential, timeouts)
    try {
      await transport.verify()
    } catch (error) {
      throw normalizeMailProtocolError(error, smtpContext)
    } finally {
      transport.close()
    }
  }

  async listFolders(
    credential: MailImapCredential,
    input: ListMailFoldersInput = {}
  ): Promise<{ items: MailFolderDto[]; truncated: boolean }> {
    const limit = Math.min(Math.max(input.limit ?? 100, 1), MAIL_MAX_FOLDER_COUNT)
    return this.withImap(credential, async (client) => {
      const folders = await client.list({
        statusQuery: {
          messages: true,
          unseen: true,
          uidValidity: true
        }
      })
      return {
        items: folders.slice(0, limit).map((folder) => {
          // ImapFlow also populates specialUse from localized names and client hints.
          const specialUse = folder.specialUseSource === 'extension' ? folder.specialUse : undefined
          const role = resolveFolderRole(specialUse, undefined, folder.path)
          return {
            path: folder.path,
            name: folder.name,
            ...(role ? { role } : {}),
            ...(specialUse ? { specialUse } : {}),
            subscribed: folder.subscribed,
            selectable: !folder.flags.has('\\Noselect'),
            ...(folder.status?.messages !== undefined ? { messageCount: folder.status.messages } : {}),
            ...(folder.status?.unseen !== undefined ? { unreadCount: folder.status.unseen } : {}),
            ...(folder.status?.uidValidity !== undefined ? { uidValidity: Number(folder.status.uidValidity) } : {})
          }
        }),
        truncated: folders.length > limit
      }
    })
  }

  async searchEmails(credential: MailImapCredential, input: SearchEmailsInput = {}): Promise<SearchEmailsResult> {
    const folder = input.folder?.trim() || 'INBOX'
    const limit = Math.min(Math.max(input.limit ?? MAIL_DEFAULT_SEARCH_LIMIT, 1), MAIL_MAX_SEARCH_LIMIT)

    const cursor = input.cursor ? this.references.decodeCursor(input.cursor, credential) : undefined
    return this.withMailboxLock(credential, folder, true, async (client, uidValidity) => {
      if (cursor?.folder !== undefined && cursor.folder !== folder) {
        throw new MailConnectorError('MAIL_REFERENCE_INVALID', 'The search cursor belongs to another mail folder.')
      }
      if (cursor && cursor.uidValidity !== uidValidity) {
        throw new MailConnectorError('MAIL_REFERENCE_STALE', 'The mail folder changed and the search must be restarted.')
      }
      if (cursor?.beforeUid === 1) {
        return { folder, uidValidity, items: [], hasMore: false }
      }

      const criteria = buildSearchCriteria(input, cursor?.beforeUid)
      const rawMatches = (await client.search(criteria, { uid: true })) || []
      const filteredMatches = cursor?.beforeUid ? rawMatches.filter((uid) => uid < cursor.beforeUid) : rawMatches
      const orderedUids = filteredMatches.slice(-MAIL_MAX_SEARCH_MATCHES).sort((left, right) => right - left)

      if (!orderedUids.length) {
        return { folder, uidValidity, items: [], hasMore: false }
      }

      const matchedItems: MailSummaryDto[] = []
      searchBatches: for (let offset = 0; offset < orderedUids.length; offset += MAIL_SEARCH_FETCH_BATCH_SIZE) {
        const batchUids = orderedUids.slice(offset, offset + MAIL_SEARCH_FETCH_BATCH_SIZE)
        const fetched = new Map<number, FetchMessageObject>()
        for await (const message of client.fetch(
          batchUids,
          {
            uid: true,
            flags: true,
            envelope: true,
            headers: ['from', 'reply-to'],
            internalDate: true,
            size: true,
            bodyStructure: true
          },
          { uid: true }
        )) {
          fetched.set(message.uid, message)
        }

        for (const uid of batchUids) {
          const message = fetched.get(uid)
          if (!message) {
            continue
          }
          const summary = mapMessageSummary(folder, uidValidity, message, (ref) =>
            this.references.encodeMessage(ref, credential)
          )
          if (!matchesSummaryFilters(summary, input)) {
            continue
          }
          matchedItems.push(summary)
          if (matchedItems.length > limit) {
            break searchBatches
          }
        }
      }

      const items = matchedItems.slice(0, limit)
      // A lookahead match must be revisited. A fully scanned window can skip every examined UID.
      let beforeUid: number | undefined
      if (matchedItems.length > limit) {
        beforeUid = items.at(-1)?.uid
      } else if (filteredMatches.length > orderedUids.length) {
        beforeUid = orderedUids.at(-1)
      }

      return {
        folder,
        uidValidity,
        items,
        hasMore: beforeUid !== undefined,
        ...(beforeUid !== undefined
          ? { nextCursor: this.references.encodeCursor({ folder, uidValidity, beforeUid }, credential) }
          : {})
      }
    })
  }

  async getEmail(credential: MailImapCredential, messageRef: string): Promise<MailDetailDto> {
    const reference = this.references.decodeMessage(messageRef, credential)
    return this.withMailboxLock(credential, reference.folder, true, async (client, uidValidity) => {
      if (uidValidity !== reference.uidValidity) {
        throw new MailConnectorError('MAIL_REFERENCE_STALE', 'The mail folder changed and this reference is stale.')
      }

      const message = await client.fetchOne(
        reference.uid,
        {
          uid: true,
          flags: true,
          envelope: true,
          internalDate: true,
          size: true,
          bodyStructure: true,
          headers: ['from', 'reply-to', 'references', 'in-reply-to', 'message-id']
        },
        { uid: true }
      )
      if (!message) {
        throw new MailConnectorError('MAIL_MESSAGE_NOT_FOUND', 'The referenced email no longer exists.')
      }

      const inspection = inspectBodyStructure(message.bodyStructure)
      const summary = mapMessageSummary(
        reference.folder,
        uidValidity,
        message,
        (ref) => this.references.encodeMessage(ref, credential),
        inspection
      )
      const body = await downloadMessageBodies(client, reference.uid, inspection)
      const headerReferences = parseReferencesHeader(message.headers)
      const inReplyTo = cleanMessageId(message.envelope?.inReplyTo)

      return {
        ...summary,
        cc: toAddressDtos(message.envelope?.cc),
        ...(inReplyTo ? { inReplyTo } : {}),
        references: headerReferences.length ? headerReferences : inReplyTo ? [inReplyTo] : [],
        text: body.text,
        ...(body.html !== undefined ? { html: body.html } : {}),
        truncated: body.truncated
      }
    })
  }

  async fetchIncrementalMessages(input: FetchIncrementalMessagesInput): Promise<FetchIncrementalMessagesResult> {
    const folder = input.folder?.trim() || 'INBOX'
    const { searchDate, timestamp } = parseIncrementalSince(input.since)
    const limit = Math.min(Math.max(input.limit ?? MAIL_DEFAULT_INCREMENTAL_LIMIT, 1), MAIL_MAX_INCREMENTAL_LIMIT)

    return this.withMailboxLock(input.credential, folder, true, async (client, uidValidity) => {
      const uidValidityReset = input.cursor?.uidValidity !== undefined && input.cursor.uidValidity !== uidValidity
      const previousLastSeenUid = uidValidityReset ? 0 : Math.max(0, input.cursor?.lastSeenUid ?? 0)
      const uidRange = previousLastSeenUid > 0 ? `${previousLastSeenUid + 1}:*` : '1:*'

      const criteria = { uid: uidRange, ...(searchDate ? { since: searchDate } : {}) }
      const rawMatches = (await client.search(criteria, { uid: true })) || []
      const candidateUids = rawMatches.filter((uid) => uid > previousLastSeenUid).sort((left, right) => left - right)
      const totalCandidateCount = candidateUids.length
      const items: MailIncrementalMessageDto[] = []
      let scannedCandidateCount = 0

      fetchBatches: for (let offset = 0; offset < totalCandidateCount; offset += MAIL_SEARCH_FETCH_BATCH_SIZE) {
        const batchUids = candidateUids.slice(offset, offset + MAIL_SEARCH_FETCH_BATCH_SIZE)
        const fetched = new Map<number, FetchMessageObject>()
        for await (const message of client.fetch(
          batchUids,
          {
            uid: true,
            flags: true,
            envelope: true,
            headers: ['from', 'reply-to'],
            internalDate: true,
            size: true,
            bodyStructure: true
          },
          { uid: true }
        )) {
          fetched.set(message.uid, message)
        }

        for (const uid of batchUids) {
          scannedCandidateCount += 1
          const message = fetched.get(uid)
          if (!message || !matchesIncrementalSince(message, timestamp)) {
            continue
          }
          const summary = mapMessageSummary(folder, uidValidity, message, (ref) =>
            this.references.encodeMessage(ref, input.credential)
          )
          if (input.onlyWithAttachments && !summary.hasAttachments) {
            continue
          }
          items.push(summary)
          if (items.length >= limit) {
            break fetchBatches
          }
        }
      }

      const remainingCandidateCount = Math.max(0, totalCandidateCount - scannedCandidateCount)
      return {
        folder,
        uidValidity,
        uidValidityReset,
        email: input.credential.email,
        accountFingerprint: mailAccountFingerprint(input.credential),
        items,
        totalCandidateCount,
        scannedCandidateCount,
        remainingCandidateCount,
        hasMore: remainingCandidateCount > 0,
        cursor: {
          uidValidity,
          lastSeenUid: scannedCandidateCount > 0 ? candidateUids[scannedCandidateCount - 1] : previousLastSeenUid
        }
      }
    })
  }

  async downloadAttachmentBuffer(input: DownloadAttachmentBufferInput): Promise<DownloadedAttachmentBuffer> {
    const folder = input.folder.trim() || 'INBOX'
    if (input.accountFingerprint !== undefined && input.accountFingerprint !== mailAccountFingerprint(input.credential)) {
      throw new MailConnectorError('MAIL_REFERENCE_STALE', 'The mailbox account changed.')
    }
    const requestedBytes = input.maxBytes ?? MAIL_MAX_DOWNLOAD_BYTES
    if (!Number.isInteger(requestedBytes) || requestedBytes <= 0) {
      throw new MailConnectorError('MAIL_QUERY_INVALID', 'maxBytes must be a positive integer.')
    }
    const maxBytes = Math.min(requestedBytes, MAIL_MAX_DOWNLOAD_BYTES)

    return this.withMailboxLock(
      input.credential,
      folder,
      true,
      async (client, uidValidity) => {
        if (input.uidValidity !== undefined && uidValidity !== input.uidValidity) {
          throw new MailConnectorError('MAIL_REFERENCE_STALE', 'The mail folder changed and this reference is stale.')
        }

        const message = await client.fetchOne(input.uid, { uid: true, bodyStructure: true }, { uid: true })
        if (!message) {
          throw new MailConnectorError('MAIL_MESSAGE_NOT_FOUND', 'The referenced email no longer exists.')
        }

        const inspection = inspectBodyStructure(message.bodyStructure)
        const attachment = inspection.attachments.find((candidate) => candidate.attachmentId === input.attachmentId)
        if (!attachment) {
          throw new MailConnectorError('MAIL_ATTACHMENT_NOT_FOUND', 'The requested attachment was not found.')
        }
        const unencoded = ['7bit', '8bit', 'binary'].includes(attachment.transferEncoding ?? '')
        const wireLimit = unencoded ? maxBytes : base64WireLimit(maxBytes)
        if (attachment.encodedSizeBytes !== undefined && attachment.encodedSizeBytes > wireLimit) {
          throw new MailConnectorError(
            'MAIL_ATTACHMENT_TOO_LARGE',
            `The attachment exceeds the ${maxBytes}-byte download limit.`
          )
        }

        const downloaded = await client.download(input.uid, input.attachmentId, {
          uid: true,
          maxBytes: maxBytes + 1
        })
        if (!downloaded?.content) {
          throw new MailConnectorError('MAIL_ATTACHMENT_NOT_FOUND', 'The requested attachment stream could not be loaded.')
        }

        const buffer = await readBoundedStream(downloaded.content, maxBytes)
        const filename = attachment.generatedFilename && downloaded.meta?.filename
          ? sanitizeFilename(decodeMimeText(downloaded.meta.filename))
          : attachment.filename

        return {
          buffer,
          filename,
          mimeType: attachment.mimeType || downloaded.meta?.contentType || 'application/octet-stream',
          sizeBytes: buffer.length,
          sha256: createHash('sha256').update(buffer).digest('hex'),
          isInline: attachment.isInline,
          ...(attachment.contentId ? { contentId: attachment.contentId } : {})
        }
      },
      { maxAttachmentBytes: maxBytes }
    )
  }

  async downloadEmailAttachment(
    credential: MailImapCredential,
    messageRef: string,
    attachmentId: string,
    workspaceFiles: Pick<WorkspaceFilesApi, 'writeRuntimeBuffer'>,
    maxBytes: number = MAIL_MAX_DOWNLOAD_BYTES
  ): Promise<DownloadedWorkspaceAttachment> {
    const reference = this.references.decodeMessage(messageRef, credential)
    const downloaded = await this.downloadAttachmentBuffer({
      credential,
      folder: reference.folder,
      uidValidity: reference.uidValidity,
      uid: reference.uid,
      attachmentId,
      maxBytes
    })

    const safeName = sanitizeFilename(downloaded.filename)
    const path = `mail-attachments/${reference.uid}-${attachmentId.replaceAll('.', '-')}-${safeName}`
    const written = await workspaceFiles.writeRuntimeBuffer({
      path,
      originalName: safeName,
      mimeType: downloaded.mimeType,
      buffer: downloaded.buffer
    })

    return {
      name: written.name,
      filename: safeName,
      filePath: written.filePath,
      workspacePath: written.workspacePath,
      fileRef: written.reference,
      mimeType: written.mimeType || downloaded.mimeType,
      sizeBytes: written.size ?? downloaded.sizeBytes,
      sha256: downloaded.sha256,
      isInline: downloaded.isInline,
      ...(downloaded.contentId ? { contentId: downloaded.contentId } : {})
    }
  }

  async setFlags(
    credential: MailImapCredential,
    messageRef: string,
    flags: { read?: boolean; starred?: boolean }
  ) {
    const reference = this.references.decodeMessage(messageRef, credential)
    return this.withMailboxLock(credential, reference.folder, false, async (client, uidValidity) => {
      if (uidValidity !== reference.uidValidity) {
        throw new MailConnectorError('MAIL_REFERENCE_STALE', 'The mail folder changed and this reference is stale.')
      }

      const existing = await client.fetchOne(reference.uid, { uid: true, flags: true }, { uid: true })
      if (!existing) {
        throw new MailConnectorError('MAIL_MESSAGE_NOT_FOUND', 'The referenced email no longer exists.')
      }

      if (flags.read !== undefined) {
        if (flags.read) {
          await client.messageFlagsAdd(reference.uid, ['\\Seen'], { uid: true, silent: true })
        } else {
          await client.messageFlagsRemove(reference.uid, ['\\Seen'], { uid: true, silent: true })
        }
      }
      if (flags.starred !== undefined) {
        if (flags.starred) {
          await client.messageFlagsAdd(reference.uid, ['\\Flagged'], { uid: true, silent: true })
        } else {
          await client.messageFlagsRemove(reference.uid, ['\\Flagged'], { uid: true, silent: true })
        }
      }

      return {
        messageRef,
        status: 'updated' as const,
        ...(flags.read !== undefined ? { read: flags.read } : {}),
        ...(flags.starred !== undefined ? { starred: flags.starred } : {})
      }
    })
  }

  async sendDeterministicEmail(
    input: SendDeterministicEmailInput,
    timeouts?: MailClientTimeouts
  ): Promise<SendDeterministicEmailResult> {
    if (!input.to?.length) {
      throw new MailConnectorError('MAIL_SEND_REJECTED', 'At least one recipient in to is required.')
    }
    if (!input.subject?.trim()) {
      throw new MailConnectorError('MAIL_SEND_REJECTED', 'Email subject is required.')
    }
    if (!input.text?.trim() && !input.html?.trim()) {
      throw new MailConnectorError('MAIL_SEND_REJECTED', 'At least one non-empty text or html body is required.')
    }

    const attachments: NonNullable<MailOptions['attachments']> = []
    let totalBytes = 0
    for (const attachment of input.attachments ?? []) {
      const size = attachment.content.length
      if (size > MAIL_MAX_ATTACHMENT_BYTES) {
        throw new MailConnectorError(
          'MAIL_ATTACHMENT_TOO_LARGE',
          `Attachment '${attachment.filename}' exceeds the ${MAIL_MAX_ATTACHMENT_BYTES}-byte limit.`
        )
      }
      totalBytes += size
      if (totalBytes > MAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
        throw new MailConnectorError(
          'MAIL_ATTACHMENT_TOO_LARGE',
          `Total email attachments exceed the ${MAIL_MAX_TOTAL_ATTACHMENT_BYTES}-byte limit.`
        )
      }
      attachments.push({
        filename: sanitizeFilename(attachment.filename),
        content: attachment.content,
        contentType: attachment.contentType || 'application/octet-stream'
      })
    }

    const domain = input.credential.email.split('@')[1] || 'localhost'
    const generatedMessageId = input.messageId || `<${randomUUID()}.xpert@${domain}>`
    const smtpContext = smtpErrorContext(input.credential)
    const transport = this.smtpClientFactory.create(input.credential, timeouts)

    try {
      const info = await transport.sendMail({
        from: formatFromAddress(input.credential),
        to: input.to,
        cc: input.cc,
        bcc: input.bcc,
        replyTo: input.replyTo,
        subject: input.subject.trim(),
        text: input.text,
        html: input.html,
        attachments,
        messageId: generatedMessageId,
        inReplyTo: input.inReplyTo,
        references: input.references,
        disableFileAccess: true,
        disableUrlAccess: true
      })

      const accepted = normalizeSmtpAddresses(info.accepted)
      const rejected = normalizeSmtpAddresses(info.rejected)
      if (!accepted.length) {
        throw new MailConnectorError('MAIL_RECIPIENT_REJECTED', 'SMTP 发件服务未接受任何收件人。')
      }

      return {
        messageId: typeof info.messageId === 'string' && info.messageId ? info.messageId : generatedMessageId,
        accepted,
        rejected,
        response: typeof info.response === 'string' ? info.response : ''
      }
    } catch (error) {
      if (error instanceof MailConnectorError) {
        throw error
      }
      throw normalizeMailSendError(error, smtpContext)
    } finally {
      transport.close()
    }
  }

  async sendEmailFromWorkspace(
    credential: MailConnectorCredential,
    input: MailSendInput,
    workspaceFiles: Pick<WorkspaceFilesApi, 'readRuntimeBuffer'>,
    timeouts?: MailClientTimeouts
  ): Promise<MailSendReceipt> {
    const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = []
    let totalAttachmentBytes = 0

    for (const descriptor of input.attachments ?? []) {
      const file = await workspaceFiles.readRuntimeBuffer(descriptor.locator)
      if (!file.buffer.length || file.buffer.length > MAIL_MAX_ATTACHMENT_BYTES) {
        throw new MailConnectorError(
          'MAIL_ATTACHMENT_TOO_LARGE',
          `Attachment '${descriptor.filename || file.name}' must be non-empty and no larger than ${MAIL_MAX_ATTACHMENT_BYTES} bytes.`
        )
      }
      totalAttachmentBytes += file.buffer.length
      if (totalAttachmentBytes > MAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
        throw new MailConnectorError(
          'MAIL_ATTACHMENT_TOO_LARGE',
          `Total email attachments exceed the ${MAIL_MAX_TOTAL_ATTACHMENT_BYTES}-byte limit.`
        )
      }
      attachments.push({
        filename: sanitizeFilename(descriptor.filename || file.name),
        content: file.buffer,
        contentType: file.mimeType || 'application/octet-stream'
      })
    }

    const domain = credential.email.split('@')[1] || 'localhost'
    const generatedMessageId = `<${input.operationId}.xpert@${domain}>`
    const smtpContext = smtpErrorContext(credential)
    const transport = this.smtpClientFactory.create(credential, timeouts)

    try {
      const info = await transport.sendMail({
        from: formatFromAddress(credential),
        to: input.to,
        cc: input.cc,
        bcc: input.bcc,
        subject: input.subject,
        text: input.text,
        html: input.html,
        attachments,
        messageId: generatedMessageId,
        inReplyTo: input.inReplyTo,
        references: input.references,
        disableFileAccess: true,
        disableUrlAccess: true
      })

      const accepted = normalizeSmtpAddresses(info.accepted)
      const rejected = normalizeSmtpAddresses(info.rejected)
      if (!accepted.length) {
        throw new MailConnectorError('MAIL_RECIPIENT_REJECTED', 'SMTP 发件服务未接受任何收件人。')
      }

      return {
        operationId: input.operationId,
        messageId: typeof info.messageId === 'string' && info.messageId ? info.messageId : generatedMessageId,
        deliveryState: 'accepted',
        accepted,
        rejected,
        ...(typeof info.response === 'string' ? { response: info.response } : {})
      }
    } catch (error) {
      if (isUncertainSmtpDelivery(error)) {
        return {
          operationId: input.operationId,
          messageId: generatedMessageId,
          deliveryState: 'unknown',
          accepted: [],
          rejected: []
        }
      }
      if (error instanceof MailConnectorError) {
        throw error
      }
      throw normalizeMailSendError(error, smtpContext)
    } finally {
      transport.close()
    }
  }

  private async withImap<T>(
    credential: MailImapCredential,
    operation: (client: ReturnType<ImapClientFactory['create']>) => Promise<T>,
    options?: {
      maxAttachmentBytes?: number
      timeouts?: MailClientTimeouts
    }
  ): Promise<T> {
    const client = this.imapClientFactory.create(credential, options)
    const context = imapErrorContext(credential)
    try {
      await client.connect()
      return await operation(client)
    } catch (error) {
      if (error instanceof MailConnectorError) {
        throw error
      }
      throw normalizeMailProtocolError(error, context)
    } finally {
      await safelyCloseImapClient(client)
    }
  }

  private async withMailboxLock<T>(
    credential: MailImapCredential,
    folder: string,
    readOnly: boolean,
    operation: (client: ReturnType<ImapClientFactory['create']>, uidValidity: number) => Promise<T>,
    options?: {
      maxAttachmentBytes?: number
      timeouts?: MailClientTimeouts
    }
  ): Promise<T> {
    return this.withImap(
      credential,
      async (client) => {
        let lock: MailboxLockObject | undefined
        try {
          lock = await client.getMailboxLock(folder, { readOnly })
          const uidValidity = Number(client.mailbox && typeof client.mailbox === 'object' ? client.mailbox.uidValidity : 0)
          return await operation(client, uidValidity)
        } finally {
          if (lock) {
            lock.release()
          }
        }
      },
      options
    )
  }
}
