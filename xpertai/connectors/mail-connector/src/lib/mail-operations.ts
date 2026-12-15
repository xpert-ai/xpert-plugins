import { z } from 'zod/v3'
import {
  MAIL_MAX_ATTACHMENT_BYTES,
  MAIL_MAX_REFERENCE_LENGTH,
  MAIL_MAX_BODY_CHARS,
  MAIL_MAX_HTML_CHARS,
  MAIL_MAX_INCREMENTAL_LIMIT,
  MAIL_MAX_TOTAL_ATTACHMENT_BYTES
} from './constants.js'
import { parseImapCredential, parseMailConnectorCredential } from './credential.js'
import { MailConnectorError } from './errors.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { MailReferenceService } from './mail-reference.service.js'
import {
  getEmailSchema,
  listMailFoldersSchema,
  searchEmailsSchema,
  setEmailFlagsSchema
} from './tool-schemas.js'
import type {
  ConnectorOperationDescriptor,
  ConnectorOperationExecutionContext,
  ConnectorOperationProvider,
  DeterministicEmailAttachment,
  DownloadAttachmentOperationOutput,
  MailConnectorOperationName,
  MailImapCredential,
  VerifyMailConnectionOutput
} from './types.js'

const emailAddressSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase())

const headerLineFreeString = (maxLength: number, fieldName: string) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((value) => !/[\r\n]/.test(value), {
      message: `${fieldName} cannot contain line breaks.`
    })

const attachmentIdSchema = z
  .string()
  .regex(/^\d+(?:\.\d+)*$/)
  .max(80)

const timeoutsSchema = z
  .object({
    connectionTimeoutMs: z.number().int().min(1).max(300_000).optional(),
    greetingTimeoutMs: z.number().int().min(1).max(300_000).optional(),
    socketTimeoutMs: z.number().int().min(1).max(300_000).optional()
  })
  .strict()

const verifyConnectionInputSchema = z
  .object({
    timeouts: timeoutsSchema.optional()
  })
  .strict()

const fetchIncrementalMessagesInputSchema = z
  .object({
    folder: z.string().trim().min(1).max(512).optional(),
    since: z.string().optional(),
    cursor: z
      .object({
        uidValidity: z.number().int().nonnegative().optional(),
        lastSeenUid: z.number().int().nonnegative().optional()
      })
      .strict()
      .optional(),
    limit: z.number().int().min(1).max(MAIL_MAX_INCREMENTAL_LIMIT).optional(),
    onlyWithAttachments: z.boolean().optional()
  })
  .strict()

const downloadAttachmentSharedFields = {
  attachmentId: attachmentIdSchema,
  maxBytes: z.number().int().min(1).max(MAIL_MAX_ATTACHMENT_BYTES).optional(),
  encoding: z.enum(['buffer', 'base64']).optional()
}

const downloadAttachmentByRefSchema = z
  .object({
    messageRef: z.string().trim().min(1).max(MAIL_MAX_REFERENCE_LENGTH),
    ...downloadAttachmentSharedFields
  })
  .strict()

const downloadAttachmentByLocatorSchema = z
  .object({
    folder: z.string().trim().min(1).max(512),
    accountFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    uidValidity: z.number().int().nonnegative().optional(),
    uid: z.number().int().positive(),
    ...downloadAttachmentSharedFields
  })
  .strict()

const downloadAttachmentInputSchema = z.union([
  downloadAttachmentByRefSchema,
  downloadAttachmentByLocatorSchema
])

const binaryContentSchema = z.custom<Buffer | Uint8Array>(
  (value) => Buffer.isBuffer(value) || value instanceof Uint8Array,
  { message: 'Attachment content must be a Buffer or Uint8Array.' }
)

const sendEmailAttachmentSchema = z
  .object({
    filename: headerLineFreeString(180, 'Attachment filename'),
    content: binaryContentSchema.optional(),
    contentBase64: z.string().trim().min(1).optional(),
    contentType: headerLineFreeString(160, 'Attachment contentType').optional()
  })
  .strict()
  .superRefine((value, context) => {
    const hasBinary = value.content !== undefined
    const hasBase64 = value.contentBase64 !== undefined
    if (hasBinary === hasBase64) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Each attachment must provide exactly one of content or contentBase64.'
      })
    }
  })

const requiredRecipientListSchema = z
  .union([emailAddressSchema, z.array(emailAddressSchema).min(1).max(50)])
  .transform((value) => (Array.isArray(value) ? value : [value]))

