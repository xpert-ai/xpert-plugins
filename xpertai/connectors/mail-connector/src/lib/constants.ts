export const MAIL_CONNECTOR_PROVIDER = 'mail'
export const MAIL_AUTH_METHOD_ID = 'imap_smtp'
export const MAIL_RUNTIME_MIDDLEWARE_NAME = `ConnectorRuntime:${MAIL_CONNECTOR_PROVIDER}`

export const DEFAULT_IMAP_PORT = 993
export const DEFAULT_IMAP_SECURITY = 'tls' as const
export const DEFAULT_SMTP_PORT = 465
export const DEFAULT_SMTP_SECURITY = 'tls' as const
export const DEFAULT_ALLOW_SELF_SIGNED_CERT = false

export const MAIL_CONNECTION_TIMEOUT_MS = 15_000
export const MAIL_GREETING_TIMEOUT_MS = 15_000
export const MAIL_SOCKET_TIMEOUT_MS = 30_000
export const MAIL_LOGOUT_TIMEOUT_MS = 3_000

export const MAIL_MAX_FOLDER_COUNT = 200
export const MAIL_DEFAULT_SEARCH_LIMIT = 20
export const MAIL_MAX_SEARCH_LIMIT = 50
export const MAIL_MAX_SEARCH_MATCHES = 5_000
export const MAIL_SEARCH_FETCH_BATCH_SIZE = 100
export const MAIL_DEFAULT_INCREMENTAL_LIMIT = 50
export const MAIL_MAX_INCREMENTAL_LIMIT = 200

export const MAIL_MAX_BODY_BYTES = 1024 * 1024
export const MAIL_MAX_BODY_CHARS = 100_000
export const MAIL_MAX_HTML_CHARS = 200_000
export const MAIL_MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024
export const MAIL_MAX_REFERENCE_LENGTH = 4_608
export const MAIL_MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024
export const MAIL_MAX_TOTAL_ATTACHMENT_BYTES = 50 * 1024 * 1024
export const MAIL_MAX_ATTACHMENT_COUNT = 10

export const MAIL_CONFIRMATION_TTL_MS = 5 * 60 * 1_000
export const MAIL_MAX_CONFIRMATIONS = 5_000
export const MAIL_IDEMPOTENCY_TTL_MS = 30 * 60 * 1_000
export const MAIL_MAX_IDEMPOTENCY_ENTRIES = 5_000

export const MAIL_CLIENT_INFO = {
  name: 'XpertAI Mail Connector',
  version: '0.1.2',
  vendor: 'XpertAI'
} as const
