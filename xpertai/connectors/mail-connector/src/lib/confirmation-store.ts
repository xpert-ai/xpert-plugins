import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import {
  MAIL_CONFIRMATION_TTL_MS,
  MAIL_IDEMPOTENCY_TTL_MS,
  MAIL_MAX_CONFIRMATIONS,
  MAIL_MAX_IDEMPOTENCY_ENTRIES
} from './constants.js'
import { MailConnectorError } from './errors.js'
import type { MailSendReceipt } from './types.js'

type ConfirmationEntry = {
  connectorId: string
  operation: 'send' | 'reply'
  fingerprint: string
  expiresAt: number
}

type SendOperation = {
  connectorId: string
  operationId: string
  arguments: Record<string, unknown>
}

type IdempotencyEntry = {
  fingerprint: string
  receipt: MailSendReceipt
  expiresAt: number
}

@Injectable()
export class MailConfirmationStore {
  private readonly entries = new Map<string, ConfirmationEntry>()
  private readonly receipts = new Map<string, IdempotencyEntry>()
  private readonly inFlight = new Set<string>()

  create(input: { connectorId: string; operation: 'send' | 'reply'; arguments: Record<string, unknown> }) {
    this.evictExpiredConfirmations()
    const handle = randomUUID()
    const expiresAt = Date.now() + MAIL_CONFIRMATION_TTL_MS
    this.entries.set(handle, {
      connectorId: input.connectorId,
      operation: input.operation,
      fingerprint: confirmationFingerprint(input.arguments),
      expiresAt
    })
    this.enforceConfirmationLimit()
    return { handle, expiresAt: new Date(expiresAt).toISOString() }
  }

  take(input: {
    handle: string
    connectorId: string
    operation: 'send' | 'reply'
    arguments: Record<string, unknown>
  }): void {
    const entry = this.entries.get(input.handle)
    this.entries.delete(input.handle)
    if (!entry || entry.expiresAt <= Date.now()) {
      throw new MailConnectorError('MAIL_CONFIRMATION_EXPIRED', 'Email confirmation expired; restart the operation.')
    }
    if (
      entry.connectorId !== input.connectorId ||
      entry.operation !== input.operation ||
      entry.fingerprint !== confirmationFingerprint(input.arguments)
    ) {
      throw new MailConnectorError('MAIL_CONFIRMATION_INVALID', 'Email or sending account changed. Request a new preview.')
    }
  }

  getRecordedReceipt(input: SendOperation): MailSendReceipt | undefined {
    this.evictExpiredReceipts()
    const key = idempotencyKey(input.connectorId, input.operationId)
    if (this.inFlight.has(key)) {
      throw new MailConnectorError('MAIL_IDEMPOTENCY_CONFLICT', 'This email operation is already in progress.')
    }
    const entry = this.receipts.get(key)
    if (!entry) {
      return undefined
    }
    const fingerprint = confirmationFingerprint(input.arguments)
    if (entry.fingerprint !== fingerprint) {
      throw new MailConnectorError(
        'MAIL_IDEMPOTENCY_CONFLICT',
        `operationId '${input.operationId}' was already used with different email arguments.`
      )
    }
    return entry.receipt
  }

  async sendOnce(input: SendOperation, send: () => Promise<MailSendReceipt>): Promise<MailSendReceipt> {
    const recorded = this.getRecordedReceipt(input)
    if (recorded) return recorded

    const key = idempotencyKey(input.connectorId, input.operationId)
    this.inFlight.add(key)
    try {
      const receipt = await send()
      // An unknown outcome can mean the server accepted the message but the acknowledgement was lost.
      this.recordReceipt({ ...input, receipt })
      return receipt
    } finally {
      this.inFlight.delete(key)
    }
  }

  recordReceipt(input: SendOperation & { receipt: MailSendReceipt }): void {
    this.evictExpiredReceipts()
    const key = idempotencyKey(input.connectorId, input.operationId)
    this.receipts.set(key, {
      fingerprint: confirmationFingerprint(input.arguments),
      receipt: input.receipt,
      expiresAt: Date.now() + MAIL_IDEMPOTENCY_TTL_MS
    })
    this.enforceReceiptLimit()
  }

  clear(): void {
    this.entries.clear()
    this.receipts.clear()
  }

  private evictExpiredConfirmations(): void {
    const now = Date.now()
    for (const [handle, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(handle)
      }
    }
  }

  private enforceConfirmationLimit(): void {
    while (this.entries.size > MAIL_MAX_CONFIRMATIONS) {
      const oldest = this.entries.keys().next().value
      if (typeof oldest !== 'string') {
        return
      }
      this.entries.delete(oldest)
    }
  }

  private evictExpiredReceipts(): void {
    const now = Date.now()
    for (const [key, entry] of this.receipts) {
      if (entry.expiresAt <= now) {
        this.receipts.delete(key)
      }
    }
  }

  private enforceReceiptLimit(): void {
    while (this.receipts.size > MAIL_MAX_IDEMPOTENCY_ENTRIES) {
      const oldest = this.receipts.keys().next().value
      if (typeof oldest !== 'string') {
        return
      }
      this.receipts.delete(oldest)
    }
  }
}

export function confirmationFingerprint(value: Record<string, unknown>): string {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function idempotencyKey(connectorId: string, operationId: string): string {
  return `${connectorId}:${operationId}`
}

function stableJson(value: unknown): string {
  if (value === undefined) {
    return 'undefined'
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'undefined'
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`
  }
  if (!isRecord(value)) {
    return JSON.stringify(value) ?? 'undefined'
  }
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
    .join(',')}}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
