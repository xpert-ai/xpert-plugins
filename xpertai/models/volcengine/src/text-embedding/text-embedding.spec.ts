import { AiProviderRole } from '@xpert-ai/contracts'
import { CredentialsValidateFailedError } from '@xpert-ai/plugin-sdk'
import { VolcengineProviderStrategy } from '../provider.strategy.js'
import { VolcengineTextEmbeddings } from './embeddings.js'
import { VolcengineTextEmbeddingModel } from './text-embedding.js'

const credentials = { ark_api_key: 'test-secret', api_endpoint_host: 'https://proxy.example/api/v3/' }
const manager = new VolcengineTextEmbeddingModel(new VolcengineProviderStrategy())

function copilotModel(model = 'ep-selected'): Parameters<VolcengineTextEmbeddingModel['getEmbeddingInstance']>[0] {
  return {
    model,
    options: { dimensions: 1024 },
    copilot: {
      role: AiProviderRole.Primary,
      copilotModel: { model: 'doubao-embedding-vision-251215' },
      modelProvider: { credentials }
    }
  }
}

describe('Volcengine text embedding model manager', () => {
  afterEach(() => jest.restoreAllMocks())

  it.each(['ep-selected', ''])(
    'passes the selected model, dimensions, credentials and usage callbacks: %s',
    async (model) => {
      const fetcher = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              id: 'request-1',
              data: { embedding: Array(1024).fill(1) },
              usage: { prompt_tokens: 2, total_tokens: 2 }
            })
          )
        )
      const handleModelUsage = jest.fn().mockResolvedValue(undefined)
      const embedding = manager.getEmbeddingInstance(copilotModel(model), {
        handleModelUsage,
        modelProperties: {},
        handleLLMTokens: jest.fn(),
        verbose: false
      })
      expect(embedding).toBeInstanceOf(VolcengineTextEmbeddings)
      await embedding.embedQuery('test input')
      const [url, init] = fetcher.mock.calls[0]
      expect(url).toBe('https://proxy.example/api/v3/embeddings/multimodal')
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-secret' })
      expect(JSON.parse(String(init?.body))).toEqual({
        model: model || 'doubao-embedding-vision-251215',
        dimensions: 1024,
        input: [{ type: 'text', text: 'test input' }],
        encoding_format: 'float'
      })
      expect(handleModelUsage).toHaveBeenCalledTimes(1)
    }
  )

  it('validates the exact selected target with a short timeout and no retries', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout')
    const fetcher = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('<html>test-secret</html>', { status: 503 }))
    const validation = manager.validateCredentials('ep-validation', credentials)
    await expect(validation).rejects.toBeInstanceOf(CredentialsValidateFailedError)
    await expect(validation).rejects.toThrow(/^Ark embedding HTTP 503: provider_error$/)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
      model: 'ep-validation',
      input: [{ type: 'text', text: 'ping' }]
    })
  })
})
