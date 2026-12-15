import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import * as net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as tls from 'node:tls'

export type SelfSignedCertificate = {
  key: Buffer
  cert: Buffer
}

export type TestImapPart = {
  mimeHeaders: string
  bodyBytes: Buffer
}

export type TestImapMessage = {
  uid: number
  flags: Set<string>
  internalDate: string
  size: number
  envelopeRaw: string
  bodyStructureRaw: string
  headerFieldsRaw: string
  parts: Record<string, TestImapPart>
}

export function createSelfSignedCertificate(): SelfSignedCertificate {
  const dir = mkdtempSync(join(tmpdir(), 'mail-connector-tls-'))
  try {
    const keyPath = join(dir, 'key.pem')
    const certPath = join(dir, 'cert.pem')
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1,DNS:localhost'
      ],
      { stdio: 'pipe' }
    )
    return {
      key: readFileSync(keyPath),
      cert: readFileSync(certPath)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export class TestImapServer {
  private server?: net.Server | tls.Server
  readonly openSockets = new Set<net.Socket>()
  readonly commands: string[] = []
  readonly searchQueries: string[] = []
  uidValidity: number
  readonly messages = new Map<number, TestImapMessage>()
  port = 0

  constructor(
    private readonly options: {
      mode: 'tls' | 'starttls' | 'none'
      tlsCert?: SelfSignedCertificate
      validUsername: string
      validPassword: string
      uidValidity?: number
      messages?: TestImapMessage[]
    }
  ) {
    this.uidValidity = options.uidValidity ?? 1001
    for (const message of options.messages ?? []) {
      this.messages.set(message.uid, message)
    }
  }

  async start(): Promise<number> {
    const onConnection = (socket: net.Socket) => {
      this.openSockets.add(socket)
      socket.on('close', () => this.openSockets.delete(socket))
      socket.on('error', () => undefined)
      this.attachSession(socket, this.options.mode === 'tls')
    }

    const server =
      this.options.mode === 'tls'
        ? tls.createServer({ key: this.options.tlsCert?.key, cert: this.options.tlsCert?.cert }, onConnection)
        : net.createServer(onConnection)
    server.on('tlsClientError', () => undefined)
    this.server = server

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind test IMAP server')
    }
    this.port = address.port
    return this.port
  }

  async stop(): Promise<void> {
    for (const socket of this.openSockets) {
      socket.destroy()
    }
    this.openSockets.clear()
    if (this.server) {
      await new Promise<void>((resolve) => this.server?.close(() => resolve()))
      this.server = undefined
    }
  }

  addMessage(message: TestImapMessage): void {
    this.messages.set(message.uid, message)
  }

  private attachSession(initialSocket: net.Socket, initialTls: boolean): void {
    let socket: net.Socket = initialSocket
    let isTls = initialTls
    let authenticated = false
    let selectedFolder: string | undefined
    let buffer = ''
    let authStage: { tag: string; mode: 'plain' | 'login-user' | 'login-pass'; user?: string } | undefined

    const write = (data: string | Buffer) => {
      if (!socket.destroyed) {
        socket.write(data)
      }
    }

    const capabilities = () => {
      const caps = ['IMAP4rev1', 'ID', 'UIDPLUS', 'SPECIAL-USE', 'AUTH=PLAIN', 'AUTH=LOGIN']
      if (this.options.mode === 'starttls' && !isTls) {
        caps.push('STARTTLS')
      }
      return caps.join(' ')
    }

    const handleLine = (line: string) => {
      if (authStage) {
        const current = authStage
        if (current.mode === 'plain') {
          authStage = undefined
          const decoded = Buffer.from(line.trim(), 'base64').toString('utf8').split('\0')
          const user = decoded[1] ?? ''
          const pass = decoded[2] ?? ''
          if (user === this.options.validUsername && pass === this.options.validPassword) {
            authenticated = true
            write(`${current.tag} OK [CAPABILITY ${capabilities()}] Logged in\r\n`)
          } else {
            write(`${current.tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`)
          }
          return
        }
        if (current.mode === 'login-user') {
          current.user = Buffer.from(line.trim(), 'base64').toString('utf8')
          current.mode = 'login-pass'
          write('+ UGFzc3dvcmQ6\r\n')
          return
        }
        if (current.mode === 'login-pass') {
          authStage = undefined
          const pass = Buffer.from(line.trim(), 'base64').toString('utf8')
          if (current.user === this.options.validUsername && pass === this.options.validPassword) {
            authenticated = true
            write(`${current.tag} OK [CAPABILITY ${capabilities()}] Logged in\r\n`)
          } else {
            write(`${current.tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`)
          }
          return
        }
      }

      const trimmed = line.trim()
      if (!trimmed) {
        return
      }
      const firstSpace = trimmed.indexOf(' ')
      if (firstSpace === -1) {
        return
      }
      const tag = trimmed.slice(0, firstSpace)
      const rest = trimmed.slice(firstSpace + 1).trim()
      const commandName = rest.split(/\s+/, 1)[0].toUpperCase()
      this.commands.push(commandName)

      if (commandName === 'CAPABILITY') {
        write(`* CAPABILITY ${capabilities()}\r\n${tag} OK CAPABILITY completed\r\n`)
        return
      }

      if (commandName === 'ID') {
        write(`* ID ("name" "TestImap" "version" "1.0")\r\n${tag} OK ID completed\r\n`)
        return
      }

      if (commandName === 'STARTTLS') {
        if (this.options.mode !== 'starttls' || isTls || !this.options.tlsCert) {
          write(`${tag} BAD STARTTLS unavailable\r\n`)
          return
        }
        write(`${tag} OK Begin TLS negotiation now\r\n`)
        socket.removeAllListeners('data')
        const tlsSocket = new tls.TLSSocket(socket, {
          key: this.options.tlsCert.key,
          cert: this.options.tlsCert.cert,
          isServer: true
        })
        this.openSockets.add(tlsSocket)
        tlsSocket.on('close', () => this.openSockets.delete(tlsSocket))
        tlsSocket.on('error', () => undefined)
        socket = tlsSocket
        isTls = true
        buffer = ''
        bindData(tlsSocket)
        return
      }

      if (commandName === 'NOOP') {
        write(`${tag} OK NOOP completed\r\n`)
        return
      }

      if (commandName === 'LOGOUT') {
        write(`* BYE IMAP4rev1 Server logging out\r\n${tag} OK LOGOUT completed\r\n`)
        socket.end()
        return
      }

      if (commandName === 'LOGIN') {
        const args = parseImapTokens(rest.slice('LOGIN'.length).trim())
        if (args[0] === this.options.validUsername && args[1] === this.options.validPassword) {
          authenticated = true
          write(`${tag} OK [CAPABILITY ${capabilities()}] LOGIN completed\r\n`)
        } else {
          write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`)
        }
        return
      }

      if (commandName === 'AUTHENTICATE') {
        const parts = rest.split(/\s+/)
        const mech = (parts[1] ?? '').toUpperCase()
        if (mech === 'PLAIN') {
          if (parts[2]) {
            const decoded = Buffer.from(parts[2], 'base64').toString('utf8').split('\0')
            if (decoded[1] === this.options.validUsername && decoded[2] === this.options.validPassword) {
              authenticated = true
              write(`${tag} OK [CAPABILITY ${capabilities()}] Logged in\r\n`)
            } else {
              write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`)
            }
          } else {
            authStage = { tag, mode: 'plain' }
            write('+ \r\n')
          }
          return
        }
        if (mech === 'LOGIN') {
          authStage = { tag, mode: 'login-user' }
          write('+ VXNlcm5hbWU6\r\n')
          return
        }
        write(`${tag} NO Unsupported mechanism\r\n`)
        return
      }

      if (!authenticated) {
        write(`${tag} NO Authenticate first\r\n`)
        return
      }

      if (commandName === 'LIST') {
        if (rest === 'LIST "" ""') {
          write('* LIST (\\Noselect) "/" ""\r\n')
          write(tag + ' OK LIST completed\r\n')
          return
        }
        write('* LIST (\\HasNoChildren) "/" "INBOX"\r\n')
        write('* LIST (\\HasNoChildren \\Sent) "/" "Outgoing"\r\n')
        write('* LIST (\\HasNoChildren) "/" "Archive"\r\n')
        write('* LIST (\\HasNoChildren \\Drafts) "/" "Drafts"\r\n')
        write('* LIST (\\HasNoChildren \\Trash) "/" "Trash"\r\n')
        write('* LIST (\\HasNoChildren \\Junk) "/" "Junk"\r\n')
        write(`${tag} OK LIST completed\r\n`)
        return
      }

      if (commandName === 'STATUS') {
        const tokens = parseImapTokens(rest.slice('STATUS'.length).trim())
        const folder = tokens[0] || 'INBOX'
        const isInbox = folder.toUpperCase() === 'INBOX'
        const list = isInbox ? [...this.messages.values()] : []
        const unseen = list.filter((item) => !item.flags.has('\\Seen')).length
        write(`* STATUS "${folder}" (MESSAGES ${list.length} UNSEEN ${unseen} UIDVALIDITY ${this.uidValidity})\r\n`)
        write(`${tag} OK STATUS completed\r\n`)
        return
      }

      if (commandName === 'SELECT' || commandName === 'EXAMINE') {
        const tokens = parseImapTokens(rest.slice(commandName.length).trim())
        selectedFolder = tokens[0] || 'INBOX'
        const ordered = this.orderedMessages()
        const maxUid = ordered.at(-1)?.uid ?? 0
        write(`* ${ordered.length} EXISTS\r\n`)
        write('* 0 RECENT\r\n')
        write('* FLAGS (\\Seen \\Flagged \\Answered \\Deleted \\Draft)\r\n')
        write('* OK [PERMANENTFLAGS (\\Seen \\Flagged \\Answered \\Deleted \\Draft \\*)] Flags permitted\r\n')
        write(`* OK [UIDVALIDITY ${this.uidValidity}] UIDs valid\r\n`)
        write(`* OK [UIDNEXT ${maxUid + 1}] Predicted next UID\r\n`)
        write(`${tag} OK [${commandName === 'EXAMINE' ? 'READ-ONLY' : 'READ-WRITE'}] ${commandName} completed\r\n`)
        return
      }

      if (commandName === 'CLOSE' || commandName === 'UNSELECT') {
        selectedFolder = undefined
        write(`${tag} OK ${commandName} completed\r\n`)
        return
      }

      if (commandName === 'UID') {
        if (!selectedFolder) {
          write(`${tag} BAD No mailbox selected\r\n`)
          return
        }
        this.handleUidCommand(tag, rest.slice('UID'.length).trim(), write)
        return
      }

      write(`${tag} OK ${commandName} completed\r\n`)
    }

    const bindData = (target: net.Socket) => {
      target.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8')
        let newlineIndex = buffer.indexOf('\r\n')
        while (newlineIndex !== -1) {
          const line = buffer.slice(0, newlineIndex)
          buffer = buffer.slice(newlineIndex + 2)
          handleLine(line)
          newlineIndex = buffer.indexOf('\r\n')
        }
      })
    }

    bindData(socket)
    write(`* OK [CAPABILITY ${capabilities()}] Local IMAP4rev1 Server Ready\r\n`)
  }

  private handleUidCommand(tag: string, subcommand: string, write: (data: string | Buffer) => void): void {
    const upper = subcommand.toUpperCase()
    const ordered = this.orderedMessages()

    if (upper.startsWith('SEARCH')) {
      const query = subcommand.slice('SEARCH'.length).trim()
      this.searchQueries.push(query)
      const uids = this.executeSearch(ordered, query)
      write(`* SEARCH${uids.length ? ` ${uids.join(' ')}` : ''}\r\n`)
      write(`${tag} OK UID SEARCH completed\r\n`)
      return
    }

    if (upper.startsWith('STORE')) {
      const match = subcommand.match(/^STORE\s+(\S+)\s+([+-]?FLAGS(?:\.SILENT)?)\s+\(([^)]*)\)/i)
      if (!match) {
        write(`${tag} BAD Invalid STORE syntax\r\n`)
        return
      }
      const targetUids = expandUidSet(match[1], ordered)
      const action = match[2].toUpperCase()
      const flags = match[3].trim() ? match[3].trim().split(/\s+/) : []
      for (const uid of targetUids) {
        const message = this.messages.get(uid)
        if (!message) continue
        if (action.startsWith('+')) {
          for (const flag of flags) message.flags.add(flag)
        } else if (action.startsWith('-')) {
          for (const flag of flags) message.flags.delete(flag)
        } else {
          message.flags.clear()
          for (const flag of flags) message.flags.add(flag)
        }
      }
      write(`${tag} OK UID STORE completed\r\n`)
      return
    }

    if (upper.startsWith('FETCH')) {
      const match = subcommand.match(/^FETCH\s+(\S+)\s+\((.*)\)$/i)
      if (!match) {
        write(`${tag} BAD Invalid FETCH syntax\r\n`)
        return
      }
      const targetUids = expandUidSet(match[1], ordered)
      const fetchSpec = match[2]
      for (const uid of targetUids) {
        const message = this.messages.get(uid)
        if (!message) continue
        const seq = ordered.findIndex((item) => item.uid === uid) + 1
        const payload = buildFetchResponse(seq, message, fetchSpec)
        write(payload)
      }
      write(`${tag} OK UID FETCH completed\r\n`)
      return
    }

    write(`${tag} BAD Unsupported UID command\r\n`)
  }

  private executeSearch(ordered: TestImapMessage[], query: string): number[] {
    let candidates = [...ordered]
    const uidRangeMatch = query.match(/\bUID\s+(\S+)/i)
    if (uidRangeMatch) {
      const allowed = new Set(expandUidSet(uidRangeMatch[1], ordered))
      candidates = candidates.filter((item) => allowed.has(item.uid))
    }
    const since = query.match(/\bSINCE\s+"?(\d{1,2}-[a-z]{3}-\d{4})"?/i)
    if (since) {
      const sinceDay = Date.parse(`${since[1]} 00:00:00 GMT`)
      candidates = candidates.filter((item) => {
        const [day] = item.internalDate.trim().split(' ')
        return Date.parse(`${day} 00:00:00 GMT`) >= sinceDay
      })
    }
    if (/\bUNSEEN\b/i.test(query)) {
      candidates = candidates.filter((item) => !item.flags.has('\\Seen'))
    }
    return candidates.map((item) => item.uid)
  }

  private orderedMessages(): TestImapMessage[] {
    return [...this.messages.values()].sort((left, right) => left.uid - right.uid)
  }
}

