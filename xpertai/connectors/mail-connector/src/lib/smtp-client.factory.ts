import { isIP } from 'node:net'
import { Injectable } from '@nestjs/common'
import * as nodemailer from 'nodemailer'
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js'
import {
  MAIL_CONNECTION_TIMEOUT_MS,
  MAIL_GREETING_TIMEOUT_MS,
  MAIL_SOCKET_TIMEOUT_MS
} from './constants.js'
import type { MailClientTimeouts, MailConnectorCredential } from './types.js'

export type MailSmtpTransport = nodemailer.Transporter<SMTPTransport.SentMessageInfo, SMTPTransport.Options>

@Injectable()
export class SmtpClientFactory {
  create(credential: MailConnectorCredential, timeouts?: MailClientTimeouts): MailSmtpTransport {
    const connectionTimeout = timeouts?.connectionTimeoutMs ?? MAIL_CONNECTION_TIMEOUT_MS
    const greetingTimeout = timeouts?.greetingTimeoutMs ?? MAIL_GREETING_TIMEOUT_MS
    const socketTimeout = timeouts?.socketTimeoutMs ?? MAIL_SOCKET_TIMEOUT_MS

    const securityOptions =
      credential.smtpSecurity === 'tls'
        ? { secure: true }
        : credential.smtpSecurity === 'starttls'
          ? { secure: false, requireTLS: true }
          : { secure: false, ignoreTLS: true }

    const servername = isIP(credential.smtpHost) === 0 ? credential.smtpHost : undefined

    return nodemailer.createTransport({
      host: credential.smtpHost,
      port: credential.smtpPort,
      ...securityOptions,
      auth: {
        user: credential.username,
        pass: credential.password
      },
      tls: {
        rejectUnauthorized: !credential.allowSelfSignedCert,
        ...(servername ? { servername } : {})
      },
      connectionTimeout,
      greetingTimeout,
      socketTimeout,
      logger: false,
      debug: false,
      disableFileAccess: true,
      disableUrlAccess: true
    })
  }
}
