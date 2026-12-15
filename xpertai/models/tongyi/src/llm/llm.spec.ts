import { AiProviderRole } from '@xpert-ai/contracts'
import { calculateLLMUsagePrice, CredentialsValidateFailedError } from '@xpert-ai/plugin-sdk'
import { TongyiReasoningChatModel } from './chat-model.js'
import {
  applyTongyiExplicitCache,
  getTongyiPricingContext,
  resolveQwen38MaxReasoningEffort,
  TongyiLargeLanguageModel,
  toTongyiConfigurationWithExtraHeaders
} from './llm.js'
import { TongyiProviderStrategy } from '../provider.strategy.js'

function createCopilotModel(
  model: string,
  options: Record<string, unknown> = {}
): Parameters<TongyiLargeLanguageModel['getChatModel']>[0] {
  return {
    model,
    options,
    copilot: {
      role: AiProviderRole.Primary,
      modelProvider: {
        credentials: {
          dashscope_api_key: 'test-key'
        }
      }
    }
  }
}

describe('Tongyi DeepSeek V4.1 Flash', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
  const deepSeekV41FlashIds = ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-1214'] as const

  it.each([
    ['cn', '2026-12-15T07:59:59+08:00', 5.01],
    ['cn', '2026-12-15T08:00:00+08:00', 10.02],
    ['cn', '2026-12-15T22:00:00+08:00', 5.01],
    ['cn', '2026-12-13T12:00:00+08:00', 10.02],
    ['international', '2026-12-15T12:00:00+08:00', 10.95988],
    ['international', '2026-12-15T23:00:00+08:00', 5.47994]
  ])('uses region %s and the tariff at %s', (region, pricingTime, expected) => {
    for (const id of deepSeekV41FlashIds) {
      const model = manager.predefinedModels().find((entry) => entry.model === id)
      if (!model?.pricing || !('input' in model.pricing)) throw new Error('Missing DeepSeek token pricing')
      const charge = calculateLLMUsagePrice(model.pricing, {
        promptTokens: 1500000, completionTokens: 1000000, totalTokens: 2500000, cacheReadInputTokens: 500000
      }, { region, pricingTime })
      expect(charge.pricingStatus).toBe('priced')
      expect(charge.totalAmount).toBeCloseTo(Number(expected), 8)
    }
  })

  it('does not invent a price for an unknown custom endpoint region', () => {
    for (const id of deepSeekV41FlashIds) {
      const model = manager.predefinedModels().find((entry) => entry.model === id)
      if (!model?.pricing || !('input' in model.pricing)) throw new Error('Missing DeepSeek token pricing')
      expect(calculateLLMUsagePrice(model.pricing, { promptTokens: 10, completionTokens: 2, totalTokens: 12 }).pricingStatus)
        .toBe('unpriced')
    }
  })

  it('exposes and forwards the documented reasoning levels', () => {
    for (const id of ['deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-1214'] as const) {
      const schema = manager.predefinedModels().find((entry) => entry.model === id)
      expect(schema?.parameter_rules).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'reasoning_effort', type: 'string', options: ['low', 'high', 'max'] })
      ]))
      const model = manager.getChatModel(createCopilotModel(id, {
        reasoning_effort: 'high', enable_thinking: true, max_completion_tokens: 65536, response_format: 'json_object'
      }))
      expect(model.invocationParams()).toEqual(expect.objectContaining({
        reasoning_effort: 'high', enable_thinking: true, max_tokens: 65536, response_format: { type: 'json_object' }
      }))
    }
    const schemaBody = { name: 'receipt', schema: { type: 'object', properties: { id: { type: 'string' } } } }
    for (const id of deepSeekV41FlashIds) {
      const chat = manager.getChatModel(createCopilotModel(id, { response_format: 'json_schema', json_schema: JSON.stringify(schemaBody) }))
      expect(chat.invocationParams().response_format).toEqual({ type: 'json_schema', json_schema: schemaBody })
    }
    const qwen = manager.getChatModel(createCopilotModel('qwen4-max', { enable_thinking: false, reasoning_effort: 'high' }))
    expect(qwen.invocationParams()['reasoning_effort']).toBe('none')
    expect(() => manager.getChatModel(createCopilotModel('deepseek-v4.1-flash', { reasoning_effort: 25 })))
      .toThrow('reasoning_effort must be one of')
    expect(() => manager.getChatModel(createCopilotModel('deepseek-v4.1-flash-1214', { reasoning_effort: 25 })))
      .toThrow('reasoning_effort must be one of')
  })
})