export class TestSmtpServer {
  private server?: net.Server | tls.Server
  readonly openSockets = new Set<net.Socket>()
  readonly receivedMessages: Array<{ mailFrom: string; rcptTo: string[]; rawData: string }> = []
  authAttempts = 0
  port = 0

  constructor(
    private readonly options: {
      mode: 'tls' | 'starttls' | 'none'
      tlsCert?: SelfSignedCertificate
      validUsername: string
      validPassword: string
      rejectAllRecipients?: boolean
      disconnectAfterData?: boolean
      stallRecipients?: boolean
      stallGreeting?: boolean
      silentTlsPort?: boolean
    }
  ) {}

  async start(): Promise<number> {
    const onConnection = (socket: net.Socket) => {
      this.openSockets.add(socket)
      socket.on('close', () => this.openSockets.delete(socket))
      socket.on('error', () => undefined)
      if (this.options.silentTlsPort || this.options.stallGreeting) {
        return
      }
      this.attachSession(socket, this.options.mode === 'tls')
    }

    const server =
      this.options.mode === 'tls' && !this.options.silentTlsPort
        ? tls.createServer({ key: this.options.tlsCert?.key, cert: this.options.tlsCert?.cert }, onConnection)
        : net.createServer(onConnection)
    server.on('tlsClientError', () => undefined)
    this.server = server

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind test SMTP server')
    }
    this.port = address.port
    return this.port
  }

  async stop(): Promise<void> {
    for (const socket of this.openSockets) {
      socket.destroy()
    }
    this.openSockets.clear()
    if (this.server) {
      await new Promise<void>((resolve) => this.server?.close(() => resolve()))
      this.server = undefined
    }
  }

  private attachSession(initialSocket: net.Socket, initialTls: boolean): void {
    let socket: net.Socket = initialSocket
    let isTls = initialTls
    let authenticated = false
    let mailFrom = ''
    let rcptTo: string[] = []
    let inDataMode = false
    let dataLines: string[] = []
    let authStage: { mode: 'plain' | 'login-user' | 'login-pass'; user?: string } | undefined
    let buffer = ''

    const write = (text: string) => {
      if (!socket.destroyed) {
        socket.write(text)
      }
    }

    const handleLine = (line: string) => {
      if (inDataMode) {
        if (line === '.') {
          inDataMode = false
          this.receivedMessages.push({
            mailFrom,
            rcptTo: [...rcptTo],
            rawData: dataLines.join('\r\n')
          })
          if (this.options.disconnectAfterData) {
            socket.end()
            return
          }
          dataLines = []
          mailFrom = ''
          rcptTo = []
          write('250 2.0.0 OK queued\r\n')
          return
        }
        dataLines.push(line.startsWith('..') ? line.slice(1) : line)
        return
      }

      if (authStage) {
        const current = authStage
        if (current.mode === 'plain') {
          authStage = undefined
          this.authAttempts += 1
          const decoded = Buffer.from(line.trim(), 'base64').toString('utf8').split('\0')
          if (decoded[1] === this.options.validUsername && decoded[2] === this.options.validPassword) {
            authenticated = true
            write('235 2.7.0 Authentication successful\r\n')
          } else {
            write('535 5.7.8 Authentication credentials invalid\r\n')
          }
          return
        }
        if (current.mode === 'login-user') {
          current.user = Buffer.from(line.trim(), 'base64').toString('utf8')
          current.mode = 'login-pass'
          write('334 UGFzc3dvcmQ6\r\n')
          return
        }
        if (current.mode === 'login-pass') {
          authStage = undefined
          this.authAttempts += 1
          const pass = Buffer.from(line.trim(), 'base64').toString('utf8')
          if (current.user === this.options.validUsername && pass === this.options.validPassword) {
            authenticated = true
            write('235 2.7.0 Authentication successful\r\n')
          } else {
            write('535 5.7.8 Authentication credentials invalid\r\n')
          }
          return
        }
      }

      const upper = line.toUpperCase()
      if (upper.startsWith('EHLO')) {
        write('250-localhost\r\n')
        write('250-SIZE 104857600\r\n')
        if (this.options.mode === 'starttls' && !isTls) {
          write('250-STARTTLS\r\n')
        }
        write('250 AUTH PLAIN LOGIN\r\n')
        return
      }
      if (upper.startsWith('HELO')) {
        write('250 localhost\r\n')
        return
      }
      if (upper === 'STARTTLS') {
        if (this.options.mode !== 'starttls' || isTls || !this.options.tlsCert) {
          write('454 TLS not available\r\n')
          return
        }
        write('220 Ready to start TLS\r\n')
        socket.removeAllListeners('data')
        const tlsSocket = new tls.TLSSocket(socket, {
          key: this.options.tlsCert.key,
          cert: this.options.tlsCert.cert,
          isServer: true
        })
        this.openSockets.add(tlsSocket)
        tlsSocket.on('close', () => this.openSockets.delete(tlsSocket))
        tlsSocket.on('error', () => undefined)
        socket = tlsSocket
        isTls = true
        buffer = ''
        bindData(tlsSocket)
        return
      }
      if (upper.startsWith('AUTH PLAIN')) {
        const arg = line.slice('AUTH PLAIN'.length).trim()
        if (arg) {
          this.authAttempts += 1
          const decoded = Buffer.from(arg, 'base64').toString('utf8').split('\0')
          if (decoded[1] === this.options.validUsername && decoded[2] === this.options.validPassword) {
            authenticated = true
            write('235 2.7.0 Authentication successful\r\n')
          } else {
            write('535 5.7.8 Authentication credentials invalid\r\n')
          }
        } else {
          authStage = { mode: 'plain' }
          write('334 \r\n')
        }
        return
      }
      if (upper.startsWith('AUTH LOGIN')) {
        authStage = { mode: 'login-user' }
        write('334 VXNlcm5hbWU6\r\n')
        return
      }
      if (upper.startsWith('MAIL FROM:')) {
        if (!authenticated) {
          write('530 5.7.0 Authentication required\r\n')
          return
        }
        mailFrom = line.slice('MAIL FROM:'.length).trim()
        rcptTo = []
        write('250 2.1.0 OK\r\n')
        return
      }
      if (upper.startsWith('RCPT TO:')) {
        if (this.options.stallRecipients) return
        if (this.options.rejectAllRecipients) {
          write('550 5.1.1 User unknown\r\n')
          return
        }
        rcptTo.push(line.slice('RCPT TO:'.length).trim())
        write('250 2.1.5 OK\r\n')
        return
      }
      if (upper === 'DATA') {
        inDataMode = true
        dataLines = []
        write('354 Start mail input; end with <CRLF>.<CRLF>\r\n')
        return
      }
      if (upper === 'RSET' || upper === 'NOOP') {
        write('250 OK\r\n')
        return
      }
      if (upper === 'QUIT') {
        write('221 2.0.0 Bye\r\n')
        socket.end()
        return
      }
      write('502 Command not implemented\r\n')
    }

    const bindData = (target: net.Socket) => {
      target.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8')
        let newlineIndex = buffer.indexOf('\r\n')
        while (newlineIndex !== -1) {
          const line = buffer.slice(0, newlineIndex)
          buffer = buffer.slice(newlineIndex + 2)
          handleLine(line)
          newlineIndex = buffer.indexOf('\r\n')
        }
      })
    }

    bindData(socket)
    write('220 localhost ESMTP Local Test Ready\r\n')
  }
}

