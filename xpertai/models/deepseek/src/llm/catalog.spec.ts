import { DeepSeekProviderStrategy } from '../provider.strategy.js'
import { DeepSeekLargeLanguageModel } from './llm.js'

describe('DeepSeek model catalog', () => {
  const provider = new DeepSeekProviderStrategy()
  const modelManager = new DeepSeekLargeLanguageModel(provider)
  const models = modelManager.predefinedModels()

  it('exposes V4.1 Flash and V4 Pro as active while deprecating retired Flash aliases', () => {
    expect(models.map((model) => model.model)).toEqual([
      'deepseek-flash',
      'deepseek-v4-flash',
      'deepseek-v4-flash-vision-exp',
      'deepseek-v4-pro'
    ])
    expect(models.find((candidate) => candidate.model === 'deepseek-flash')?.deprecated).not.toBe(true)
    expect(models.find((candidate) => candidate.model === 'deepseek-v4-pro')?.deprecated).not.toBe(true)
    expect(models.find((candidate) => candidate.model === 'deepseek-v4-flash')?.deprecated).toBe(true)
    expect(models.find((candidate) => candidate.model === 'deepseek-v4-flash-vision-exp')?.deprecated).toBe(true)
  })

  it('declares retired Flash alias capabilities aligned with DeepSeek-V4.1-Flash-1214 routing', () => {
    for (const alias of ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']) {
      const model = models.find((candidate) => candidate.model === alias)

      expect(model).toMatchObject({
        deprecated: true,
        features: expect.arrayContaining(['vision', 'agent-thought', 'tool-call', 'multi-tool-call', 'stream-tool-call']),
        model_properties: { mode: 'chat', context_size: 1048576 }
      })
      expect(model?.parameter_rules?.find((rule) => rule.name === 'max_tokens')).toMatchObject({ max: 393216 })
      expect(model?.parameter_rules?.find((rule) => rule.name === 'reasoning_effort')).toMatchObject({
        options: ['low', 'high', 'max']
      })
    }
  })

  it('validates provider credentials with deepseek-flash', async () => {
    const credentials = { api_key: 'test-key', endpoint_url: '' }
    const validateCredentials = jest.spyOn(modelManager, 'validateCredentials').mockResolvedValueOnce()

    await provider.validateProviderCredentials(credentials)

    expect(validateCredentials).toHaveBeenCalledWith('deepseek-flash', credentials)
    validateCredentials.mockRestore()
  })

  it('declares V4.1 Flash and V4 Pro context, output, vision, and thinking controls', () => {
    const flash = models.find((candidate) => candidate.model === 'deepseek-flash')
    expect(flash).toMatchObject({
      features: expect.arrayContaining(['vision', 'agent-thought', 'tool-call', 'multi-tool-call', 'stream-tool-call']),
      model_properties: { mode: 'chat', context_size: 1048576 }
    })
    expect(flash?.parameter_rules?.find((rule) => rule.name === 'max_tokens')).toMatchObject({ default: 65536, max: 393216 })
    expect(flash?.parameter_rules?.find((rule) => rule.name === 'top_p')).toMatchObject({ default: 1, min: 0.95, max: 1 })
    expect(flash?.parameter_rules?.find((rule) => rule.name === 'reasoning_effort')).toMatchObject({
      default: 'high',
      options: ['low', 'high', 'max']
    })

    const pro = models.find((candidate) => candidate.model === 'deepseek-v4-pro')
    expect(pro).toMatchObject({
      model_properties: { mode: 'chat', context_size: 1048576 }
    })
    expect(pro?.parameter_rules?.find((rule) => rule.name === 'max_tokens')).toMatchObject({ max: 393216 })
    expect(pro?.parameter_rules?.find((rule) => rule.name === 'reasoning_effort')).toMatchObject({
      default: 'high',
      options: ['low', 'high', 'max']
    })
  })

  it.each([
    ['deepseek-flash', { cacheRead: 0.02, input: 1, output: 4 }, { cacheRead: 0.04, input: 2, output: 8 }],
    ['deepseek-v4-flash', { cacheRead: 0.02, input: 1, output: 4 }, { cacheRead: 0.04, input: 2, output: 8 }],
    [
      'deepseek-v4-flash-vision-exp',
      { cacheRead: 0.02, input: 1, output: 4 },
      { cacheRead: 0.04, input: 2, output: 8 }
    ],
    ['deepseek-v4-pro', { cacheRead: 0.15, input: 4.5, output: 13.5 }, { cacheRead: 0.3, input: 9, output: 27 }]
  ])('contains current recurring prices for %s', (modelName, offPeak, peak) => {
    const model = models.find((candidate) => candidate.model === modelName)
    const rules = model?.pricing && 'rules' in model.pricing ? model.pricing.rules : []
    const byWindow = (startTime?: string) => rules.filter((rule) => rule.daily_time_window?.start_time === startTime)

    expect(model?.pricing).toMatchObject({ currency: 'RMB', unit: '0.000001' })
    expect(byWindow(undefined)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ component: 'cache_read_input', unit_price: offPeak.cacheRead }),
        expect.objectContaining({ component: 'input', unit_price: offPeak.input }),
        expect.objectContaining({ component: 'output', unit_price: offPeak.output })
      ])
    )
    for (const [startTime, endTime] of [
      ['09:00', '12:00'],
      ['14:00', '18:00']
    ]) {
      expect(byWindow(startTime)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            component: 'cache_read_input',
            unit_price: peak.cacheRead,
            daily_time_window: { time_zone: 'Asia/Shanghai', start_time: startTime, end_time: endTime }
          }),
          expect.objectContaining({ component: 'input', unit_price: peak.input }),
          expect.objectContaining({ component: 'output', unit_price: peak.output })
        ])
      )
    }
  })
})
