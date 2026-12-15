import { Embeddings, type EmbeddingsParams } from '@langchain/core/embeddings'
import { AiModelTypeEnum, type ModelUsagePricingContext } from '@xpert-ai/contracts'
import type { TChatModelOptions } from '@xpert-ai/plugin-sdk'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { VolcengineBaseUrl, type VolcengineModelCredentials } from '../types.js'

const responseSchema = z.object({
  id: z.string().optional(),
  data: z.object({ embedding: z.array(z.number().finite()) }),
  usage: z
    .object({ prompt_tokens: z.number().int().nonnegative(), total_tokens: z.number().int().nonnegative() })
    .optional()
})
const failureSchema = z.object({ error: z.object({ code: z.string().optional() }) })

type Options = EmbeddingsParams & {
  credentials: VolcengineModelCredentials
  model: string
  dimensions?: number
  timeout?: number
  runtime?: TChatModelOptions
}

/** Ark's multimodal input list describes ONE document. Never batch independent
 * chunks into that list: one request must produce one independently indexed vector. */
export class VolcengineTextEmbeddings extends Embeddings {
  readonly dimensions: number
  private readonly endpoint: string
  constructor(private readonly options: Options) {
    super({ maxRetries: 2, maxConcurrency: 4, ...options })
    this.dimensions = options.dimensions ?? 2048
    if (![1024, 2048].includes(this.dimensions)) throw new Error('Unsupported Ark embedding dimensions')
    const endpoint = new URL(
      (options.credentials.api_endpoint_host || VolcengineBaseUrl).replace(/\/$/, '') + '/embeddings/multimodal'
    )
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password)
      throw new Error('Invalid Ark embedding endpoint')
    this.endpoint = endpoint.toString()
  }

  async embedDocuments(documents: string[]): Promise<number[][]> {
    return Promise.all(documents.map((document) => this.embedQuery(document)))
  }

  async embedQuery(text: string): Promise<number[]> {
    const { model, runtime, credentials } = this.options
    const context: ModelUsagePricingContext = {
      model,
      operation: AiModelTypeEnum.TEXT_EMBEDDING,
      modality: 'text',
      startedAt: new Date().toISOString()
    }
    const pricingSnapshot = runtime?.handleModelUsage ? await runtime.resolveUsagePricingSnapshot?.(context) : undefined
    const responseText = await this.caller.call(async () => {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${credentials.ark_api_key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          input: [{ type: 'text', text }],
          dimensions: this.dimensions,
          encoding_format: 'float'
        }),
        signal: AbortSignal.timeout(this.options.timeout ?? 60_000)
      })
      if (!response.ok) {
        // Gateways may return HTML or an empty body. Preserve the HTTP status so
        // AsyncCaller can distinguish permanent failures from retryable ones.
        const body: unknown = await response.json().catch(() => null)
        const failure = failureSchema.safeParse(body)
        const code =
          failure.success && /^[\w.-]{1,120}$/.test(failure.data.error.code ?? '')
            ? failure.data.error.code
            : 'provider_error'
        throw Object.assign(new Error(`Ark embedding HTTP ${response.status}: ${code}`), { status: response.status })
      }
      return response.text()
    })
    // Invalid successful responses must not repeat a potentially paid request.
    let payload: unknown
    try {
      payload = JSON.parse(responseText)
    } catch {
      throw new Error('Ark embedding returned invalid JSON')
    }
    const result = responseSchema.safeParse(payload)
    if (!result.success || result.data.data.embedding.length !== this.dimensions)
      throw new Error(`Ark embedding returned an invalid ${this.dimensions}-dimensional vector`)
    const usage = result.data.usage
    // A metering failure must not retry the successful paid provider request.
    if (usage && runtime?.handleModelUsage)
      await runtime.handleModelUsage({
        requestId: result.data.id ?? randomUUID(),
        model,
        modelType: AiModelTypeEnum.TEXT_EMBEDDING,
        operation: AiModelTypeEnum.TEXT_EMBEDDING,
        modality: 'text',
        pricingSnapshot,
        recordedAt: new Date().toISOString(),
        metrics: [
          {
            unit: 'token',
            authority: 'provider',
            promptTokens: usage.prompt_tokens,
            completionTokens: 0,
            totalTokens: usage.total_tokens
          }
        ]
      })
    return result.data.data.embedding
  }
}