function buildFetchResponse(seq: number, message: TestImapMessage, spec: string): Buffer {
  const chunks: Buffer[] = [Buffer.from(`* ${seq} FETCH (`, 'utf8')]
  let first = true
  const appendSpace = () => {
    if (!first) {
      chunks.push(Buffer.from(' ', 'utf8'))
    }
    first = false
  }

  const upper = spec.toUpperCase()
  if (upper.includes('UID')) {
    appendSpace()
    chunks.push(Buffer.from(`UID ${message.uid}`, 'utf8'))
  }
  if (upper.includes('FLAGS')) {
    appendSpace()
    chunks.push(Buffer.from(`FLAGS (${[...message.flags].join(' ')})`, 'utf8'))
  }
  if (upper.includes('INTERNALDATE')) {
    appendSpace()
    chunks.push(Buffer.from(`INTERNALDATE "${message.internalDate}"`, 'utf8'))
  }
  if (upper.includes('RFC822.SIZE')) {
    appendSpace()
    chunks.push(Buffer.from(`RFC822.SIZE ${message.size}`, 'utf8'))
  }
  if (upper.includes('ENVELOPE')) {
    appendSpace()
    chunks.push(Buffer.from(`ENVELOPE ${message.envelopeRaw}`, 'utf8'))
  }
  if (upper.includes('BODYSTRUCTURE')) {
    appendSpace()
    chunks.push(Buffer.from(`BODYSTRUCTURE ${message.bodyStructureRaw}`, 'utf8'))
  }

  const headerFieldsMatch = spec.match(/BODY\.PEEK\[HEADER\.FIELDS\s+\(([^)]+)\)\]/i)
  if (headerFieldsMatch) {
    appendSpace()
    const headerBuf = Buffer.from(message.headerFieldsRaw, 'utf8')
    chunks.push(Buffer.from(`BODY[HEADER.FIELDS (${headerFieldsMatch[1]})] {${headerBuf.length}}\r\n`, 'utf8'))
    chunks.push(headerBuf)
  }

  const mimeMatches = [...spec.matchAll(/BODY\.PEEK\[([\d.]+)\.MIME\]/gi)]
  for (const match of mimeMatches) {
    const partId = match[1]
    const part = message.parts[partId]
    if (!part) continue
    appendSpace()
    const mimeBuf = Buffer.from(part.mimeHeaders, 'utf8')
    chunks.push(Buffer.from(`BODY[${partId}.MIME] {${mimeBuf.length}}\r\n`, 'utf8'))
    chunks.push(mimeBuf)
  }

  const bodyPartMatches = [...spec.matchAll(/BODY\.PEEK\[([\d.]+)\](?:<(\d+)\.(\d+)>)?/gi)]
  for (const match of bodyPartMatches) {
    const partId = match[1]
    const part = message.parts[partId]
    if (!part) continue
    appendSpace()
    const start = match[2] !== undefined ? Number(match[2]) : undefined
    const maxLen = match[3] !== undefined ? Number(match[3]) : undefined
    const slice =
      start !== undefined && maxLen !== undefined
        ? part.bodyBytes.subarray(start, start + maxLen)
        : part.bodyBytes
    const originSuffix = start !== undefined ? `<${start}>` : ''
    chunks.push(Buffer.from(`BODY[${partId}]${originSuffix} {${slice.length}}\r\n`, 'utf8'))
    chunks.push(slice)
  }

  chunks.push(Buffer.from(')\r\n', 'utf8'))
  return Buffer.concat(chunks)
}

