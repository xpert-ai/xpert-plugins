import type { WorkspaceFileLocator, WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'

export type ConnectorOperationEffect = 'read' | 'write' | 'external_send'

export interface ConnectorOperationDescriptor {
  name: string
  effect: ConnectorOperationEffect
  description?: { en_US: string; zh_Hans: string } | string
}

export interface ConnectorOperationExecutionContext {
  scope: { tenantId: string; organizationId: string | null }
  bindingId: string
  provider: string
  authMethodId: string
  credentials: Record<string, unknown>
  signal?: AbortSignal
}

export interface ConnectorOperationProvider {
  list(): ConnectorOperationDescriptor[]
  invoke(
    operation: string,
    input: Record<string, unknown>,
    context: ConnectorOperationExecutionContext
  ): Promise<unknown>
}

export type MailConnectorOperationName =
  | 'verifyConnection'
  | 'listFolders'
  | 'searchEmails'
  | 'getEmail'
  | 'getMessage'
  | 'fetchIncrementalMessages'
  | 'downloadAttachment'
  | 'setFlags'
  | 'sendEmail'

export type VerifyMailConnectionOutput = {
  ok: true
  email: string
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
}

export type DownloadAttachmentOperationOutput = {
  buffer?: Buffer
  contentBase64: string
  filename: string
  mimeType: string
  sizeBytes: number
  sha256: string
  isInline: boolean
  contentId?: string
}

export type SetMailFlagsOperationOutput = {
  messageRef: string
  status: 'updated'
  read?: boolean
  starred?: boolean
}

export type MailOperationAttachmentInput = {
  filename: string
  content?: Buffer | Uint8Array
  contentBase64?: string
  contentType?: string
}

export type MailSecurityMode = 'tls' | 'starttls' | 'none'

export type MailImapCredential = {
  email: string
  username: string
  password: string
  imapHost: string
  imapPort: number
  imapSecurity: MailSecurityMode
  allowSelfSignedCert: boolean
}

export type MailConnectorCredential = MailImapCredential & {
  senderName?: string
  smtpHost: string
  smtpPort: number
  smtpSecurity: MailSecurityMode
}

export type MailClientTimeouts = {
  connectionTimeoutMs?: number
  greetingTimeoutMs?: number
  socketTimeoutMs?: number
}

export type MailFolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'flagged' | 'all'

export type MailFolderDto = {
  path: string
  name: string
  role?: MailFolderRole
  specialUse?: string
  subscribed: boolean
  selectable: boolean
  messageCount?: number
  unreadCount?: number
  uidValidity?: number
}

export type MailAddressDto = {
  name?: string
  address: string
}

export type MailAttachmentDto = {
  attachmentId: string
  filename: string
  mimeType: string
  sizeBytes?: number
  encodedSizeBytes?: number
  estimatedDecodedSizeBytes?: number
  transferEncoding?: string
  originalFilename?: string
  generatedFilename?: true
  isInline: boolean
  contentId?: string
}

export type MailSummaryDto = {
  messageRef: string
  messageId?: string
  uid: number
  uidValidity: number
  subject: string
  from: MailAddressDto[]
  to: MailAddressDto[]
  replyTo: MailAddressDto[]
  date?: string
  receivedAt?: string
  size?: number
  flags: string[]
  read: boolean
  starred: boolean
  hasAttachments: boolean
  attachmentCount: number
  attachments: MailAttachmentDto[]
}

export type MailDetailDto = MailSummaryDto & {
  cc: MailAddressDto[]
  inReplyTo?: string
  references: string[]
  text: string
  html?: string
  truncated: boolean
}

export type MailIncrementalCursor = {
  uidValidity?: number
  lastSeenUid?: number
}

export type MailIncrementalMessageDto = MailSummaryDto

export type FetchIncrementalMessagesInput = {
  credential: MailImapCredential
  folder?: string
  since?: string
  cursor?: MailIncrementalCursor
  limit?: number
  onlyWithAttachments?: boolean
}

export type FetchIncrementalMessagesResult = {
  email: string
  accountFingerprint: string
  folder: string
  uidValidity: number
  uidValidityReset: boolean
  items: MailIncrementalMessageDto[]
  totalCandidateCount: number
  scannedCandidateCount: number
  remainingCandidateCount: number
  hasMore: boolean
  cursor: {
    uidValidity: number
    lastSeenUid: number
  }
}

export type DownloadAttachmentBufferInput = {
  credential: MailImapCredential
  folder: string
  accountFingerprint?: string
  uidValidity?: number
  uid: number
  attachmentId: string
  maxBytes?: number
}

export type DownloadedAttachmentBuffer = {
  buffer: Buffer
  filename: string
  mimeType: string
  sizeBytes: number
  sha256: string
  isInline: boolean
  contentId?: string
}

export type DownloadedWorkspaceAttachment = {
  name: string
  filename: string
  filePath: string
  workspacePath: string
  fileRef: WorkspacePortableFileReference
  mimeType: string
  sizeBytes: number
  sha256: string
  isInline: boolean
  contentId?: string
}

export type DeterministicEmailAttachment = {
  filename: string
  content: Buffer
  contentType?: string
}

export type SendDeterministicEmailInput = {
  credential: MailConnectorCredential
  to: string[]
  cc?: string[]
  bcc?: string[]
  replyTo?: string | string[]
  subject: string
  text?: string
  html?: string
  inReplyTo?: string
  references?: string[]
  messageId?: string
  attachments?: DeterministicEmailAttachment[]
}

export type SendDeterministicEmailResult = {
  messageId: string
  accepted: string[]
  rejected: string[]
  response: string
}

export type MailSendAttachment = {
  locator: WorkspaceFileLocator
  filename?: string
}

export type MailSendInput = {
  operationId: string
  to: string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  text?: string
  html?: string
  attachments?: MailSendAttachment[]
  inReplyTo?: string
  references?: string[]
}

export type MailSendReceipt = {
  operationId: string
  messageId: string
  deliveryState: 'accepted' | 'unknown'
  accepted: string[]
  rejected: string[]
  response?: string
}