const optionalRecipientListSchema = z
  .union([emailAddressSchema, z.array(emailAddressSchema).max(50)])
  .transform((value) => (Array.isArray(value) ? value : [value]))
  .optional()

const sendEmailOperationInputSchema = z
  .object({
    to: requiredRecipientListSchema,
    cc: optionalRecipientListSchema,
    bcc: optionalRecipientListSchema,
    replyTo: z.union([emailAddressSchema, z.array(emailAddressSchema).min(1).max(20)]).optional(),
    subject: headerLineFreeString(300, 'subject'),
    text: z.string().max(MAIL_MAX_BODY_CHARS).optional(),
    html: z.string().max(MAIL_MAX_HTML_CHARS).optional(),
    inReplyTo: headerLineFreeString(512, 'inReplyTo').optional(),
    references: z.array(headerLineFreeString(512, 'references')).max(100).optional(),
    messageId: headerLineFreeString(512, 'messageId').optional(),
    attachments: z.array(sendEmailAttachmentSchema).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.text?.trim() && !value.html?.trim()) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['text'],
        message: 'At least one non-empty text or html body is required.'
      })
    }
  })

export const MAIL_CONNECTOR_OPERATION_DESCRIPTORS: readonly ConnectorOperationDescriptor[] = [
  {
    name: 'verifyConnection',
    effect: 'read',
    description: {
      en_US: 'Verify IMAP and SMTP connectivity and mailbox credentials.',
      zh_Hans: '校验 IMAP 与 SMTP 服务器连通性及邮箱凭证。'
    }
  },
  {
    name: 'listFolders',
    effect: 'read',
    description: {
      en_US: 'List mailbox folders with roles and unread counts.',
      zh_Hans: '列出邮箱文件夹及其角色与未读数量。'
    }
  },
  {
    name: 'searchEmails',
    effect: 'read',
    description: {
      en_US: 'Search emails by folder, sender, subject, date range, unread status, or attachments.',
      zh_Hans: '按文件夹、发件人、主题、日期范围、未读状态或附件条件检索邮件。'
    }
  },
  {
    name: 'getEmail',
    effect: 'read',
    description: {
      en_US: 'Fetch full email details, sanitized body, and attachment metadata by messageRef.',
      zh_Hans: '根据 messageRef 获取邮件详情、安全清洗后的正文与附件列表。'
    }
  },
  {
    name: 'getMessage',
    effect: 'read',
    description: {
      en_US: 'Read a message by messageRef, equivalent to getEmail.',
      zh_Hans: '根据 messageRef 读取邮件详情，与 getEmail 等价。'
    }
  },
  {
    name: 'fetchIncrementalMessages',
    effect: 'read',
    description: {
      en_US: 'Fetch new mailbox messages incrementally using a UIDVALIDITY/UID cursor.',
      zh_Hans: '基于 UIDVALIDITY/UID 游标增量拉取新到达的邮件及附件元数据。'
    }
  },
  {
    name: 'downloadAttachment',
    effect: 'read',
    description: {
      en_US: 'Download a specific email attachment as raw bytes and/or base64 with SHA-256 digest.',
      zh_Hans: '下载指定邮件附件并返回原始字节与/或 Base64 编码及 SHA-256 校验值。'
    }
  },
  {
    name: 'setFlags',
    effect: 'write',
    description: {
      en_US: 'Update read or starred flags on an email.',
      zh_Hans: '更新邮件的已读或星标状态。'
    }
  },
  {
    name: 'sendEmail',
    effect: 'external_send',
    description: {
      en_US: 'Send an email deterministically through SMTP with optional attachments.',
      zh_Hans: '通过 SMTP 确定性发送邮件并支持携带附件。'
    }
  }
] as const

const SUPPORTED_OPERATIONS = new Set<string>(
  MAIL_CONNECTOR_OPERATION_DESCRIPTORS.map((descriptor) => descriptor.name)
)