function expandUidSet(uidSet: string, ordered: TestImapMessage[]): number[] {
  const maxUid = ordered.at(-1)?.uid ?? 0
  if (!maxUid) {
    return []
  }
  const result = new Set<number>()
  for (const segment of uidSet.split(',')) {
    const trimmed = segment.trim()
    if (!trimmed) continue
    if (trimmed.includes(':')) {
      const [rawStart, rawEnd] = trimmed.split(':')
      const start = rawStart === '*' ? maxUid : Number(rawStart)
      const end = rawEnd === '*' ? maxUid : Number(rawEnd)
      const low = Math.min(start, end)
      const high = Math.max(start, end)
      for (const message of ordered) {
        if (message.uid >= low && message.uid <= high) {
          result.add(message.uid)
        }
      }
    } else {
      const single = trimmed === '*' ? maxUid : Number(trimmed)
      if (ordered.some((message) => message.uid === single)) {
        result.add(single)
      }
    }
  }
  return [...result].sort((left, right) => left - right)
}

function parseImapTokens(input: string): string[] {
  const tokens: string[] = []
  let index = 0
  while (index < input.length) {
    while (index < input.length && input[index] === ' ') index++
    if (index >= input.length) break
    if (input[index] === '"') {
      index++
      let value = ''
      while (index < input.length && input[index] !== '"') {
        if (input[index] === '\\' && index + 1 < input.length) {
          index++
        }
        value += input[index++]
      }
      index++
      tokens.push(value)
    } else {
      let value = ''
      while (index < input.length && input[index] !== ' ') {
        value += input[index++]
      }
      tokens.push(value)
    }
  }
  return tokens
}
