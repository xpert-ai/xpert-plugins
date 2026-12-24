import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import { MAIL_MAX_REFERENCE_LENGTH } from './constants.js'
import { MailConnectorError } from './errors.js'
import type { MailImapCredential } from './types.js'

const referenceSchema = z.object({
  v: z.literal(2),
  folder: z.string().min(1).max(512),
  uidValidity: z.number().int().positive(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/)
}).strict()

const messageReferenceSchema = referenceSchema.extend({ uid: z.number().int().positive() })
const searchCursorSchema = referenceSchema.extend({ beforeUid: z.number().int().positive() })

export type MailMessageReference = Required<z.infer<typeof messageReferenceSchema>>
export type MailSearchCursor = Required<z.infer<typeof searchCursorSchema>>
type MessageLocator = Omit<MailMessageReference, 'v' | 'fingerprint'>
type SearchLocator = Omit<MailSearchCursor, 'v' | 'fingerprint'>

function digest(...fields: (string | number)[]): string {
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex')
}

export function mailAccountFingerprint(credential: MailImapCredential): string {
  return digest(
    credential.imapHost.trim().toLowerCase(),
    credential.imapPort,
    credential.username.trim(),
    credential.email.trim().toLowerCase()
  )
}

function fingerprint(locator: MessageLocator | SearchLocator, credential: MailImapCredential): string {
  const mailbox = mailAccountFingerprint(credential)
  return 'uid' in locator
    ? digest(mailbox, locator.folder, locator.uidValidity, 'message', locator.uid)
    : digest(mailbox, locator.folder, locator.uidValidity, 'search', locator.beforeUid)
}

@Injectable()
export class MailReferenceService {
  encodeMessage(input: MessageLocator, credential: MailImapCredential): string {
    return encodeReference(messageReferenceSchema.parse({ ...input, v: 2, fingerprint: fingerprint(input, credential) }))
  }

  decodeMessage(value: string, credential: MailImapCredential): MailMessageReference {
    return decodeReference(value, messageReferenceSchema, credential)
  }

  encodeCursor(input: SearchLocator, credential: MailImapCredential): string {
    return encodeReference(searchCursorSchema.parse({ ...input, v: 2, fingerprint: fingerprint(input, credential) }))
  }

  decodeCursor(value: string, credential: MailImapCredential): MailSearchCursor {
    return decodeReference(value, searchCursorSchema, credential)
  }
}

function encodeReference(value: object): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function decodeReference<T extends MailMessageReference | MailSearchCursor>(
  value: string,
  schema: z.ZodType<Partial<T>>,
  credential: MailImapCredential
): T {
  if (!value || value.length > MAIL_MAX_REFERENCE_LENGTH || !/^[\w-]+$/.test(value)) {
    throw new MailConnectorError('MAIL_REFERENCE_INVALID', 'The mail reference is invalid.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
  } catch {
    throw new MailConnectorError('MAIL_REFERENCE_INVALID', 'The mail reference is invalid.')
  }
  if (typeof parsed === 'object' && parsed && 'v' in parsed && parsed.v === 1) {
    throw new MailConnectorError('MAIL_REFERENCE_STALE', 'Refresh the mail reference to bind it to this account.')
  }
  const result = schema.safeParse(parsed)
  if (!result.success) {
    throw new MailConnectorError('MAIL_REFERENCE_INVALID', 'The mail reference is invalid.')
  }
  const reference = result.data as T
  if (!credential || reference.fingerprint !== fingerprint(reference, credential)) {
    throw new MailConnectorError('MAIL_REFERENCE_STALE', 'The mailbox or message identity changed.')
  }
  return reference
}
