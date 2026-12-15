import type {
  ConnectorActionErrorFields,
  ConnectorActionErrorOutcome,
  ConnectorActionErrorReason
} from '@xpert-ai/plugin-sdk'
import type { MailSecurityMode } from './types.js'

export type MailConnectorErrorCode =
  | 'MAIL_CREDENTIAL_INVALID'
  | 'MAIL_AUTH_FAILED'
  | 'MAIL_TLS_MISMATCH'
  | 'MAIL_TLS_CERTIFICATE_ERROR'
  | 'MAIL_CONNECTION_TIMEOUT'
  | 'MAIL_CONNECTION_REFUSED'
  | 'MAIL_CONNECTION_FAILED'
  | 'MAIL_MESSAGE_NOT_FOUND'
  | 'MAIL_REFERENCE_INVALID'
  | 'MAIL_REFERENCE_STALE'
  | 'MAIL_QUERY_INVALID'
  | 'MAIL_ATTACHMENT_NOT_FOUND'
  | 'MAIL_ATTACHMENT_TOO_LARGE'
  | 'MAIL_SEND_REJECTED'
  | 'MAIL_RECIPIENT_REJECTED'
  | 'MAIL_DELIVERY_UNKNOWN'
  | 'MAIL_CONFIRMATION_INVALID'
  | 'MAIL_CONFIRMATION_EXPIRED'
  | 'MAIL_IDEMPOTENCY_CONFLICT'
  | 'MAIL_RUNTIME_UNAVAILABLE'

export type MailProtocolErrorContext = {
  protocol: 'imap' | 'smtp'
  host: string
  port: number
  security: MailSecurityMode
}

export class MailConnectorError extends Error implements ConnectorActionErrorFields {
  readonly reason: ConnectorActionErrorReason
  readonly outcomeCertainty: ConnectorActionErrorOutcome
  readonly retryable: boolean

  constructor(
    readonly code: MailConnectorErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(`[${code}] ${message}`, options)
    this.name = 'MailConnectorError'
    const classification = MAIL_ERROR_CLASSIFICATIONS[code]
    this.reason = classification.reason
    this.outcomeCertainty = classification.outcomeCertainty
    this.retryable = classification.retryable
  }
}

type MailErrorClassification = Pick<MailConnectorError, 'reason' | 'outcomeCertainty' | 'retryable'>

