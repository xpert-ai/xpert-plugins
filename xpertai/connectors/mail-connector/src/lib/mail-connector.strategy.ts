import { isDeepStrictEqual } from 'node:util'
import { createCredentialDriver } from '@xpert-ai/connector-runtime'
import { Injectable } from '@nestjs/common'
import {
  ConnectorStrategyKey,
  type ConnectorActionProvider,
  type ConnectorConnectInput,
  type ConnectorConnectResult,
  type ConnectorCredential,
  type ConnectorMultiAuthDefinition,
  type ConnectorMultiAuthStrategy,
  type ConnectorRuntimeCredentialResolveInput
} from '@xpert-ai/plugin-sdk'
import en from '../locales/en.json' with { type: 'json' }
import zh from '../locales/zh-Hans.json' with { type: 'json' }
import { MAIL_CONNECTOR_ICON } from './branding.js'
import {
  DEFAULT_ALLOW_SELF_SIGNED_CERT,
  DEFAULT_IMAP_PORT,
  DEFAULT_IMAP_SECURITY,
  DEFAULT_SMTP_PORT,
  DEFAULT_SMTP_SECURITY,
  MAIL_AUTH_METHOD_ID,
  MAIL_CONNECTOR_PROVIDER,
  MAIL_RUNTIME_MIDDLEWARE_NAME
} from './constants.js'
import { normalizeMailSettings, parseImapCredential, parseMailConnectorCredential } from './credential.js'
import { MailConnectorError } from './errors.js'
import { createMailActions } from './mail-actions.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { MailReferenceService } from './mail-reference.service.js'

function localizedPlaceholder(key: keyof typeof en) {
  return { en_US: en[key], zh_Hans: zh[key] }
}

@Injectable()
@ConnectorStrategyKey(MAIL_CONNECTOR_PROVIDER)
export class MailConnectorStrategy implements ConnectorMultiAuthStrategy {
  readonly actions: ConnectorActionProvider

  constructor(
    private readonly mailService: MailProtocolService = new MailProtocolService(),
    private readonly references: MailReferenceService = new MailReferenceService()
  ) {
    this.actions = createMailActions(this.mailService, this.references)
  }