export function createMailOperationProvider(
  mailService: MailProtocolService,
  references: MailReferenceService = new MailReferenceService()
): ConnectorOperationProvider {
  return {
    list(): ConnectorOperationDescriptor[] {
      return MAIL_CONNECTOR_OPERATION_DESCRIPTORS.map((descriptor) => ({
        ...descriptor,
        ...(typeof descriptor.description === 'object' ? { description: { ...descriptor.description } } : {})
      }))
    },

    async invoke(
      operation: string,
      input: Record<string, unknown>,
      context: ConnectorOperationExecutionContext
    ): Promise<unknown> {
      assertNotAborted(context?.signal, operation)

      if (!SUPPORTED_OPERATIONS.has(operation)) {
        throw new MailConnectorError('MAIL_QUERY_INVALID', `Unsupported mail connector operation '${operation}'.`)
      }

      if (!isPlainRecord(input)) {
        throw new MailConnectorError(
          'MAIL_QUERY_INVALID',
          `Input for mail connector operation '${operation}' must be an object.`
        )
      }

      const imapCredential = () => parseImapCredential(context?.credentials)
      assertNotAborted(context?.signal, operation)

      switch (operation as MailConnectorOperationName) {
        case 'verifyConnection': {
          const credential = parseMailConnectorCredential(context.credentials)
          const parsed = parseOperationInput(operation, verifyConnectionInputSchema, input)
          await mailService.verifyCredential(credential, parsed.timeouts)
          const result: VerifyMailConnectionOutput = {
            ok: true,
            email: credential.email,
            imapHost: credential.imapHost,
            imapPort: credential.imapPort,
            smtpHost: credential.smtpHost,
            smtpPort: credential.smtpPort
          }
          return result
        }

        case 'listFolders': {
          const parsed = parseOperationInput(operation, listMailFoldersSchema, input)
          return mailService.listFolders(imapCredential(), parsed)
        }

        case 'searchEmails': {
          const parsed = parseOperationInput(operation, searchEmailsSchema, input)
          return mailService.searchEmails(imapCredential(), parsed)
        }

        case 'getMessage':
        case 'getEmail': {
          const parsed = parseOperationInput(operation, getEmailSchema, input)
          return mailService.getEmail(imapCredential(), parsed.messageRef)
        }

        case 'fetchIncrementalMessages': {
          const parsed = parseOperationInput(operation, fetchIncrementalMessagesInputSchema, input)
          return mailService.fetchIncrementalMessages({
            credential: imapCredential(),
            ...(parsed.folder !== undefined ? { folder: parsed.folder } : {}),
            ...(parsed.since !== undefined ? { since: parsed.since } : {}),
            ...(parsed.cursor !== undefined ? { cursor: parsed.cursor } : {}),
            ...(parsed.limit !== undefined ? { limit: parsed.limit } : {}),
            ...(parsed.onlyWithAttachments !== undefined ? { onlyWithAttachments: parsed.onlyWithAttachments } : {})
          })
        }

        case 'downloadAttachment': {
          const credential = imapCredential()
          const parsed = parseOperationInput(operation, downloadAttachmentInputSchema, input)
          const locator = resolveAttachmentLocator(parsed, references, credential)

          const downloaded = await mailService.downloadAttachmentBuffer({
            credential,
            ...locator,
            attachmentId: parsed.attachmentId,
            ...(parsed.maxBytes !== undefined ? { maxBytes: parsed.maxBytes } : {})
          })

          const result: DownloadAttachmentOperationOutput = {
            ...(parsed.encoding === 'base64' ? {} : { buffer: downloaded.buffer }),
            contentBase64: downloaded.buffer.toString('base64'),
            filename: downloaded.filename,
            mimeType: downloaded.mimeType,
            sizeBytes: downloaded.sizeBytes,
            sha256: downloaded.sha256,
            isInline: downloaded.isInline,
            ...(downloaded.contentId ? { contentId: downloaded.contentId } : {})
          }
          return result
        }

        case 'setFlags': {
          const parsed = parseOperationInput(operation, setEmailFlagsSchema, input)
          return mailService.setFlags(imapCredential(), parsed.messageRef, {
            ...(parsed.read !== undefined ? { read: parsed.read } : {}),
            ...(parsed.starred !== undefined ? { starred: parsed.starred } : {})
          })
        }

        case 'sendEmail': {
          const credential = parseMailConnectorCredential(context.credentials)
          const parsed = parseOperationInput(operation, sendEmailOperationInputSchema, input)
          const attachments = resolveSendAttachments(parsed.attachments)
          return mailService.sendDeterministicEmail({
            credential,
            to: parsed.to,
            ...(parsed.cc !== undefined ? { cc: parsed.cc } : {}),
            ...(parsed.bcc !== undefined ? { bcc: parsed.bcc } : {}),
            ...(parsed.replyTo !== undefined ? { replyTo: parsed.replyTo } : {}),
            subject: parsed.subject,
            ...(parsed.text !== undefined ? { text: parsed.text } : {}),
            ...(parsed.html !== undefined ? { html: parsed.html } : {}),
            ...(parsed.inReplyTo !== undefined ? { inReplyTo: parsed.inReplyTo } : {}),
            ...(parsed.references !== undefined ? { references: parsed.references } : {}),
            ...(parsed.messageId !== undefined ? { messageId: parsed.messageId } : {}),
            ...(attachments.length ? { attachments } : {})
          })
        }
      }
    }
  }
}

