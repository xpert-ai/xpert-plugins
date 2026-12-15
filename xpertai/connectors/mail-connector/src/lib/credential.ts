import {
  DEFAULT_ALLOW_SELF_SIGNED_CERT,
  DEFAULT_IMAP_PORT,
  DEFAULT_IMAP_SECURITY,
  DEFAULT_SMTP_PORT,
  DEFAULT_SMTP_SECURITY
} from './constants.js'
import { MailConnectorError } from './errors.js'
import type { MailConnectorCredential, MailImapCredential, MailSecurityMode } from './types.js'

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"\r\n]+@[^\s@<>()[\]\\,;:"\r\n]+\.[^\s@<>()[\]\\,;:"\r\n]+$/
const HOST_INVALID_PATTERN = /[\s/:?#@\r\n]/

type Values = Record<string, unknown>

function imapSettings(raw: Values | undefined): Omit<MailImapCredential, 'password'> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', 'Mail connector credential payload must be an object.')
  }
  const email = parseEmail(raw.email)
  return {
    email,
    username: parseOptionalString(raw.username, 'username') ?? email,
    imapHost: parseHost(raw.imapHost, 'imapHost'),
    imapPort: parsePort(raw.imapPort, DEFAULT_IMAP_PORT, 'imapPort'),
    imapSecurity: parseSecurityMode(raw.imapSecurity, DEFAULT_IMAP_SECURITY, 'imapSecurity'),
    allowSelfSignedCert: parseBooleanFlag(raw.allowSelfSignedCert, DEFAULT_ALLOW_SELF_SIGNED_CERT, 'allowSelfSignedCert')
  }
}

export function parseImapCredential(raw: Values | undefined): MailImapCredential {
  return { ...imapSettings(raw), password: parseRequiredPassword(raw.password) }
}

export function normalizeMailSettings(raw: Values | undefined): Omit<MailConnectorCredential, 'password'> {
  const settings = imapSettings(raw)
  const senderName = parseOptionalHeaderText(raw.senderName, 'senderName')
  return {
    ...settings,
    ...(senderName ? { senderName } : {}),
    smtpHost: parseHost(raw.smtpHost, 'smtpHost'),
    smtpPort: parsePort(raw.smtpPort, DEFAULT_SMTP_PORT, 'smtpPort'),
    smtpSecurity: parseSecurityMode(raw.smtpSecurity, DEFAULT_SMTP_SECURITY, 'smtpSecurity')
  }
}

export function parseMailConnectorCredential(raw: Values | undefined): MailConnectorCredential {
  return { ...normalizeMailSettings(raw), password: parseRequiredPassword(raw.password) }
}

export function parseSecurityMode(
  value: unknown,
  defaultValue: MailSecurityMode,
  fieldName: string
): MailSecurityMode {
  if (value === undefined || value === null) {
    return defaultValue
  }
  if (typeof value !== 'string') {
    throw new MailConnectorError(
      'MAIL_CREDENTIAL_INVALID',
      `${fieldName} must be one of: tls, starttls, none.`
    )
  }
  const normalized = value.trim().toLowerCase()
  if (!normalized) {
    return defaultValue
  }
  if (normalized === 'tls' || normalized === 'ssl' || normalized === 'implicit' || normalized === 'imaps' || normalized === 'smtps') {
    return 'tls'
  }
  if (normalized === 'starttls') {
    return 'starttls'
  }
  if (normalized === 'none' || normalized === 'plain' || normalized === 'plaintext') {
    return 'none'
  }
  throw new MailConnectorError(
    'MAIL_CREDENTIAL_INVALID',
    `Unsupported ${fieldName} '${value.trim()}'. Expected tls, starttls, or none.`
  )
}

export function parseBooleanFlag(value: unknown, defaultValue: boolean, fieldName: string): boolean {
  if (value === undefined || value === null) {
    return defaultValue
  }
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    if (value === 1) return true
    if (value === 0) return false
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (!normalized || normalized === 'false' || normalized === '0' || normalized === 'no') {
      return false
    }
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
      return true
    }
  }
  throw new MailConnectorError(
    'MAIL_CREDENTIAL_INVALID',
    `${fieldName} must be a boolean value (true/false/1/0/yes/no).`
  )
}

export function parsePort(value: unknown, defaultValue: number, fieldName: string): number {
  if (value === undefined || value === null) {
    return defaultValue
  }
  if (typeof value === 'string' && !value.trim()) {
    return defaultValue
  }
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : Number.NaN
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new MailConnectorError(
      'MAIL_CREDENTIAL_INVALID',
      `${fieldName} must be an integer port between 1 and 65535.`
    )
  }
  return parsed
}

function parseEmail(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', 'email is required.')
  }
  const normalized = value.trim().toLowerCase()
  if (normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', `email '${value.trim()}' is not a valid email address.`)
  }
  return normalized
}

function parseRequiredPassword(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', 'password is required.')
  }
  return value
}

function parseOptionalString(value: unknown, fieldName: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', `${fieldName} must be a string.`)
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return undefined
  }
  if (/[\r\n]/.test(trimmed)) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', `${fieldName} cannot contain line breaks.`)
  }
  return trimmed
}

function parseOptionalHeaderText(value: unknown, fieldName: string): string | undefined {
  const parsed = parseOptionalString(value, fieldName)
  if (parsed && parsed.length > 200) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', `${fieldName} must be at most 200 characters.`)
  }
  return parsed
}

function parseHost(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', `${fieldName} is required.`)
  }
  const host = value.trim().toLowerCase()
  const isBracketedIpv6 = /^\[[0-9a-fA-F:]+\]$/.test(host)
  const isRawIpv6 = /^[0-9a-fA-F:]+$/.test(host) && host.includes(':')
  if (isBracketedIpv6) {
    return host.slice(1, -1)
  }
  if (isRawIpv6) {
    return host
  }
  if (host.length > 255 || HOST_INVALID_PATTERN.test(host)) {
    throw new MailConnectorError(
      'MAIL_CREDENTIAL_INVALID',
      `${fieldName} '${host}' must be a valid hostname or IP address without protocol scheme or port.`
    )
  }
  return host
}
