import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { GeminiProviderStrategy } from '../provider.strategy.js'
import { GeminiLargeLanguageModel } from './llm.js'

const expectedModels = [
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-helium',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
]

const removedModels = [
  'gemini-4-argon',
  'gemini-4-hydrogen',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash-image',
  'gemini-2.5-flash-preview-04-17',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-exp-1114',
  'gemini-exp-1121',
  'gemini-exp-1206',
]

describe('Gemini current model catalog', () => {
  const provider = new GeminiProviderStrategy()
  const llm = new GeminiLargeLanguageModel(provider)

  it('loads only the five active December 2026 presets in order without duplicates or removed models', () => {
    const schemas = llm.predefinedModels()
    const ids = schemas.map(schema => schema.model)
    expect(ids).toEqual(expectedModels)
    expect(new Set(ids).size).toBe(ids.length)
    for (const removed of removedModels) {
      expect(ids).not.toContain(removed)
    }
    for (const schema of schemas) {
      expect(schema.deprecated).not.toBe(true)
    }
  })

  it.each([
    ['gemini-4-carbon', '4', '20', 4, 20, 0.2],
    ['gemini-4-neon', '3', '15', 3, 15, 0.15],
    ['gemini-helium', '1.5', '7.5', 1.5, 7.5, 0.075],
    ['gemini-3.8-flash', '0.75', '3.75', 0.75, 3.75, 0.075],
    ['gemini-3.5-flash-lite', '0.30', '2.50', 0.3, 2.5, 0.03],
  ] as const)(
    'reports expected December 2026 pricing for %s',
    (modelId, input, output, ruleInput, ruleOutput, ruleCacheRead) => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 23))
      try {
        const schema = llm.predefinedModels().find(item => item.model === modelId)
        expect(schema?.pricing).toMatchObject({
          input,
          output,
          currency: 'USD',
          unit: '0.000001',
          rules: [
            { component: 'input', unit_price: ruleInput, unit_size: 1000000 },
            { component: 'output', unit_price: ruleOutput, unit_size: 1000000 },
            { component: 'cache_read_input', unit_price: ruleCacheRead, unit_size: 1000000 },
          ],
        })
      } finally {
        nowSpy.mockRestore()
      }
    }
  )

  it('transitions gemini-3.8-flash from introductory to standard pricing on January 1, 2027 UTC', () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2027, 0, 1))
    try {
      const schema = llm.predefinedModels().find(item => item.model === 'gemini-3.8-flash')
      expect(schema?.pricing).toMatchObject({
        input: 1.5,
        output: 7.5,
        currency: 'USD',
        unit: '0.000001',
        rules: [
          { component: 'input', unit_price: 1.5, unit_size: 1000000 },
          { component: 'output', unit_price: 7.5, unit_size: 1000000 },
          { component: 'cache_read_input', unit_price: 0.15, unit_size: 1000000 },
        ],
      })
    } finally {
      nowSpy.mockRestore()
    }
  })

  it('removes stale YAML models during incremental packaging while preserving compiled code', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'gemini-assets-'))
    try {
      for (const dir of ['scripts', 'src/llm', 'dist/llm', 'dist/retired']) {
        mkdirSync(path.join(root, dir), { recursive: true })
      }
      cpSync(path.resolve(__dirname, '../../scripts/copy-assets.mjs'), path.join(root, 'scripts/copy-assets.mjs'))
      writeFileSync(path.join(root, 'src/llm/gemini-helium.yaml'), 'model: gemini-helium\n')
      writeFileSync(path.join(root, 'dist/llm/gemini-4-hydrogen.yaml'), 'model: gemini-4-hydrogen\n')
      writeFileSync(path.join(root, 'dist/llm/gemini-2.5-flash.yaml'), 'model: gemini-2.5-flash\n')
      writeFileSync(path.join(root, 'dist/retired/model.yml'), 'model: removed\n')
      writeFileSync(path.join(root, 'dist/llm/llm.js'), 'export const compiled = true\n')

      execFileSync(process.execPath, [path.join(root, 'scripts/copy-assets.mjs')])

      expect(existsSync(path.join(root, 'dist/llm/gemini-4-hydrogen.yaml'))).toBe(false)
      expect(existsSync(path.join(root, 'dist/llm/gemini-2.5-flash.yaml'))).toBe(false)
      expect(existsSync(path.join(root, 'dist/retired/model.yml'))).toBe(false)
      expect(readFileSync(path.join(root, 'dist/llm/gemini-helium.yaml'), 'utf8')).toBe('model: gemini-helium\n')
      expect(readFileSync(path.join(root, 'dist/llm/llm.js'), 'utf8')).toBe('export const compiled = true\n')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('checks new credentials using the Flash-Lite alias', async () => {
    const testProvider = new GeminiProviderStrategy()
    const manager = new GeminiLargeLanguageModel(testProvider)
    const validate = jest.spyOn(manager, 'validateCredentials').mockResolvedValue(undefined)
    await testProvider.validateProviderCredentials({ google_api_key: 'test' })
    expect(validate).toHaveBeenCalledWith('gemini-flash-lite-latest', { google_api_key: 'test' })
  })

  it('omits temperature during validateCredentials requests', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { role: 'model', parts: [{ text: 'Hi' }] }, finishReason: 'STOP' }],
        }),
        { headers: { 'Content-Type': 'application/json' } }
      )
    )
    try {
      await llm.validateCredentials('gemini-flash-lite-latest', { google_api_key: 'test-key' })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
      expect(body.generationConfig?.temperature).toBeUndefined()
      expect(body.generationConfig?.maxOutputTokens).toBe(5)
    } finally {
      fetchMock.mockRestore()
    }
  })
})
