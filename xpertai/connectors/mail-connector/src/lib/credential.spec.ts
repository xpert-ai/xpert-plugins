import { parseBooleanFlag, parseMailConnectorCredential, parsePort, parseSecurityMode } from './credential.js'
import { MailConnectorError } from './errors.js'

describe('parseMailConnectorCredential', () => {
  const minimalValid = {
    email: 'OPS@Company.COM ',
    password: 'app-password-123',
    imapHost: 'imap.company.com',
    smtpHost: 'smtp.company.com'
  }

  it('applies standard defaults and normalizes email/username', () => {
    const parsed = parseMailConnectorCredential(minimalValid)
    expect(parsed).toEqual({
      email: 'ops@company.com',
      username: 'ops@company.com',
      password: 'app-password-123',
      imapHost: 'imap.company.com',
      imapPort: 993,
      imapSecurity: 'tls',
      smtpHost: 'smtp.company.com',
      smtpPort: 465,
      smtpSecurity: 'tls',
      allowSelfSignedCert: false
    })
  })

  it('parses custom ports, security mode aliases, boolean strings, username, and senderName', () => {
    const parsed = parseMailConnectorCredential({
      email: 'ops@company.com',
      username: 'corp\\ops-bot',
      password: ' secret ',
      senderName: 'Operations Mail',
      imapHost: '10.0.0.12',
      imapPort: '143',
      imapSecurity: 'STARTTLS',
      smtpHost: '[2001:db8::1]',
      smtpPort: 587,
      smtpSecurity: 'PLAIN',
      allowSelfSignedCert: 'yes'
    })
    expect(parsed).toEqual({
      email: 'ops@company.com',
      username: 'corp\\ops-bot',
      password: ' secret ',
      senderName: 'Operations Mail',
      imapHost: '10.0.0.12',
      imapPort: 143,
      imapSecurity: 'starttls',
      smtpHost: '2001:db8::1',
      smtpPort: 587,
      smtpSecurity: 'none',
      allowSelfSignedCert: true
    })
  })

  it('normalizes all documented security mode and boolean aliases', () => {
    expect(parseSecurityMode('SSL', 'none', 'imapSecurity')).toBe('tls')
    expect(parseSecurityMode('Implicit', 'none', 'imapSecurity')).toBe('tls')
    expect(parseSecurityMode('starttls', 'tls', 'imapSecurity')).toBe('starttls')
    expect(parseSecurityMode('plain', 'tls', 'smtpSecurity')).toBe('none')
    expect(parseSecurityMode('NONE', 'tls', 'smtpSecurity')).toBe('none')
    expect(parseSecurityMode('', 'tls', 'smtpSecurity')).toBe('tls')

    expect(parseBooleanFlag('true', false, 'allowSelfSignedCert')).toBe(true)
    expect(parseBooleanFlag('1', false, 'allowSelfSignedCert')).toBe(true)
    expect(parseBooleanFlag('YES', false, 'allowSelfSignedCert')).toBe(true)
    expect(parseBooleanFlag('false', true, 'allowSelfSignedCert')).toBe(false)
    expect(parseBooleanFlag('0', true, 'allowSelfSignedCert')).toBe(false)
    expect(parseBooleanFlag('', true, 'allowSelfSignedCert')).toBe(false)
    expect(parsePort('', 993, 'imapPort')).toBe(993)
  })

  it('rejects malformed email, host, port, security mode, boolean, or header injection', () => {
    expect(() => parseMailConnectorCredential(undefined)).toThrow(MailConnectorError)
    expect(() => parseMailConnectorCredential({ ...minimalValid, email: 'not-an-email' })).toThrow(/email/)
    expect(() => parseMailConnectorCredential({ ...minimalValid, password: '   ' })).toThrow(/password/)
    expect(() => parseMailConnectorCredential({ ...minimalValid, imapHost: 'imaps://imap.company.com:993' })).toThrow(
      /imapHost/
    )
    expect(() => parseMailConnectorCredential({ ...minimalValid, imapPort: '70000' })).toThrow(/imapPort/)
    expect(() => parseMailConnectorCredential({ ...minimalValid, smtpSecurity: 'ssh' })).toThrow(/smtpSecurity/)
    expect(() => parseMailConnectorCredential({ ...minimalValid, allowSelfSignedCert: 'maybe' })).toThrow(
      /allowSelfSignedCert/
    )
    expect(() => parseMailConnectorCredential({ ...minimalValid, senderName: 'Ops\r\nBcc: evil@x.com' })).toThrow(
      /senderName/
    )
  })
})
