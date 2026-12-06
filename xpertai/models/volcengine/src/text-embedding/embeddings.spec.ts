import { VolcengineTextEmbeddings } from './embeddings.js'

const options = {
  credentials: { ark_api_key: 'test-secret' },
  model: 'doubao-embedding-vision-251215',
  dimensions: 1024
}
const result = (value = 1) => ({
  id: `request-${value}`,
  data: { embedding: Array(1024).fill(value) },
  usage: { prompt_tokens: 5, total_tokens: 5 }
})
describe('Ark text embedding adapter', () => {
  afterEach(() => jest.restoreAllMocks())
  it('keeps independent chunks in separate calls and preserves vector order', async () => {
    let releaseFirst!: () => void
    const secondStarted = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const completed: string[] = []
    const fetcher = jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      expect(body.input).toHaveLength(1)
      expect(body.dimensions).toBe(1024)
      if (body.input[0].text === 'first') await secondStarted
      else releaseFirst()
      completed.push(body.input[0].text)
      return new Response(JSON.stringify(result(body.input[0].text === 'first' ? 1 : 2)), { status: 200 })
    })
    const model = new VolcengineTextEmbeddings(options)
    const vectors = await model.embedDocuments(['first', 'second'])
    expect(vectors.map((vector) => vector[0])).toEqual([1, 2])
    expect(completed).toEqual(['second', 'first'])
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(String(fetcher.mock.calls[0][0])).toBe('https://ark.cn-beijing.volces.com/api/v3/embeddings/multimodal')
  })
  it('records provider usage once and does not retry when accounting fails', async () => {
    const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(result())))
    const handleModelUsage = jest.fn().mockRejectedValue(new Error('ledger unavailable'))
    const resolveUsagePricingSnapshot = jest.fn().mockResolvedValue(undefined)
    const model = new VolcengineTextEmbeddings({
      ...options,
      runtime: {
        handleModelUsage,
        resolveUsagePricingSnapshot,
        modelProperties: {},
        handleLLMTokens: jest.fn(),
        verbose: false
      }
    })
    await expect(model.embedQuery('text')).rejects.toThrow('ledger unavailable')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(handleModelUsage).toHaveBeenCalledTimes(1)
    expect(resolveUsagePricingSnapshot).toHaveBeenCalledTimes(1)
    expect(handleModelUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'request-1',
        metrics: [{ unit: 'token', authority: 'provider', promptTokens: 5, completionTokens: 0, totalTokens: 5 }]
      })
    )
  })
  it('rejects invalid dimensions and malformed vectors before indexing', async () => {
    expect(() => new VolcengineTextEmbeddings({ ...options, dimensions: 3 })).toThrow('dimensions')
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: { embedding: [1] } })))
    await expect(new VolcengineTextEmbeddings(options).embedQuery('text')).rejects.toThrow(
      'invalid 1024-dimensional vector'
    )
  })
  it('reports provider status and code without leaking the response body', async () => {
    const fetcher = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'AccountOverdueError', message: 'test-secret' } }), {
          status: 403
        })
      )
    await expect(new VolcengineTextEmbeddings(options).embedQuery('text')).rejects.toMatchObject({
      status: 403,
      message: 'Ark embedding HTTP 403: AccountOverdueError'
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it.each([401, 403])('preserves non-JSON HTTP %i errors without retrying or exposing the body', async (status) => {
    const fetcher = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('<html>test-secret</html>', { status }))
    await expect(new VolcengineTextEmbeddings(options).embedQuery('text')).rejects.toMatchObject({
      status,
      message: `Ark embedding HTTP ${status}: provider_error`
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('preserves the status of an empty rate-limit response', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429 }))
    await expect(new VolcengineTextEmbeddings({ ...options, maxRetries: 0 }).embedQuery('text')).rejects.toMatchObject({
      status: 429,
      message: 'Ark embedding HTTP 429: provider_error'
    })
  })
  it('does not retry malformed successful JSON or expose its raw contents', async () => {
    const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>test-secret</html>'))
    await expect(new VolcengineTextEmbeddings(options).embedQuery('text')).rejects.toThrow(
      /^Ark embedding returned invalid JSON$/
    )
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('reports pricing and provider usage for each independently embedded document', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      return new Response(JSON.stringify(result(body.input[0].text === 'first' ? 1 : 2)))
    })
    const pricingSnapshot = { capturedAt: '2026-12-03T00:00:00Z', rules: [] }
    const handleModelUsage = jest.fn().mockResolvedValue(undefined)
    const resolveUsagePricingSnapshot = jest.fn().mockResolvedValue(pricingSnapshot)
    const runtime = {
      handleModelUsage,
      resolveUsagePricingSnapshot,
      modelProperties: {},
      handleLLMTokens: jest.fn(),
      verbose: false
    }
    await new VolcengineTextEmbeddings({ ...options, runtime }).embedDocuments(['first', 'second'])
    expect(resolveUsagePricingSnapshot).toHaveBeenCalledTimes(2)
    expect(resolveUsagePricingSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ model: options.model, operation: 'text-embedding', modality: 'text' })
    )
    expect(handleModelUsage).toHaveBeenCalledTimes(2)
    for (const requestId of ['request-1', 'request-2']) {
      expect(handleModelUsage).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId,
          model: options.model,
          modelType: 'text-embedding',
          operation: 'text-embedding',
          modality: 'text',
          pricingSnapshot,
          metrics: [{ unit: 'token', authority: 'provider', promptTokens: 5, completionTokens: 0, totalTokens: 5 }]
        })
      )
    }
    expect(runtime.handleLLMTokens).not.toHaveBeenCalled()
  })
})