  readonly definition: ConnectorMultiAuthDefinition = {
    provider: MAIL_CONNECTOR_PROVIDER,
    label: {
      en_US: 'Email (IMAP/SMTP)',
      zh_Hans: '通用邮箱（IMAP/SMTP）'
    },
    description: {
      en_US: 'Connect any corporate or standard mailbox using custom IMAP and SMTP server settings.',
      zh_Hans: '使用标准 IMAP 和 SMTP 服务器配置连接企业邮箱或任意标准邮箱。'
    },
    icon: MAIL_CONNECTOR_ICON,
    authorizationModes: ['shared'],
    authMethods: [
      {
        id: MAIL_AUTH_METHOD_ID,
        type: 'api_key',
        label: {
          en_US: 'IMAP / SMTP credentials',
          zh_Hans: 'IMAP / SMTP 邮箱账号'
        },
        credentials: {
          fields: [
            {
              name: 'email',
              label: { en_US: 'Email address', zh_Hans: '邮箱地址' },
              type: 'text',
              required: true,
              placeholder: localizedPlaceholder('email.placeholder'),
              description: {
                en_US: 'Mailbox address used as the default sender and login account.',
                zh_Hans: '用于默认发件人和登录账号的完整邮箱地址。'
              }
            },
            {
              name: 'username',
              label: { en_US: 'Login username (optional)', zh_Hans: '登录用户名（选填）' },
              type: 'text',
              required: false,
              placeholder: { en_US: 'Leave empty to use email address', zh_Hans: '留空则默认使用邮箱地址' },
              description: {
                en_US: 'Optional IMAP/SMTP authentication username when different from the email address.',
                zh_Hans: '当 IMAP/SMTP 认证用户名与邮箱地址不同时填写，留空自动使用邮箱地址。'
              }
            },
            {
              name: 'password',
              label: { en_US: 'Password or authorization code', zh_Hans: '密码或客户端授权码' },
              type: 'password',
              required: true,
              secret: true,
              placeholder: { en_US: 'Mailbox password or client auth code', zh_Hans: '邮箱密码或客户端授权码' },
              description: {
                en_US: 'Stored encrypted in the platform vault and verified against both IMAP and SMTP.',
                zh_Hans: '由平台加密保存，并在连接时同时校验 IMAP 收件与 SMTP 发件登录。'
              }
            },
            {
              name: 'senderName',
              label: { en_US: 'Sender display name (optional)', zh_Hans: '发件人显示名称（选填）' },
              type: 'text',
              required: false,
              placeholder: localizedPlaceholder('senderName.placeholder'),
              description: {
                en_US: 'Optional display name shown to email recipients.',
                zh_Hans: '发件时向收件人展示的发件人名称，选填。'
              }
            },
            {
              name: 'imapHost',
              label: { en_US: 'IMAP host', zh_Hans: 'IMAP 收件服务器' },
              type: 'text',
              required: true,
              placeholder: { en_US: 'imap.company.com', zh_Hans: 'imap.company.com' },
              description: {
                en_US: 'Hostname or IP address of the IMAP server (without protocol or port).',
                zh_Hans: 'IMAP 服务器域名或 IP 地址（不要包含协议前缀或端口）。'
              }
            },
            {
              name: 'imapPort',
              label: { en_US: 'IMAP port', zh_Hans: 'IMAP 端口' },
              type: 'text',
              required: false,
              placeholder: { en_US: '993', zh_Hans: '993' },
              description: {
                en_US: 'Usually 993 for implicit TLS/SSL or 143 for STARTTLS. Defaults to 993.',
                zh_Hans: '隐式 SSL/TLS 通常为 993，STARTTLS 通常为 143，默认 993。'
              }
            },
            {
              name: 'imapSecurity',
              label: { en_US: 'IMAP encryption', zh_Hans: 'IMAP 加密方式' },
              type: 'text',
              required: false,
              placeholder: { en_US: 'tls / starttls / none', zh_Hans: 'tls / starttls / none' },
              description: {
                en_US: 'Supported values: tls (implicit SSL, port 993), starttls (port 143), or none. Defaults to tls.',
                zh_Hans: '可选 tls（隐式 SSL，常配 993）、starttls（常配 143）或 none，默认 tls。'
              }
            },
            {
              name: 'smtpHost',
              label: { en_US: 'SMTP host', zh_Hans: 'SMTP 发件服务器' },
              type: 'text',
              required: true,
              placeholder: { en_US: 'smtp.company.com', zh_Hans: 'smtp.company.com' },
              description: {
                en_US: 'Hostname or IP address of the SMTP server (without protocol or port).',
                zh_Hans: 'SMTP 服务器域名或 IP 地址（不要包含协议前缀或端口）。'
              }
            },
            {
              name: 'smtpPort',
              label: { en_US: 'SMTP port', zh_Hans: 'SMTP 端口' },
              type: 'text',
              required: false,
              placeholder: { en_US: '465', zh_Hans: '465' },
              description: {
                en_US: 'Usually 465 for implicit TLS/SSL or 587 for STARTTLS. Defaults to 465.',
                zh_Hans: '隐式 SSL/TLS 通常为 465，STARTTLS 通常为 587，默认 465。'
              }
            },
            {
              name: 'smtpSecurity',
              label: { en_US: 'SMTP encryption', zh_Hans: 'SMTP 加密方式' },
              type: 'text',
              required: false,
              placeholder: { en_US: 'tls / starttls / none', zh_Hans: 'tls / starttls / none' },
              description: {
                en_US: 'Supported values: tls (implicit SSL, port 465), starttls (port 587), or none. Defaults to tls.',
                zh_Hans: '可选 tls（隐式 SSL，常配 465）、starttls（常配 587）或 none，默认 tls。'
              }
            },
            {
              name: 'allowSelfSignedCert',
              label: { en_US: 'Allow self-signed TLS certificate', zh_Hans: '允许自签名 TLS 证书（选填）' },
              type: 'text',
              required: false,
              placeholder: { en_US: 'false', zh_Hans: 'false' },
              description: {
                en_US: 'Set true only for internal mail servers using private or self-signed certificates. Defaults to false.',
                zh_Hans: '仅内网自建邮箱使用自签名或私有 CA 证书时填 true，默认 false。'
              }
            }
          ],
          defaultValues: {
            imapPort: String(DEFAULT_IMAP_PORT),
            imapSecurity: DEFAULT_IMAP_SECURITY,
            smtpPort: String(DEFAULT_SMTP_PORT),
            smtpSecurity: DEFAULT_SMTP_SECURITY,
            allowSelfSignedCert: String(DEFAULT_ALLOW_SELF_SIGNED_CERT)
          }
        }
      }
    ],
    permissions: [
      {
        key: 'mail.mailbox_access',
        label: {
          en_US: 'Read and send email via IMAP/SMTP',
          zh_Hans: '通过 IMAP/SMTP 读取和发送邮件'
        },
        description: {
          en_US: 'Mailbox credentials are encrypted by the platform and resolved only during authorized runtime calls.',
          zh_Hans: '邮箱凭据由平台加密保管，仅在已授权的运行时调用期间解析。'
        },
        identity: 'user',
        scopes: ['mail.read', 'mail.write'],
        credential: 'api_key',
        storage: 'platform_vault',
        required: true
      }
    ]
  }