function resolveAttachmentLocator(
  parsed: z.infer<typeof downloadAttachmentInputSchema>,
  references: MailReferenceService,
  credential: MailImapCredential
): { folder: string; accountFingerprint?: string; uidValidity?: number; uid: number } {
  if ('messageRef' in parsed) {
    const { folder, uidValidity, uid } = references.decodeMessage(parsed.messageRef, credential)
    return { folder, uidValidity, uid }
  }
  if ('uid' in parsed) {
    const { folder, accountFingerprint, uidValidity, uid } = parsed
    return { folder, accountFingerprint, uidValidity, uid }
  }
  throw new MailConnectorError('MAIL_QUERY_INVALID', 'An attachment locator is required.')
}

function parseOperationInput<T>(
  operation: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: Record<string, unknown>
): T {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new MailConnectorError(
      'MAIL_QUERY_INVALID',
      `Invalid input for mail connector operation '${operation}': ${formatZodIssues(result.error)}`,
      { cause: result.error }
    )
  }
  return result.data
}

function formatZodIssues(error: z.ZodError): string {
  const messages = error.issues.map((issue) => {
    const path = issue.path.length ? `${issue.path.join('.')}: ` : ''
    return `${path}${issue.message}`
  })
  return messages.join('; ') || 'Validation failed.'
}

function resolveSendAttachments(
  rawAttachments: z.infer<typeof sendEmailAttachmentSchema>[] | undefined
): DeterministicEmailAttachment[] {
  if (!rawAttachments?.length) {
    return []
  }

  const resolved: DeterministicEmailAttachment[] = []
  let totalBytes = 0

  for (const attachment of rawAttachments) {
    const buffer =
      attachment.content !== undefined
        ? normalizeBinaryContent(attachment.content)
        : decodeBase64Attachment(attachment.filename, attachment.contentBase64!)

    if (buffer.length > MAIL_MAX_ATTACHMENT_BYTES) {
      throw new MailConnectorError(
        'MAIL_ATTACHMENT_TOO_LARGE',
        `Attachment '${attachment.filename}' exceeds the ${MAIL_MAX_ATTACHMENT_BYTES}-byte limit.`
      )
    }

    totalBytes += buffer.length
    if (totalBytes > MAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
      throw new MailConnectorError(
        'MAIL_ATTACHMENT_TOO_LARGE',
        `Total email attachments exceed the ${MAIL_MAX_TOTAL_ATTACHMENT_BYTES}-byte limit.`
      )
    }

    resolved.push({
      filename: attachment.filename,
      content: buffer,
      ...(attachment.contentType ? { contentType: attachment.contentType } : {})
    })
  }

  return resolved
}

function normalizeBinaryContent(content: Buffer | Uint8Array): Buffer {
  return Buffer.isBuffer(content) ? content : Buffer.from(content.buffer, content.byteOffset, content.byteLength)
}

function decodeBase64Attachment(filename: string, rawBase64: string): Buffer {
  const normalized = rawBase64.replace(/\s+/g, '')
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    throw new MailConnectorError(
      'MAIL_QUERY_INVALID',
      `Attachment '${filename}' contentBase64 is not valid base64.`
    )
  }

  const paddingBytes = normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0
  const estimatedBytes = Math.floor((normalized.length * 3) / 4) - paddingBytes
  if (estimatedBytes > MAIL_MAX_ATTACHMENT_BYTES) {
    throw new MailConnectorError(
      'MAIL_ATTACHMENT_TOO_LARGE',
      `Attachment '${filename}' exceeds the ${MAIL_MAX_ATTACHMENT_BYTES}-byte limit.`
    )
  }

  return Buffer.from(normalized, 'base64')
}

function assertNotAborted(signal: AbortSignal | undefined, operation: string): void {
  if (!signal?.aborted) {
    return
  }
  const reason = signal.reason
  const detail =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string' && reason.trim()
        ? reason.trim()
        : 'Operation was aborted.'
  throw new MailConnectorError(
    'MAIL_CONNECTION_FAILED',
    `Mail connector operation '${operation}' was aborted: ${detail}`,
    reason instanceof Error ? { cause: reason } : undefined
  )
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