describe('Qwen4-Max regional pricing', () => {
  it.each([
    ['cn', 35.25], ['international', 38.5555]
  ])('applies the %s tariff to cached input, uncached input and output', (region, expected) => {
    const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
    const schema = manager.predefinedModels().find(entry => entry.model === 'qwen4-max')
    if (!schema?.pricing || !('input' in schema.pricing)) throw new Error('Missing Qwen4-Max pricing')
    const charge = calculateLLMUsagePrice(schema.pricing, {
      promptTokens: 1000000, completionTokens: 1000000, totalTokens: 2000000, cacheReadInputTokens: 500000
    }, { region: String(region) })
    expect(charge.pricingStatus).toBe('priced')
    expect(charge.totalAmount).toBeCloseTo(Number(expected), 8)
  })
})

describe('getTongyiPricingContext', () => {
  it('uses explicit request mode and the selected DashScope endpoint', () => {
    expect(
      getTongyiPricingContext(
        { dashscope_api_key: 'test', use_international_endpoint: true },
        { enable_thinking: true }
      )
    ).toEqual({ mode: 'thinking', region: 'international' })

    expect(
      getTongyiPricingContext(
        { dashscope_api_key: 'test' },
        { enable_thinking: false }
      )
    ).toEqual({ mode: 'standard', region: 'cn' })
  })

  it('uses the default standard mode without inferring the region behind a custom endpoint', () => {
    expect(
      getTongyiPricingContext({ dashscope_api_key: 'test', api_host: 'proxy.example.com' })
    ).toEqual({ mode: 'standard', region: undefined })
  })

  it('honors an explicit region selection behind a custom endpoint', () => {
    expect(
      getTongyiPricingContext({
        dashscope_api_key: 'test',
        api_host: 'proxy.example.com',
        use_international_endpoint: true
      })
    ).toEqual({ mode: 'standard', region: 'international' })
  })

  it('ignores unobservable search add-on cost while preserving token pricing context', () => {
    const context = getTongyiPricingContext(
      { dashscope_api_key: 'test' },
      { enable_search: true }
    )

    expect(context).toEqual({ mode: 'standard', region: 'cn' })
    expect(context).not.toHaveProperty('unpricedAddOns')
  })
})

describe('applyTongyiExplicitCache', () => {
  it.each([
    'qwen3.8-27b',
    'qwen3.8-flash',
    'qwen3.8-max',
    'qwen3.7-max',
    'qwen3.7-flash',
    'qwen3.6-plus',
    'qwen3-max-preview',
    'qwen-plus-latest',
    'qwen3-coder-plus',
    'qwen3-vl-plus',
    'qwen-vl-max',
    'deepseek-v3.2',
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'kimi-k2.5',
    'glm-5.1'
  ])(
    'adds ephemeral cache control to %s system text content',
    (model) => {
      const request = {
        model,
        messages: [
          { role: 'system', content: 'Long stable system prompt' },
          { role: 'user', content: 'hi' }
        ]
      }

      const patched = applyTongyiExplicitCache(request, { model })

      expect(patched).not.toBe(request)
      expect(request.messages[0].content).toBe('Long stable system prompt')
      expect(patched.messages[0].content).toEqual([
        {
          type: 'text',
          text: 'Long stable system prompt',
          cache_control: { type: 'ephemeral' }
        }
      ])
    }
  )

  it('does not change other models', () => {
    const request = {
      model: 'qwen-long',
      messages: [{ role: 'system', content: 'Long stable system prompt' }]
    }

    expect(applyTongyiExplicitCache(request, { model: 'qwen-long' })).toBe(request)
  })

  it('does not add duplicate cache control', () => {
    const request = {
      model: 'qwen3.6-plus',
      messages: [
        {
          role: 'system',
          content: [
            {
              type: 'text',
              text: 'Long stable system prompt',
              cache_control: { type: 'ephemeral' }
            }
          ]
        }
      ]
    }

    expect(applyTongyiExplicitCache(request, { model: 'qwen3.6-plus' })).toBe(request)
  })
})