const MAIL_ERROR_CLASSIFICATIONS: Record<MailConnectorErrorCode, MailErrorClassification> = {
  MAIL_CREDENTIAL_INVALID: { reason: 'configuration', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_AUTH_FAILED: { reason: 'authentication', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_TLS_MISMATCH: { reason: 'configuration', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_TLS_CERTIFICATE_ERROR: { reason: 'configuration', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_CONNECTION_TIMEOUT: { reason: 'timeout', outcomeCertainty: 'unknown', retryable: true },
  MAIL_CONNECTION_REFUSED: { reason: 'unavailable', outcomeCertainty: 'unknown', retryable: true },
  MAIL_CONNECTION_FAILED: { reason: 'unavailable', outcomeCertainty: 'unknown', retryable: true },
  MAIL_MESSAGE_NOT_FOUND: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_REFERENCE_INVALID: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_REFERENCE_STALE: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_QUERY_INVALID: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_ATTACHMENT_NOT_FOUND: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_ATTACHMENT_TOO_LARGE: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_SEND_REJECTED: { reason: 'rejected', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_RECIPIENT_REJECTED: { reason: 'rejected', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_DELIVERY_UNKNOWN: { reason: 'operation_failed', outcomeCertainty: 'unknown', retryable: false },
  MAIL_CONFIRMATION_INVALID: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_CONFIRMATION_EXPIRED: { reason: 'invalid_input', outcomeCertainty: 'not_applied', retryable: false },
  MAIL_IDEMPOTENCY_CONFLICT: { reason: 'operation_failed', outcomeCertainty: 'unknown', retryable: false },
  MAIL_RUNTIME_UNAVAILABLE: { reason: 'unavailable', outcomeCertainty: 'unknown', retryable: true }
}

export function normalizeMailProtocolError(
  error: unknown,
  context: MailProtocolErrorContext
): MailConnectorError {
  if (error instanceof MailConnectorError) {
    return error
  }

  const serviceLabel = context.protocol === 'imap' ? 'IMAP 收件服务' : 'SMTP 发件服务'
  const code = readErrorString(error, 'code').toUpperCase()
  const responseCode = readErrorNumber(error, 'responseCode')
  const responseStatus = readErrorString(error, 'responseStatus').toUpperCase()
  const responseText = readErrorString(error, 'responseText').toUpperCase()
  const response = readErrorString(error, 'response').toUpperCase()
  const command = readErrorString(error, 'command').toUpperCase()
  const message = (error instanceof Error ? error.message : String(error ?? '')).toUpperCase()

  if (isAuthFailure({ code, responseCode, responseStatus, responseText, response, command, message })) {
    const detail = responseCode ? ` (SMTP ${responseCode})` : ''
    return new MailConnectorError('MAIL_AUTH_FAILED', `${serviceLabel}认证失败${detail}，请检查账号和授权码。`)
  }
  if (isCertificateFailure(code, message)) {
    return new MailConnectorError('MAIL_TLS_CERTIFICATE_ERROR', `${serviceLabel} TLS 证书校验失败，请检查证书链与域名。`)
  }
  if (isTimeoutFailure(code, message)) {
    return new MailConnectorError('MAIL_CONNECTION_TIMEOUT', `${serviceLabel}连接或响应超时。`)
  }
  if (isTlsMismatch(code, message)) {
    return new MailConnectorError('MAIL_TLS_MISMATCH', `${serviceLabel}握手失败，请检查 tls 或 starttls 加密方式。`)
  }
  if (isConnectionRefusedOrDns(code, message)) {
    return new MailConnectorError('MAIL_CONNECTION_REFUSED', `${serviceLabel}无法连通，请检查网络和服务配置。`)
  }
  return new MailConnectorError('MAIL_CONNECTION_FAILED', `${serviceLabel}连接失败。`)
}

export function normalizeMailSendError(
  error: unknown,
  context: MailProtocolErrorContext
): MailConnectorError {
  if (error instanceof MailConnectorError) {
    return error
  }

  const normalized = normalizeMailProtocolError(error, context)
  if (normalized.code !== 'MAIL_CONNECTION_FAILED') return normalized

  const code = readErrorString(error, 'code').toUpperCase()
  const responseCode = readErrorNumber(error, 'responseCode')
  if (code === 'EENVELOPE' || code === 'EMESSAGE' || (responseCode !== undefined && responseCode >= 400)) {
    if (readErrorString(error, 'command').toUpperCase() === 'RCPT TO') {
      return new MailConnectorError('MAIL_RECIPIENT_REJECTED', 'SMTP 发件服务拒绝了收件人。')
    }
    return new MailConnectorError('MAIL_SEND_REJECTED', 'SMTP 发件服务拒绝了邮件。')
  }

  return normalized
}

export function isUncertainSmtpDelivery(error: unknown): boolean {
  const command = readErrorString(error, 'command').toUpperCase()
  const code = readErrorString(error, 'code').toUpperCase()
  const responseCode = readErrorNumber(error, 'responseCode')
  if (responseCode !== undefined && responseCode >= 400) return false
  if (command === 'DATA') return code === 'ETIMEDOUT' || code === 'ECONNECTION' || code === 'ESOCKET'
  // Nodemailer reports socket loss as CONN even while waiting for the final DATA acknowledgement.
  const syscall = readErrorString(error, 'syscall')
  if (command !== 'CONN' || syscall === 'connect') return false
  return code === 'ECONNECTION' || code === 'ETIMEDOUT' ||
    (code === 'ESOCKET' && (syscall === 'read' || syscall === 'write'))
}

function isAuthFailure(input: {
  code: string
  responseCode?: number
  responseStatus: string
  responseText: string
  response: string
  command: string
  message: string
}): boolean {
  return (
    input.code === 'EAUTH' ||
    input.code === 'AUTHENTICATIONFAILED' ||
    input.responseCode === 535 ||
    input.responseCode === 534 ||
    input.responseCode === 530 ||
    /^535\b/.test(input.response) ||
    input.response.includes('AUTHENTICATIONFAILED') ||
    input.responseText.includes('AUTHENTICATIONFAILED') ||
    input.responseText.includes('AUTHENTICATION FAILED') ||
    input.responseText.includes('INVALID CREDENTIALS') ||
    input.message.includes('AUTHENTICATION FAILED') ||
    input.message.includes('AUTHENTICATIONFAILED') ||
    input.message.includes('INVALID CREDENTIALS') ||
    input.message.includes('LOGIN FAILED') ||
    (input.responseStatus === 'NO' && (input.command === 'LOGIN' || input.command === 'AUTHENTICATE'))
  )
}

function isCertificateFailure(code: string, message: string): boolean {
  return (
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    code === 'UNABLE_TO_GET_ISSUER_CERT' ||
    code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' ||
    code === 'CERT_HAS_EXPIRED' ||
    code === 'CERT_NOT_YET_VALID' ||
    code === 'ERR_TLS_CERT_ALTNAME_INVALID' ||
    message.includes('SELF-SIGNED CERTIFICATE') ||
    message.includes('SELF SIGNED CERTIFICATE') ||
    message.includes('UNABLE TO VERIFY THE FIRST CERTIFICATE') ||
    message.includes('CERT_ALTNAME_INVALID')
  )
}

function isTlsMismatch(code: string, message: string): boolean {
  if (
    code === 'ERR_SSL_WRONG_VERSION_NUMBER' ||
    code === 'WRONG_VERSION_NUMBER' ||
    code === 'ERR_SSL_PACKET_LENGTH_TOO_LONG' ||
    code === 'ERR_SSL_UNKNOWN_PROTOCOL' ||
    code === 'EPROTO' ||
    code === 'CLOSEDAFTERCONNECTTEXT' ||
    code === 'CLOSEDAFTERCONNECTTLS'
  ) {
    return true
  }
  if (
    message.includes('WRONG VERSION NUMBER') ||
    message.includes('GREETING NEVER RECEIVED') ||
    message.includes('FAILED TO RECEIVE GREETING') ||
    message.includes('PACKET LENGTH TOO LONG') ||
    message.includes('UNKNOWN PROTOCOL') ||
    message.includes('TLSV1 ALERT') ||
    message.includes('SERVER DOES NOT SUPPORT STARTTLS') ||
    message.includes('STARTTLS NOT SUPPORTED')
  ) {
    return true
  }
  return false
}

function isTimeoutFailure(code: string, message: string): boolean {
  return (
    code === 'CONNECT_TIMEOUT' ||
    code === 'ETIMEDOUT' ||
    code === 'ESOCKETTIMEDOUT' ||
    message.includes('TIMEOUT') ||
    message.includes('TIMED OUT')
  )
}

function isConnectionRefusedOrDns(code: string, message: string): boolean {
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ECONNRESET' ||
    message.includes('ECONNREFUSED') ||
    message.includes('ENOTFOUND')
  )
}

function readErrorString(error: unknown, key: string): string {
  if (!isRecord(error)) {
    return ''
  }
  const value = error[key]
  return typeof value === 'string' ? value : ''
}

function readErrorNumber(error: unknown, key: string): number | undefined {
  if (!isRecord(error)) {
    return undefined
  }
  const value = error[key]
  return typeof value === 'number' ? value : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
