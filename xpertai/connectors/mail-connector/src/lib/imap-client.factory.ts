import { isIP } from 'node:net'
import { Injectable } from '@nestjs/common'
import { ImapFlow } from 'imapflow'
import {
  MAIL_CLIENT_INFO,
  MAIL_CONNECTION_TIMEOUT_MS,
  MAIL_GREETING_TIMEOUT_MS,
  MAIL_MAX_ATTACHMENT_BYTES,
  MAIL_SOCKET_TIMEOUT_MS
} from './constants.js'
import type { MailClientTimeouts, MailImapCredential } from './types.js'

@Injectable()
export class ImapClientFactory {
  create(
    credential: MailImapCredential,
    options?: {
      maxAttachmentBytes?: number
      timeouts?: MailClientTimeouts
    }
  ): ImapFlow {
    const maxAttachmentBytes = options?.maxAttachmentBytes ?? MAIL_MAX_ATTACHMENT_BYTES
    const maxLiteralSize = Math.ceil(maxAttachmentBytes * 1.45) + 2 * 1024 * 1024
    const maxResponseSize = maxLiteralSize + 4 * 1024 * 1024
    const connectionTimeout = options?.timeouts?.connectionTimeoutMs ?? MAIL_CONNECTION_TIMEOUT_MS
    const greetingTimeout = options?.timeouts?.greetingTimeoutMs ?? MAIL_GREETING_TIMEOUT_MS
    const socketTimeout = options?.timeouts?.socketTimeoutMs ?? MAIL_SOCKET_TIMEOUT_MS

    const securityOptions =
      credential.imapSecurity === 'tls'
        ? { secure: true }
        : credential.imapSecurity === 'starttls'
          ? { secure: false, doSTARTTLS: true }
          : { secure: false, doSTARTTLS: false }

    const servername = isIP(credential.imapHost) === 0 ? credential.imapHost : undefined

    const client = new ImapFlow({
      host: credential.imapHost,
      port: credential.imapPort,
      ...securityOptions,
      auth: {
        user: credential.username,
        pass: credential.password
      },
      tls: {
        rejectUnauthorized: !credential.allowSelfSignedCert,
        ...(servername ? { servername } : {})
      },
      clientInfo: MAIL_CLIENT_INFO,
      logger: false,
      disableAutoIdle: true,
      connectionTimeout,
      greetingTimeout,
      socketTimeout,
      maxLineLength: 1024 * 1024,
      maxLiteralSize,
      maxResponseSize
    })

    client.on('error', () => undefined)
    return client
  }
}