describe('Tongyi China-region explicit-cache pricing', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
  const models = manager.predefinedModels()
  const explicitlyCachedModels = [
    'qwen3.8-27b',
    'qwen3.8-max',
    'qwen3.7-max',
    'qwen3-max',
    'qwen3-max-preview',
    'qwen3.7-plus',
    'qwen3.6-plus',
    'qwen3.5-plus',
    'qwen-plus',
    'qwen-plus-latest',
    'qwen3.6-flash',
    'qwen3.5-flash',
    'qwen-flash',
    'qwen3-coder-plus',
    'qwen3-vl-plus',
    'qwen3-vl-flash',
    'qwen-vl-max',
    'qwen-vl-plus',
    'deepseek-v3.2',
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'kimi-k2.5',
    'glm-5.1'
  ]

  it('preserves the official qwen3.7-flash explicit-cache prices', () => {
    const model = models.find((candidate) => candidate.model === 'qwen3.7-flash')
    const rules = model?.pricing && 'rules' in model.pricing ? model.pricing.rules ?? [] : []

    expect(rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ component: 'input', unit_price: 0.2, max_input_tokens: 32000, region: 'cn' }),
      expect.objectContaining({ component: 'input', unit_price: 0.6, min_input_tokens: 32001, max_input_tokens: 256000, region: 'cn' }),
      expect.objectContaining({ component: 'input', unit_price: 1.2, min_input_tokens: 256001, max_input_tokens: 1000000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 0.02, max_input_tokens: 32000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 0.06, min_input_tokens: 32001, max_input_tokens: 256000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 0.12, min_input_tokens: 256001, max_input_tokens: 1000000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_write_input', unit_price: 0.25, max_input_tokens: 32000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_write_input', unit_price: 0.75, min_input_tokens: 32001, max_input_tokens: 256000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_write_input', unit_price: 1.5, min_input_tokens: 256001, max_input_tokens: 1000000, region: 'cn' })
    ]))
  })

  it.each(explicitlyCachedModels)('uses the supplied explicit-cache ratios for %s', (modelName) => {
    const model = models.find((candidate) => candidate.model === modelName)
    const rules = model?.pricing && 'rules' in model.pricing ? model.pricing.rules ?? [] : []
    const inputs = rules.filter((rule) => rule.component === 'input' && rule.region === 'cn')
    const reads = rules.filter((rule) => rule.component === 'cache_read_input' && rule.region === 'cn')
    const writes = rules.filter((rule) => rule.component === 'cache_write_input' && rule.region === 'cn')

    expect(inputs.length).toBeGreaterThan(0)
    expect(reads).toHaveLength(inputs.length)
    expect(writes).toHaveLength(inputs.length)

    for (const input of inputs) {
      const sameTier = (rule: (typeof rules)[number]) =>
        rule.min_input_tokens === input.min_input_tokens && rule.max_input_tokens === input.max_input_tokens
      expect(reads.find(sameTier)?.unit_price).toBeCloseTo(Number(input.unit_price) * 0.1, 8)
      expect(writes.find(sameTier)?.unit_price).toBeCloseTo(Number(input.unit_price) * 1.25, 8)
    }
  })

  it.each(explicitlyCachedModels)('prices standard, cache-read, cache-write, and output usage for %s', (modelName) => {
    const usage = (manager as any).calcResponseUsage(
      modelName,
      {},
      1_000,
      100,
      0,
      {
        promptTokens: 1_000,
        completionTokens: 100,
        totalTokens: 1_100,
        cacheReadInputTokens: 100,
        cacheWriteInputTokens: 100
      },
      { region: 'cn', mode: 'standard' }
    )

    expect(usage.pricingStatus).toBe('priced')
    expect(usage.pricingBreakdown).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ component: 'input', pricingStatus: 'priced' }),
        expect.objectContaining({ component: 'cache_read_input', pricingStatus: 'priced' }),
        expect.objectContaining({ component: 'cache_write_input', pricingStatus: 'priced' }),
        expect.objectContaining({ component: 'output', pricingStatus: 'priced' })
      ])
    )
  })
})

