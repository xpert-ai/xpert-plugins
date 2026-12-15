import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { initI18n } from './i18n.js'
import type { NotificationChannelContext } from '@xpert-ai/plugin-sdk'
import { LarkNotificationChannel, verifiedLarkRecipient } from './lark-notification.channel.js'
jest.mock('./lark-channel.strategy.js', () => ({ LarkChannelStrategy: class {} }))

beforeAll(() => initI18n(join(__dirname, '..')))

function fixture() {
  const integration = { id: randomUUID(), name: 'Bot', provider: 'lark', options: { appId: 'app' } }
  const binding = {
    id: randomUUID(),
    subjectId: 'union',
    updatedAt: new Date(),
    profile: { appId: 'app', unionId: 'union', openId: 'open' }
  }
  const context: NotificationChannelContext = {
    recipient: { tenantId: 'tenant', organizationId: 'org', userId: 'user' },
    integration: jest.fn().mockResolvedValue(integration),
    integrations: jest.fn().mockResolvedValue([integration]),
    identity: jest.fn().mockResolvedValue(binding)
  }
  const transport = {
    resolvePrivateDestination: jest.fn().mockResolvedValue({ appId: 'app', recipient: 'directory-open' }),
    sendPrivateNotification: jest.fn().mockResolvedValue({ status: 'accepted', messageId: 'message' }),
    sendPrivateDecision: jest.fn(),
    updatePrivateDecision: jest.fn()
  }
  return { integration, binding, context, transport, channel: new LarkNotificationChannel(transport as never) }
}
it('keeps Feishu fields and allowed integrations in its plugin descriptor', async () => {
  const f = fixture()
  const form = await f.channel.form(f.context)
  expect(f.channel.label).toEqual({ en_US: 'Feishu private chat', zh_Hans: '飞书私聊' })
  expect(form.fields[1].label).toEqual({ en_US: 'Approval method', zh_Hans: '审批方式' })
  expect(form.fields.map((field) => field.key)).toEqual(['integrationId', 'mode'])
  expect(form.fields[0].options).toEqual([{ value: f.integration.id, label: { en_US: 'Bot', zh_Hans: 'Bot' } }])
  await expect(
    f.channel.normalize(f.context, { integrationId: f.integration.id, mode: 'decision' }, 1)
  ).resolves.toEqual({ integrationId: f.integration.id, mode: 'decision' })
  await expect(
    f.channel.normalize(f.context, { integrationId: f.integration.id, mode: 'decision' }, 2)
  ).rejects.toThrow()
})
it('uses only a confirmed OAuth profile for this app and falls back to verified directory resolution', async () => {
  const f = fixture()
  expect(verifiedLarkRecipient(f.binding, 'another-app')).toBeNull()
  expect(verifiedLarkRecipient({ ...f.binding, subjectId: 'another-union' }, 'app')).toBeNull()
  const destination = await f.channel.resolve(f.context, { integrationId: f.integration.id, mode: 'decision' })
  expect(f.transport.resolvePrivateDestination).not.toHaveBeenCalled()
  const reply = {
    parentId: 'message',
    chatId: 'chat',
    sender: { recipientId: 'open', subjectId: 'union' },
    input: { type: 'quoted_text' as const, text: '确认' }
  }
  expect(destination!.acceptsReply!(reply)).toBe(true)
  expect(destination!.acceptsReply!({ ...reply, sender: { recipientId: 'other' } })).toBe(false)
  expect(destination!.acceptsReply!({ ...reply, sender: { recipientId: 'open', subjectId: 'other' } })).toBe(false)
  f.binding.profile.appId = 'another-app'
  await f.channel.resolve(f.context, { integrationId: f.integration.id, mode: 'link' })
  expect(f.transport.resolvePrivateDestination).toHaveBeenCalledWith(f.integration, 'union')
})
it('keeps link mode non-interactive and carries the platform attempt to the outbound transport', async () => {
  const f = fixture()
  const target = await f.channel.resolve(f.context, { integrationId: f.integration.id, mode: 'link' })
  expect(target!.sendDecision).toBeUndefined()
  await target!.send({ title: 'Approve', url: 'https://host/chat' }, 'attempt')
  expect(f.transport.sendPrivateNotification).toHaveBeenCalledWith(
    f.integration,
    'open',
    'Approve\nhttps://host/chat',
    'attempt'
  )
})
