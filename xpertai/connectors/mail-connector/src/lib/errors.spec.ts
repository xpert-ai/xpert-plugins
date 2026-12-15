import { isUncertainSmtpDelivery, normalizeMailProtocolError, normalizeMailSendError } from './errors.js'

describe('mail protocol error diagnostics', () => {
  it('identifies IMAP vs SMTP auth failures', () => {
    const smtpAuth = normalizeMailProtocolError(
      Object.assign(new Error('Invalid login: 535 Authentication failed'), { code: 'EAUTH', responseCode: 535 }),
      { protocol: 'smtp', host: 'smtp.company.com', port: 465, security: 'tls' }
    )
    expect(smtpAuth.code).toBe('MAIL_AUTH_FAILED')
    expect(smtpAuth.message).toContain('SMTP 发件服务')
    expect(smtpAuth.message).toContain('535')

    const imapAuth = normalizeMailProtocolError(
      Object.assign(new Error('Command failed'), { responseStatus: 'NO', command: 'LOGIN', responseText: 'AUTHENTICATIONFAILED' }),
      { protocol: 'imap', host: 'imap.company.com', port: 993, security: 'tls' }
    )
    expect(imapAuth.code).toBe('MAIL_AUTH_FAILED')
    expect(imapAuth.message).toContain('IMAP 收件服务')
  })

  it('distinguishes a greeting timeout from a TLS handshake failure', () => {
    const greetingErr = normalizeMailProtocolError(
      Object.assign(new Error('Greeting never received'), { code: 'ETIMEDOUT', command: 'CONN' }),
      { protocol: 'smtp', host: 'smtp.sandenhasco.com', port: 465, security: 'none' }
    )
    expect(greetingErr.code).toBe('MAIL_CONNECTION_TIMEOUT')
    expect(greetingErr.message).toContain('SMTP 发件服务')
    expect(greetingErr.message).not.toMatch(/sandenhasco|465/)

    const wrongVersion = normalizeMailProtocolError(
      Object.assign(new Error('ssl3_get_record:wrong version number'), { code: 'ERR_SSL_WRONG_VERSION_NUMBER' }),
      { protocol: 'imap', host: 'imap.company.com', port: 143, security: 'tls' }
    )
    expect(wrongVersion.code).toBe('MAIL_TLS_MISMATCH')
    expect(wrongVersion.message).toContain('IMAP 收件服务')
    expect(wrongVersion.message).toContain('starttls')
  })

  it('diagnoses self-signed certificate errors and SMTP delivery rejections', () => {
    const certErr = normalizeMailProtocolError(
      Object.assign(new Error('self-signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }),
      { protocol: 'imap', host: 'imap.corp.local', port: 993, security: 'tls' }
    )
    expect(certErr.code).toBe('MAIL_TLS_CERTIFICATE_ERROR')
    expect(certErr.message).toContain('证书校验失败')

    const sendErr = normalizeMailSendError(
      Object.assign(new Error('Recipient address rejected'), { code: 'EENVELOPE', responseCode: 550 }),
      { protocol: 'smtp', host: 'smtp.company.com', port: 465, security: 'tls' }
    )
    expect(sendErr.code).toBe('MAIL_SEND_REJECTED')

    expect(isUncertainSmtpDelivery({ command: 'DATA', code: 'ETIMEDOUT' })).toBe(true)
    expect(isUncertainSmtpDelivery({ command: 'RCPT TO', code: 'ETIMEDOUT' })).toBe(false)
  })

  it('distinguishes ambiguous socket loss from explicit connection or SMTP rejection', () => {
    expect(isUncertainSmtpDelivery({ command: 'CONN', code: 'ECONNECTION' })).toBe(true)
    expect(isUncertainSmtpDelivery({ command: 'CONN', code: 'ECONNECTION', responseCode: 250 })).toBe(true)
    expect(isUncertainSmtpDelivery({ command: 'CONN', code: 'ETIMEDOUT' })).toBe(true)
    expect(isUncertainSmtpDelivery({ command: 'CONN', code: 'ESOCKET', syscall: 'read' })).toBe(true)
    expect(isUncertainSmtpDelivery({ command: 'CONN', code: 'ESOCKET', syscall: 'connect' })).toBe(false)
    expect(isUncertainSmtpDelivery({ command: 'CONN', code: 'ECONNECTION', responseCode: 421 })).toBe(false)
    expect(isUncertainSmtpDelivery({ command: 'AUTH', code: 'EAUTH' })).toBe(false)
  })
})