describe('Tongyi Qwen3.8 Flash catalog', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
  const model = manager.predefinedModels().find((candidate) => candidate.model === 'qwen3.8-flash')

  it('forwards output limits, thinking controls and a complete JSON Schema', () => {
    const schema = { name: 'answer', schema: { type: 'object', properties: { answer: { type: 'string' } } } }
    const chat = manager.getChatModel(createCopilotModel('qwen3.8-flash', {
      max_completion_tokens: 32768, enable_thinking: true, thinking_budget: 4096,
      response_format: 'json_schema', json_schema: JSON.stringify(schema)
    }))
    expect(chat.maxTokens).toBe(32768)
    expect(chat.modelKwargs).toEqual(expect.objectContaining({
      enable_thinking: true, thinking_budget: 4096,
      response_format: { type: 'json_schema', json_schema: schema }
    }))
  })

  it('rejects an invalid structured-output schema before calling the provider', () => {
    expect(() => manager.getChatModel(createCopilotModel('qwen3.8-flash', {
      response_format: 'json_schema', json_schema: '[]'
    }))).toThrow('JSON Schema must be an object')
  })

  it('preserves legacy output limits and JSON object mode', () => {
    const chat = manager.getChatModel(createCopilotModel('qwen-plus', {
      max_tokens: 2048, response_format: 'json_object'
    }))
    expect(chat.maxTokens).toBe(2048)
    expect(chat.modelKwargs?.response_format).toEqual({ type: 'json_object' })
  })

  it('loads multimodal capabilities and the Dify output and thinking limits', () => {
    expect(model?.features).toEqual(expect.arrayContaining(['vision', 'video', 'structured-output', 'multi-tool-call']))
    expect(model?.model_properties?.context_size).toBe(1000000)
    expect(model?.parameter_rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'max_completion_tokens', max: 131072 }),
      expect.objectContaining({ name: 'enable_thinking', default: false }),
      expect.objectContaining({ name: 'thinking_budget', max: 262144 }),
      expect.objectContaining({ name: 'response_format', options: ['text', 'json_object', 'json_schema'] })
    ]))
  })

  it.each([
    { region: 'cn', prices: [0.8, 2.7, 0.1, 1.25] },
    { region: 'international', prices: [1.094, 3.427, 0.117, 1.458] }
  ])('preserves official prices including non-proportional cache rates in $region', ({ region, prices }) => {
    const rules = model?.pricing && 'rules' in model.pricing ? model.pricing.rules ?? [] : []
    const components = ['input', 'output', 'cache_read_input', 'cache_write_input']
    expect(rules.filter((rule) => rule.region === region)).toEqual(
      components.map((component, index) => expect.objectContaining({
        component, region, unit_price: prices[index], unit_size: 1000000
      }))
    )
  })
})

