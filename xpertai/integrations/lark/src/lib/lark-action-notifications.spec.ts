jest.mock('./event-journal.js', () => ({ journal: null }))
import { LarkEventIngress } from './lark-event-ingress.js'
import { join } from 'node:path'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { initI18n } from './i18n.js'
import { privateDecisionContent, privateDecisionFeedback } from './private-decision.js'

beforeAll(() => initI18n(join(__dirname, '..')))
afterEach(() => jest.restoreAllMocks())

const integration = { id: 'integration', tenantId: 'tenant', organizationId: 'org' }
const event = { operator: { open_id: 'recipient' }, context: { open_chat_id: 'chat', open_message_id: 'card' },
  action: { tag: 'button', value: { action: 'human_decision', interactionId: 'a4d2d50b-6bad-47db-a821-655d13e50bbc', choice: 'approve' } } }

it('captures a verified card with no Assistant trigger, using a string-keyed host API', async () => {
  const capture = jest.fn().mockResolvedValue(true)
  const get = jest.fn().mockReturnValue({ capture })
  const ingress = new LarkEventIngress({} as never, { get } as never)
  expect(await ingress.capture(integration as never, 'card', event, 'event-id', true)).toBe(true)
  expect(get).toHaveBeenCalledWith('platform.notifications.channel-decisions.v2')
  expect(capture).toHaveBeenCalledWith({ tenantId: 'tenant', organizationId: 'org', integrationId: 'integration', channel: 'lark' }, {
    parentId: 'card', chatId: 'chat', sender: { recipientId: 'recipient', subjectId: undefined },
    input: { type: 'button', interactionId: event.action.value.interactionId, choice: 'approve' }
  }, 'event-id')
})
it('does not forward unverified callbacks or fabricated scope to the host', async () => {
  const get = jest.fn()
  const ingress = new LarkEventIngress({} as never, { get } as never)
  expect(await ingress.capture(integration as never, 'card', event, 'event-id', false)).toBe(false)
  expect(await ingress.capture({ id: 'integration' } as never, 'card', event, 'event-id', true)).toBe(false)
  expect(get).not.toHaveBeenCalled()
})
it('never acknowledges a failed durable capture', async () => {
  const ingress = new LarkEventIngress({} as never, { get: () => ({ capture: async () => { throw new Error('storage unavailable') } }) } as never)
  await expect(ingress.capture(integration as never, 'card', event, 'event-id', true)).rejects.toThrow('storage unavailable')
})
it('includes only safe platform links without changing decision payloads', () => {
  const card = { title: 'Approve plan', fields: [], decision: { type: 'human_decision' as const, schemaVersion: 1 as const, requestVersion: 1,
    choices: [{ key: 'approve', label: { en_US: 'Approve', zh_Hans: '通过' } }, { key: 'cancel', label: { en_US: 'Cancel', zh_Hans: '取消' } }] } }
  const safe = JSON.stringify(privateDecisionContent({ ...card, openUrl: 'https://xpert.example/chat?notification=id' }, 'attempt'))
  expect(safe).toContain('https://xpert.example/chat?notification=id')
  for (const openUrl of ['javascript:alert(1)', 'https://user:password@xpert.example/chat'])
    expect(JSON.stringify(privateDecisionContent({ ...card, openUrl }, 'attempt'))).not.toContain(openUrl)
})

it('renders catalog copy and business labels consistently for English, Chinese and fallback locales', () => {
  const language = jest.spyOn(RequestContext, 'getLanguageCode')
  const card = {
    title: 'User-authored title',
    fields: [{ label: { en_US: 'Project', zh_Hans: '项目' }, value: 'Example' }],
    decision: {
      type: 'human_decision' as const, schemaVersion: 1 as const, requestVersion: 1,
      choices: [
        { key: 'approve', replyCommand: 'yes', label: { en_US: 'Approve', zh_Hans: '通过' } },
        { key: 'cancel', label: { en_US: 'Cancel', zh_Hans: '取消' } }
      ]
    }
  }
  for (const [locale, choice, instructions, feedback] of [
    ['en-US', 'Approve', 'Choose an option', 'Recorded'],
    ['zh-Hans', '通过', '请选择', '已记录'],
    ['fr', 'Approve', 'Choose an option', 'Recorded'],
    ['zh-Hant', 'Approve', 'Choose an option', 'Recorded']
  ]) {
    language.mockReturnValue(locale)
    const content = JSON.stringify(privateDecisionContent(card, 'attempt'))
    expect(content).toContain(choice)
    expect(content).toContain(instructions)
    expect(content).toContain('User-authored title')
    expect(content).toContain('"choice":"approve"')
    expect(JSON.stringify(privateDecisionFeedback('recorded', choice))).toContain(feedback)
  }
})
