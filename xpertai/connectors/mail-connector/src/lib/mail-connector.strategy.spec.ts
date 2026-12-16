import { assertConnectorDefinition } from '@xpert-ai/plugin-sdk/connector'
import { MAIL_AUTH_METHOD_ID, MAIL_CONNECTOR_PROVIDER, MAIL_RUNTIME_MIDDLEWARE_NAME } from './constants.js'
import { MailConnectorStrategy } from './mail-connector.strategy.js'
import type { MailProtocolService } from './mail-protocol.service.js'

describe('MailConnectorStrategy', () => {
  const verifyCredential = jest.fn<Promise<void>, [unknown]>()
  const mailService = { verifyCredential } as unknown as MailProtocolService
  const strategy = new MailConnectorStrategy(mailService)

  beforeEach(() => {
    verifyCredential.mockReset()
  })

  it('exposes a valid shared connector definition compatible with Xpert frontend credential inputs', () => {
    expect(() => assertConnectorDefinition(strategy.definition)).not.toThrow()
    expect(strategy.definition.provider).toBe(MAIL_CONNECTOR_PROVIDER)
    expect(strategy.definition.authorizationModes).toEqual(['shared'])
    expect(strategy.definition.authMethods).toHaveLength(1)

    const method = strategy.definition.authMethods[0]
    expect(method.id).toBe(MAIL_AUTH_METHOD_ID)
    expect(method.type).toBe('api_key')
    if (method.type !== 'api_key') {
      throw new Error('Expected api_key auth method')
    }

    const fields = method.credentials.fields ?? []
    expect(fields.map((field) => field.name)).toEqual([
      'email',
      'username',
      'password',
      'senderName',
      'imapHost',
      'imapPort',
      'imapSecurity',
      'smtpHost',
      'smtpPort',
      'smtpSecurity',
      'allowSelfSignedCert'
    ])
    for (const field of fields) {
      expect(['text', 'password']).toContain(field.type)
    }
    expect(fields.find((field) => field.name === 'email')?.placeholder).toEqual({
      en_US: 'ops@example.com',
      zh_Hans: 'ops@example.com'
    })
    expect(fields.find((field) => field.name === 'senderName')?.placeholder).toEqual({
      en_US: 'Operations Mail',
      zh_Hans: '企业通知邮箱'
    })
    const passwordField = fields.find((field) => field.name === 'password')
    expect(passwordField?.type).toBe('password')
    expect(passwordField?.secret).toBe(true)
    expect(method.credentials.defaultValues).toEqual({
      imapPort: '993',
      imapSecurity: 'tls',
      smtpPort: '465',
      smtpSecurity: 'tls',
      allowSelfSignedCert: 'false'
    })
    expect(method.credentials.defaultValues?.password).toBeUndefined()
  })

  it('verifies credentials before activating and preserves every custom field on resolveRuntimeCredential', async () => {
    verifyCredential.mockResolvedValueOnce(undefined)
    const connected = await strategy.connect({
      authMethodId: MAIL_AUTH_METHOD_ID,
      state: 'state-1',
      redirectUri: 'https://host.example/callback',
      values: {
        email: 'ops@company.com',
        username: 'ops-account@company.com',
        password: 'super-secret-password',
        senderName: 'Operations Mail',
        imapHost: 'imap.company.com',
        imapPort: '993',
        imapSecurity: 'SSL',
        smtpHost: 'smtp.company.com',
        smtpPort: '587',
        smtpSecurity: 'STARTTLS',
        allowSelfSignedCert: 'true'
      }
    })

    expect(verifyCredential).toHaveBeenCalledTimes(1)
    expect(connected.status).toBe('active')
    if (connected.status !== 'active') {
      throw new Error('Expected active status')
    }
    expect(connected.credential.profile).toEqual({
      email: 'ops@company.com',
      name: 'Operations Mail',
      imapHost: 'imap.company.com',
      smtpHost: 'smtp.company.com',
      runtimeMiddleware: MAIL_RUNTIME_MIDDLEWARE_NAME
    })

    const resolved = strategy.resolveRuntimeCredential({
      authMethodId: MAIL_AUTH_METHOD_ID,
      credential: connected.credential
    })
    expect(resolved).toEqual({
      email: 'ops@company.com',
      username: 'ops-account@company.com',
      password: 'super-secret-password',
      senderName: 'Operations Mail',
      imapHost: 'imap.company.com',
      imapPort: 993,
      imapSecurity: 'tls',
      smtpHost: 'smtp.company.com',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      allowSelfSignedCert: true
    })
  })

  it('supports zero-argument construction and exposes the standard programmatic actions and the getMessage alias', () => {
    const defaultStrategy = new MailConnectorStrategy()
    expect(defaultStrategy).not.toHaveProperty('operations')
    const descriptors = defaultStrategy.actions.list()

    expect(descriptors.map((item) => item.name)).toEqual([
      'verifyConnection',
      'listFolders',
      'searchEmails',
      'getEmail',
      'getMessage',
      'fetchIncrementalMessages',
      'downloadAttachment',
      'setFlags',
      'sendEmail'
    ])
  })
})