describe('Tongyi Qwen open model catalog', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
  const models = manager.predefinedModels()
  const qwen3827b = models.find((candidate) => candidate.model === 'qwen3.8-27b')
  const qwen3635b = models.find((candidate) => candidate.model === 'qwen3.6-35b-a3b')

  it('publishes qwen3.8-27b multimodal limits and official explicit-cache prices', () => {
    expect(qwen3827b?.features).toEqual(expect.arrayContaining([
      'vision', 'video', 'structured-output', 'multi-tool-call'
    ]))
    expect(qwen3827b?.model_properties?.context_size).toBe(1000000)
    expect(qwen3827b?.parameter_rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'max_completion_tokens', max: 131072 }),
      expect.objectContaining({ name: 'enable_thinking', default: false }),
      expect.objectContaining({ name: 'thinking_budget', max: 262144 }),
      expect.objectContaining({ name: 'response_format', options: ['text', 'json_object', 'json_schema'] })
    ]))
    const rules = qwen3827b?.pricing && 'rules' in qwen3827b.pricing ? qwen3827b.pricing.rules ?? [] : []
    expect(rules.filter((rule) => rule.region === 'cn')).toEqual([
      expect.objectContaining({ component: 'input', unit_price: 3, unit_size: 1000000 }),
      expect.objectContaining({ component: 'output', unit_price: 12, unit_size: 1000000 }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 0.3, unit_size: 1000000 }),
      expect.objectContaining({ component: 'cache_write_input', unit_price: 3.75, unit_size: 1000000 })
    ])
    expect(rules.filter((rule) => rule.region === 'international')).toEqual([
      expect.objectContaining({ component: 'input', unit_price: 3.646, unit_size: 1000000 }),
      expect.objectContaining({ component: 'output', unit_price: 21.875, unit_size: 1000000 }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 0.365, unit_size: 1000000 }),
      expect.objectContaining({ component: 'cache_write_input', unit_price: 4.557, unit_size: 1000000 })
    ])
  })

  it('publishes qwen3.6-35b-a3b without context-cache prices', () => {
    expect(qwen3635b?.features).toEqual(expect.arrayContaining([
      'vision', 'video', 'structured-output', 'multi-tool-call'
    ]))
    expect(qwen3635b?.model_properties?.context_size).toBe(262144)
    expect(qwen3635b?.parameter_rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'max_tokens', max: 65536 }),
      expect.objectContaining({ name: 'enable_thinking', default: false }),
      expect.objectContaining({ name: 'thinking_budget', max: 131072 }),
      expect.objectContaining({ name: 'response_format', options: ['text', 'json_object'] })
    ]))
    const rules = qwen3635b?.pricing && 'rules' in qwen3635b.pricing ? qwen3635b.pricing.rules ?? [] : []
    expect(rules.map((rule) => rule.component)).toEqual(['input', 'output', 'input', 'output'])
    expect(rules.filter((rule) => rule.region === 'cn')).toEqual([
      expect.objectContaining({ component: 'input', unit_price: 1.8, unit_size: 1000000 }),
      expect.objectContaining({ component: 'output', unit_price: 10.8, unit_size: 1000000 })
    ])
    expect(rules.filter((rule) => rule.region === 'international')).toEqual([
      expect.objectContaining({ component: 'input', unit_price: 2.810325, unit_size: 1000000 }),
      expect.objectContaining({ component: 'output', unit_price: 16.86195, unit_size: 1000000 })
    ])
  })

  it('does not attach explicit cache control to qwen3.6-35b-a3b', () => {
    const request = {
      model: 'qwen3.6-35b-a3b',
      messages: [{ role: 'system', content: 'Long stable system prompt' }]
    }
    expect(applyTongyiExplicitCache(request, { model: 'qwen3.6-35b-a3b' })).toBe(request)
  })
})

