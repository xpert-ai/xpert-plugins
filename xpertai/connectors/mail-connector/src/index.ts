import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import { z } from 'zod'
import { MAIL_CONNECTOR_ICON } from './lib/branding.js'
import { MailConnectorPluginModule } from './lib/mail-connector.module.js'

const moduleDir = dirname(fileURLToPath(import.meta.url))
const packageJson = JSON.parse(readFileSync(join(moduleDir, '../package.json'), 'utf8')) as {
  name: string
  version: string
  xpert: {
    plugin: {
      level: 'organization'
    }
  }
}

const plugin: XpertPlugin = {
  meta: {
    name: packageJson.name,
    version: packageJson.version,
    level: packageJson.xpert.plugin.level,
    category: 'middleware',
    icon: MAIL_CONNECTOR_ICON,
    displayName: 'Mail Connector (IMAP/SMTP)',
    description: 'Connect corporate or standard mailboxes through IMAP and SMTP.',
    keywords: ['mail', 'email', 'imap', 'smtp', 'connector'],
    author: 'XpertAI Team'
  },
  config: {
    schema: z.object({}),
    formSchema: {
      type: 'object',
      properties: {}
    }
  },
  permissions: [{ type: 'integration', service: 'mail', operations: ['read', 'write'] }],
  register(ctx) {
    ctx.logger.log('register Mail connector plugin')
    return {
      module: MailConnectorPluginModule,
      global: true
    }
  }
}

export default plugin
export { MailConnectorPluginModule } from './lib/mail-connector.module.js'
export { MailConnectorStrategy } from './lib/mail-connector.strategy.js'
export {
  MAIL_CONNECTOR_OPERATION_DESCRIPTORS,
  createMailOperationProvider
} from './lib/mail-operations.js'
export { MailRuntimeMiddleware } from './lib/mail-runtime.middleware.js'
export {
  MailProtocolService,
  type ListMailFoldersInput,
  type SearchEmailsInput,
  type SearchEmailsResult
} from './lib/mail-protocol.service.js'
export { ImapClientFactory } from './lib/imap-client.factory.js'
export { SmtpClientFactory, type MailSmtpTransport } from './lib/smtp-client.factory.js'
export { MailReferenceService, mailAccountFingerprint, type MailMessageReference, type MailSearchCursor } from './lib/mail-reference.service.js'
export { MailConfirmationStore, confirmationFingerprint } from './lib/confirmation-store.js'
export {
  parseMailConnectorCredential,
  parseImapCredential,
  normalizeMailSettings,
  parseBooleanFlag,
  parsePort,
  parseSecurityMode
} from './lib/credential.js'
export {
  MailConnectorError,
  isUncertainSmtpDelivery,
  normalizeMailProtocolError,
  normalizeMailSendError,
  type MailConnectorErrorCode,
  type MailProtocolErrorContext
} from './lib/errors.js'
export {
  decodeBodyBytes,
  decodeMimeText,
  decodeRfc2231ParamValue,
  inspectBodyStructure,
  normalizeCharsetLabel,
  resolveAttachmentFilename,
  resolveFolderRole,
  sanitizeEmailHtml,
  sanitizeFilename
} from './lib/mime-utils.js'
export {
  DEFAULT_ALLOW_SELF_SIGNED_CERT,
  DEFAULT_IMAP_PORT,
  DEFAULT_IMAP_SECURITY,
  DEFAULT_SMTP_PORT,
  DEFAULT_SMTP_SECURITY,
  MAIL_AUTH_METHOD_ID,
  MAIL_CONNECTOR_PROVIDER,
  MAIL_MAX_ATTACHMENT_BYTES,
  MAIL_MAX_DOWNLOAD_BYTES,
  MAIL_RUNTIME_MIDDLEWARE_NAME
} from './lib/constants.js'
export type {
  ConnectorOperationDescriptor,
  ConnectorOperationEffect,
  ConnectorOperationExecutionContext,
  ConnectorOperationProvider,
  DeterministicEmailAttachment,
  DownloadAttachmentBufferInput,
  DownloadAttachmentOperationOutput,
  DownloadedAttachmentBuffer,
  DownloadedWorkspaceAttachment,
  FetchIncrementalMessagesInput,
  FetchIncrementalMessagesResult,
  MailAddressDto,
  MailAttachmentDto,
  MailClientTimeouts,
  MailConnectorCredential,
  MailImapCredential,
  MailConnectorOperationName,
  MailDetailDto,
  MailFolderDto,
  MailFolderRole,
  MailIncrementalCursor,
  MailIncrementalMessageDto,
  MailOperationAttachmentInput,
  MailSecurityMode,
  MailSendAttachment,
  MailSendInput,
  MailSendReceipt,
  MailSummaryDto,
  SendDeterministicEmailInput,
  SendDeterministicEmailResult,
  SetMailFlagsOperationOutput,
  VerifyMailConnectionOutput
} from './lib/types.js'
