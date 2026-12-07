import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { z } from 'zod/v3'
import {
  NotificationChannel,
  type INotificationChannel,
  type NotificationChannelContext,
  type NotificationDestination,
  type NotificationIdentity,
  type NotificationInboundEvidence
} from '@xpert-ai/plugin-sdk'
import type { NotificationConfiguration, PrivateDecisionReply } from '@xpert-ai/contracts'
import { localizedText, notificationLabel } from './i18n.js'
import { LarkChannelStrategy } from './lark-channel.strategy.js'

const configuration = z.object({ integrationId: z.string().uuid(), mode: z.enum(['link', 'decision']) }).strict()

/** Feishu-owned configuration, OAuth identity interpretation and private delivery. */
@Injectable()
@NotificationChannel('lark')
export class LarkNotificationChannel implements INotificationChannel {
  readonly configVersion = 1
  get label() {
    return notificationLabel('Channel')
  }
  constructor(private readonly transport: LarkChannelStrategy) {}

  async form(context: NotificationChannelContext) {
    const integrations = await context.integrations('lark')
    return {
      available: !!integrations.length,
      defaults: { integrationId: integrations[0]?.id ?? '', mode: 'link' },
      fields: [
        {
          key: 'integrationId',
          label: notificationLabel('Bot'),
          options: integrations.map((i) => ({
            value: i.id,
            label: { en_US: i.name, zh_Hans: i.name }
          }))
        },
        {
          key: 'mode',
          label: notificationLabel('ApprovalMethod'),
          options: [
            { value: 'link', label: notificationLabel('LinkApproval') },
            { value: 'decision', label: notificationLabel('CardApproval') }
          ]
        }
      ]
    }
  }
  async normalize(context: NotificationChannelContext, config: NotificationConfiguration, version: number) {
    const value = configuration.parse(config)
    if (version !== 1 || !(await context.integration(value.integrationId, 'lark')))
      throw new Error('lark_integration_unavailable')
    return { integrationId: value.integrationId, mode: value.mode }
  }
  async resolve(
    context: NotificationChannelContext,
    config: NotificationConfiguration
  ): Promise<NotificationDestination | null> {
    const integration = await context.integration(config.integrationId, 'lark')
    const binding = await context.identity('lark')
    if (!integration || !binding) return null
    const target =
      verifiedLarkRecipient(binding, integration.options?.appId) ??
      (await this.transport.resolvePrivateDestination(integration, binding.subjectId))
    if (!target) return null
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          binding.id,
          binding.subjectId,
          binding.updatedAt,
          integration.id,
          target.appId,
          target.recipient
        ])
      )
      .digest('hex')
    const decision = config.mode === 'decision'
    return {
      fingerprint,
      connectionId: integration.id,
      identity: { id: binding.id, updatedAt: binding.updatedAt },
      send: (message, attempt) =>
        this.transport.sendPrivateNotification(
          integration,
          target.recipient,
          [message.title, message.url].filter(Boolean).join('\n'),
          attempt
        ),
      ...(decision
        ? ({
            sendDecision: (card, attempt) =>
              this.transport.sendPrivateDecision(integration, target.recipient, card, attempt),
            acceptsReply: (reply) =>
              reply.sender.recipientId === target.recipient &&
              (!reply.sender.subjectId || reply.sender.subjectId === binding.subjectId),
            updateDecision: (message, status, label) =>
              this.transport.updatePrivateDecision(integration, message, status, localizedText(label))
          } satisfies Pick<NotificationDestination, 'sendDecision' | 'acceptsReply' | 'updateDecision'>)
        : {})
    }
  }
  acceptsInbound(evidence: NotificationInboundEvidence, reply: PrivateDecisionReply) {
    return (
      evidence.adapter === 'lark.inbound' &&
      evidence.subject.kind === 'lark-chat' &&
      evidence.subject.key === reply.chatId &&
      evidence.eventType === (reply.input.type === 'button' ? 'lark.card.action' : 'lark.message.received')
    )
  }
}

/** Only a confirmed OAuth identity for the same application can bypass directory lookup. */
export function verifiedLarkRecipient(binding: Pick<NotificationIdentity, 'subjectId' | 'profile'>, appId: unknown) {
  const profile = binding.profile
  if (
    !profile ||
    typeof appId !== 'string' ||
    !appId ||
    profile.appId !== appId ||
    profile.unionId !== binding.subjectId ||
    typeof profile.openId !== 'string' ||
    !profile.openId
  )
    return null
  return { appId, recipient: profile.openId }
}