  private get driver() {
    return createCredentialDriver({
      kind: 'mail_protocol',
      authMethodId: MAIL_AUTH_METHOD_ID,
      assertAuthMethod,
      parse: (values) => parseMailConnectorCredential(values),
      verify: (credential) => this.mailService.verifyCredential(credential),
      scopes: ['mail.read', 'mail.write'],
      profile: (credential) => ({
        email: credential.email,
        name: credential.senderName || credential.email,
        imapHost: credential.imapHost,
        smtpHost: credential.smtpHost,
        runtimeMiddleware: MAIL_RUNTIME_MIDDLEWARE_NAME
      })
    })
  }

  async connect(input: ConnectorConnectInput, previous?: ConnectorCredential): Promise<ConnectorConnectResult> {
    const submitted = input.values
    const password = submitted?.password
    if (!previous || (password != null && (typeof password !== 'string' || password.trim()))) {
      return this.driver.connect(input)
    }

    assertAuthMethod(input.authMethodId)
    const saved = normalizeMailSettings(previous.data)
    const settings = normalizeMailSettings({ ...saved, ...submitted })
    const known = new Set([...Object.keys(saved), 'senderName', 'password'])
    if (Object.keys(submitted ?? {}).some((key) => !known.has(key)) || !isDeepStrictEqual(settings, saved)) {
      throw new MailConnectorError('MAIL_CREDENTIAL_INVALID', 'Connection settings changed. Re-enter the password.')
    }
    return this.driver.connect({ ...input, values: { ...settings, password: previous.data.password } })
  }

  resolveRuntimeCredential(input: ConnectorRuntimeCredentialResolveInput) {
    assertAuthMethod(input.authMethodId)
    const data = input.credential?.data
    const imap = parseImapCredential(data)
    const { smtpHost, smtpPort, smtpSecurity, senderName } = data
    return { ...imap, smtpHost, smtpPort, smtpSecurity, ...(senderName !== undefined ? { senderName } : {}) }
  }
}

function assertAuthMethod(authMethodId: string): void {
  if (authMethodId !== MAIL_AUTH_METHOD_ID) {
    throw new MailConnectorError('MAIL_AUTH_FAILED', `Unsupported Mail connector authentication method '${authMethodId}'.`)
  }
}