describe('Tongyi Kimi K3 catalog', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
  const model = manager.predefinedModels().find((candidate) => candidate.model === 'kimi-k3')

  it('matches the Dify model schema and official Alibaba Cloud regional pricing', () => {
    expect(model).toBeDefined()
    expect(model?.features).toEqual([
      'vision',
      'video',
      'structured-output',
      'agent-thought',
      'tool-call',
      'multi-tool-call',
      'stream-tool-call'
    ])
    expect(model?.model_properties?.context_size).toBe(1048576)

    const maxCompletionTokens = model?.parameter_rules?.find(
      (rule) => rule.name === 'max_completion_tokens'
    )
    expect(maxCompletionTokens).toEqual(expect.objectContaining({
      default: 131072,
      min: 1,
      max: 1048576
    }))

    const rules = model?.pricing && 'rules' in model.pricing ? model.pricing.rules ?? [] : []
    expect(rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ component: 'input', unit_price: 20, unit_size: 1000000, region: 'cn' }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 2, unit_size: 1000000, region: 'cn' }),
      expect.objectContaining({ component: 'output', unit_price: 100, unit_size: 1000000, region: 'cn' }),
      expect.objectContaining({ component: 'input', unit_price: 21.875, unit_size: 1000000, region: 'international' }),
      expect.objectContaining({ component: 'cache_read_input', unit_price: 2.188, unit_size: 1000000, region: 'international' }),
      expect.objectContaining({ component: 'output', unit_price: 109.376, unit_size: 1000000, region: 'international' })
    ]))
  })

  it('does not expose the unsupported common temperature parameter', () => {
    const kimiRuleNames = manager.getParameterRules('kimi-k3', {}).map((rule) => rule.name)
    const qwenRuleNames = manager.getParameterRules('qwen-plus', {}).map((rule) => rule.name)

    expect(kimiRuleNames).not.toContain('temperature')
    expect(kimiRuleNames).toContain('maxRetries')
    expect(qwenRuleNames).toContain('temperature')
  })

  it('drops persisted sampling and thinking overrides from Kimi K3 requests', () => {
    const chatModel = manager.getChatModel(
      createCopilotModel('kimi-k3', {
        temperature: 0.2,
        top_p: 0.8,
        frequency_penalty: 0.1,
        enable_thinking: false,
        thinking_budget: 1024,
        reasoning_effort: 'low',
        max_tokens: 2048,
        response_format: 'json_object'
      })
    )

    const params = chatModel.invocationParams()
    expect(params.temperature).toBeUndefined()
    expect(params.top_p).toBeUndefined()
    expect(params.frequency_penalty).toBeUndefined()
    expect(params['enable_thinking']).toBeUndefined()
    expect(params['thinking_budget']).toBeUndefined()
    expect(params['reasoning_effort']).toBeUndefined()
    expect(params.max_tokens).toBe(2048)
    expect(params['response_format']).toEqual({ type: 'json_object' })
  })

  it('sends reasoning_effort none when qwen3.8-max thinking is disabled', () => {
    const chatModel = manager.getChatModel(
      createCopilotModel('qwen3.8-max', {
        enable_thinking: false,
        reasoning_effort: 'xhigh',
        thinking_budget: 4096
      })
    )

    expect(chatModel.invocationParams()).toEqual(expect.objectContaining({
      enable_thinking: false,
      reasoning_effort: 'none'
    }))
    expect(chatModel.invocationParams()['thinking_budget']).toBeUndefined()
    expect(resolveQwen38MaxReasoningEffort('qwen3.8-max-2026-09-02', false, 'medium')).toBe('none')
  })

  it('keeps the selected qwen3.8-max reasoning effort while thinking stays enabled', () => {
    const chatModel = manager.getChatModel(
      createCopilotModel('qwen3.8-max', {
        enable_thinking: true,
        reasoning_effort: 'low'
      })
    )

    expect(chatModel.invocationParams()).toEqual(expect.objectContaining({
      enable_thinking: true,
      reasoning_effort: 'low'
    }))
  })

  it('preserves sampling and thinking overrides for other Tongyi models', () => {
    const chatModel = manager.getChatModel(
      createCopilotModel('qwen-plus', {
        temperature: 0.2,
        top_p: 0.8,
        frequency_penalty: 0.1,
        enable_thinking: false,
        thinking_budget: 1024,
        reasoning_effort: 'low'
      })
    )

    expect(chatModel.invocationParams()).toEqual(expect.objectContaining({
      temperature: 0.2,
      top_p: 0.8,
      frequency_penalty: 0.1,
      enable_thinking: false,
      thinking_budget: 1024,
      reasoning_effort: 'low'
    }))
  })
})

