import type { ICopilotModel } from '@xpert-ai/contracts'
import { GeminiProviderStrategy } from '../provider.strategy.js'
import { Gemini4ChatModel, gemini4Models } from './gemini4.js'
import { GeminiLargeLanguageModel } from './llm.js'
import { buildGeminiInvocationParams, isGeminiThinkingLevelModel, normalizeGeminiThinkingLevel } from './model-parameters.js'

function createCopilotModel(model: string, options: Record<string, unknown>): ICopilotModel {
  return {
    model,
    options,
    copilot: {
      modelProvider: {
        credentials: {
          google_api_key: 'test-key',
        },
      },
    },
  } as unknown as ICopilotModel
}

describe('Gemini model parameters', () => {
  it('maps thinking options into generation config for legacy models without a thinking-level profile', () => {
    expect(
      buildGeminiInvocationParams(
        {},
        {
          temperature: 1,
          max_output_tokens: 8192,
          thinking_mode: true,
          thinking_budget: 4096,
          thinking_level: 'High',
          include_thoughts: true,
        },
        'gemini-2.5-flash-lite'
      )
    ).toMatchObject({
      generationConfig: {
        temperature: 1,
        maxOutputTokens: 8192,
        thinkingConfig: {
          thinkingBudget: 4096,
          thinkingLevel: 'HIGH',
          includeThoughts: true,
        },
      },
    })
  })

  it('uses a zero budget when thinking is disabled on legacy models', () => {
    expect(
      buildGeminiInvocationParams({}, { thinking_mode: false, thinking_budget: 4096 }, 'gemini-2.5-flash-lite')
    ).toMatchObject({
      generationConfig: {
        thinkingConfig: {
          thinkingBudget: 0,
        },
      },
    })
  })

  it('adds enabled built-in tools without dropping function tools', () => {
    const functionTool = { functionDeclarations: [{ name: 'lookup' }] }
    const params = buildGeminiInvocationParams(
      { tools: [functionTool] },
      { grounding: true, url_context: true, code_execution: true }
    )

    expect(params.tools).toEqual([
      functionTool,
      { googleSearch: {} },
      { urlContext: {} },
      { codeExecution: {} },
    ])
  })

  it.each([
    ['gemini-helium', 'Minimal', 'MINIMAL'],
    ['gemini-3.5-flash-lite', 'Minimal', 'MINIMAL'],
    ['gemini-3.8-flash', 'Minimal', 'LOW'],
    ['gemini-4-carbon', 'Minimal', 'LOW'],
    ['gemini-4-carbon', 'Xhigh', 'HIGH'],
    ['gemini-3.8-flash', 'Xhigh', 'HIGH'],
    ['gemini-3.5-flash-lite', 'Xhigh', 'HIGH'],
    ['gemini-4-neon', 'Xhigh', 'XHIGH'],
    ['gemini-4-hydrogen', 'Xhigh', 'XHIGH'],
    ['gemini-4-argon', 'Xhigh', 'HIGH'],
    ['gemini-2.5-pro', 'Minimal', 'LOW'],
    ['gemini-2.5-flash', 'Xhigh', 'HIGH'],
    ['gemini-flash-latest', 'Minimal', 'LOW'],
    ['gemini-flash-lite-latest', 'Minimal', 'MINIMAL'],
  ] as const)('normalizes %s thinking level %s to %s', (model, input, expected) => {
    expect(isGeminiThinkingLevelModel(model)).toBe(true)
    expect(normalizeGeminiThinkingLevel(model, input)).toBe(expected)
  })

  it('strips sampling parameters and thinkingBudget on thinking-level models', () => {
    const params = buildGeminiInvocationParams(
      {},
      {
        temperature: 0.7,
        top_p: 0.9,
        top_k: 40,
        max_output_tokens: 4096,
        thinking_budget: 2048,
        thinking_level: 'Minimal',
        include_thoughts: true,
      },
      'gemini-3.8-flash'
    )

    expect(params.generationConfig).toEqual({
      maxOutputTokens: 4096,
      thinkingConfig: {
        thinkingLevel: 'LOW',
        includeThoughts: true,
      },
    })
  })

  it.each([
    ['gemini-helium', 'MINIMAL'],
    ['gemini-3.5-flash-lite', 'MINIMAL'],
    ['gemini-3.8-flash', 'LOW'],
    ['gemini-4-carbon', 'LOW'],
    ['gemini-4-neon', 'LOW'],
  ] as const)('maps legacy thinking_mode: false on %s to %s', (model, expectedLevel) => {
    const params = buildGeminiInvocationParams({}, { thinking_mode: false, thinking_budget: 0 }, model)
    expect(params.generationConfig).toEqual({
      thinkingConfig: {
        thinkingLevel: expectedLevel,
      },
    })
  })

  it('routes active and rerouted models through Gemini4ChatModel and keeps gemini-2.5-flash-lite legacy', () => {
    const llm = new GeminiLargeLanguageModel(new GeminiProviderStrategy())
    const expectedRouted = [
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-helium',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-4-argon',
      'gemini-4-hydrogen',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
    ]

    for (const modelId of expectedRouted) {
      expect(gemini4Models.has(modelId)).toBe(true)
      const chat = llm.getChatModel(
        createCopilotModel(modelId, { temperature: 0.8, top_p: 0.9, top_k: 20, thinking_budget: 1024 })
      )
      expect(chat).toBeInstanceOf(Gemini4ChatModel)
      expect(chat.temperature).toBeUndefined()
      expect(chat.topP).toBeUndefined()
      expect(chat.topK).toBeUndefined()
    }

    const legacyChat = llm.getChatModel(
      createCopilotModel('gemini-2.5-flash-lite', { temperature: 0.8, top_p: 0.9, top_k: 20, thinking_budget: 1024 })
    )
    expect(legacyChat).not.toBeInstanceOf(Gemini4ChatModel)
    expect(legacyChat.temperature).toBe(0.8)
    expect(legacyChat.topP).toBe(0.9)
    expect(legacyChat.topK).toBe(20)
    expect(legacyChat.invocationParams({})).toMatchObject({
      generationConfig: {
        temperature: 0.8,
        topP: 0.9,
        topK: 20,
        thinkingConfig: { thinkingBudget: 1024 },
      },
    })
  })
})