describe('Tongyi Zhipu GLM-5.3 catalog', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
  const models = manager.predefinedModels()
  const glm53 = models.find((candidate) => candidate.model === 'ZHIPU/GLM-5.3')
  const glm53Flash = models.find((candidate) => candidate.model === 'ZHIPU/GLM-5.3-Flash')

  it('uses the Alibaba Cloud model IDs and published Beijing pricing', () => {
    expect(glm53).toBeDefined()
    expect(glm53Flash).toBeDefined()
    expect(glm53?.model_properties?.context_size).toBe(1000000)
    expect(glm53Flash?.model_properties?.context_size).toBe(1000000)
    expect(glm53Flash?.features).toEqual(expect.arrayContaining(['vision', 'video']))
    expect(glm53?.parameter_rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'max_tokens', default: 65536, max: 131072 }),
      expect.objectContaining({ name: 'reasoning_effort', default: 'max', options: ['low', 'high', 'max'] })
    ]))

    const regularRules = glm53?.pricing && 'rules' in glm53.pricing ? glm53.pricing.rules ?? [] : []
    expect(regularRules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ component: 'input', unit_price: 8, unit_size: 1000000, region: 'cn' }),
        expect.objectContaining({ component: 'cache_read_input', unit_price: 2, unit_size: 1000000, region: 'cn' }),
        expect.objectContaining({ component: 'output', unit_price: 28, unit_size: 1000000, region: 'cn' })
      ])
    )

    const flashRules = glm53Flash?.pricing && 'rules' in glm53Flash.pricing ? glm53Flash.pricing.rules ?? [] : []
    expect(flashRules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ component: 'input', unit_price: 0.8, unit_size: 1000000, region: 'cn' }),
        expect.objectContaining({ component: 'cache_read_input', unit_price: 0.2, unit_size: 1000000, region: 'cn' }),
        expect.objectContaining({ component: 'output', unit_price: 2.8, unit_size: 1000000, region: 'cn' })
      ])
    )
  })

  it.each(['low', 'high', 'max'])('forwards GLM-5.3 reasoning effort %s', (effort) => {
    for (const model of ['ZHIPU/GLM-5.3', 'ZHIPU/GLM-5.3-Flash']) {
      const chatModel = manager.getChatModel(createCopilotModel(model, { reasoning_effort: effort }))
      expect(chatModel.invocationParams()['reasoning_effort']).toBe(effort)
    }
  })
})

describe('toTongyiConfigurationWithExtraHeaders', () => {
  it('keeps the original configuration when extra headers are empty', () => {
    const configuration = {
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1'
    }

    expect(toTongyiConfigurationWithExtraHeaders(configuration, '')).toBe(configuration)
    expect(toTongyiConfigurationWithExtraHeaders(configuration, '   ')).toBe(configuration)
    expect(toTongyiConfigurationWithExtraHeaders(configuration, undefined)).toBe(configuration)
  })

  it('adds parsed extra headers only when configured', () => {
    const configuration = {
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1'
    }

    expect(
      toTongyiConfigurationWithExtraHeaders(configuration, '{"x-dashscope-workspace":"workspace-1"}')
    ).toEqual({
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      defaultHeaders: {
        'x-dashscope-workspace': 'workspace-1'
      }
    })
  })

  it('rejects extra headers that would override core request headers', () => {
    expect(() =>
      toTongyiConfigurationWithExtraHeaders({}, '{"Authorization":"Bearer other"}')
    ).toThrow("Extra header 'Authorization' is reserved")
  })
})

describe('Tongyi translation options', () => {
  const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())

  it('forwards qwen-mt-flash source, target, and domain hints', () => {
    const model = manager.getChatModel(createCopilotModel('qwen-mt-flash', {
      source_lang: 'English',
      target_lang: 'Chinese',
      domains: 'Technical documentation'
    }))

    expect(model.modelKwargs).toEqual(expect.objectContaining({
      translation_options: {
        source_lang: 'English',
        target_lang: 'Chinese',
        domains: 'Technical documentation'
      }
    }))
  })

  it('omits translation options when the model does not set them', () => {
    const model = manager.getChatModel(createCopilotModel('qwen3.8-flash'))

    expect(model.modelKwargs).not.toHaveProperty('translation_options')
  })
})

describe('TongyiLargeLanguageModel.validateCredentials', () => {
  it('wraps upstream 401 errors in CredentialsValidateFailedError', async () => {
    const manager = new TongyiLargeLanguageModel(new TongyiProviderStrategy())
    const upstream401 = Object.assign(new Error('401 Invalid API-key provided.'), { status: 401 })
    const invokeSpy = jest.spyOn(TongyiReasoningChatModel.prototype, 'invoke').mockRejectedValueOnce(upstream401)

    try {
      await expect(
        manager.validateCredentials('qwen3.7-plus', {
          dashscope_api_key: 'sk-sp-invalid',
          credential_mode: 'token_plan'
        })
      ).rejects.toBeInstanceOf(CredentialsValidateFailedError)
    } finally {
      invokeSpy.mockRestore()
    }
  })
})
