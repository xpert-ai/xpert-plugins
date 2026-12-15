/* eslint-disable @typescript-eslint/no-explicit-any */
jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => () => null,
}))

import { AIMessage, SystemMessage } from '@langchain/core/messages'
import { Logger } from '@nestjs/common'
import { calculateRetryDelay } from './retry.js'
import { MODEL_OUTPUT_VALIDATION_ERROR_CODE } from './output-repair.js'
const { ModelRetryMiddleware } = require('./modelRetry')

describe('ModelRetryMiddleware', () => {
  const createRuntimeApi = () => ({
    createModelClient: jest.fn(),
    wrapWorkflowNodeExecution: jest.fn().mockImplementation(async (run: any) => {
      const result = await run({ id: 'retry-exec-1' })
      return result.state
    }),
    emitMiddlewareEvent: jest.fn().mockResolvedValue(undefined),
  })

  const createContext = (runtime = createRuntimeApi()) => ({
    tenantId: 'tenant-1',
    userId: 'user-1',
    xpertId: 'xpert-1',
    node: { key: 'node-1', title: 'Model Retry', type: 'middleware', entity: { type: 'middleware' } },
    tools: new Map(),
    runtime,
  })

  const createRuntime = () => ({
    configurable: {
      thread_id: 'thread-1',
      executionId: 'exec-1',
      checkpoint_ns: 'checkpoint-ns',
      checkpoint_id: 'checkpoint-1',
      subscriber: undefined,
    },
  })

  const createRequest = () => ({
    model: { model: 'mock-model' },
    messages: [],
    tools: [],
    state: { messages: [] },
    runtime: createRuntime(),
  })

  async function createMiddleware(config: any) {
    const strategy = new ModelRetryMiddleware()
    const runtimeApi = createRuntimeApi()
    const middleware = await strategy.createMiddleware(config, createContext(runtimeApi))
    return { strategy, middleware, runtimeApi }
  }

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('passes through when the first model call succeeds', async () => {
    const { middleware, runtimeApi } = await createMiddleware({})
    const handler = jest.fn().mockResolvedValue(new AIMessage('ok'))

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(result?.content).toBe('ok')
  })

  it('retries a failed model call and emits retry events without child execution', async () => {
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 2,
      initialDelayMs: 0,
      jitter: false,
    })
    const handler = jest
      .fn()
      .mockRejectedValueOnce(new Error('temporary outage'))
      .mockResolvedValueOnce(new AIMessage('recovered'))

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(runtimeApi.emitMiddlewareEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        middlewareName: 'ModelRetryMiddleware',
        middlewareKey: 'node-1',
        title: 'Model retry',
        phase: 'retry_succeeded',
        status: 'success',
        executionId: 'exec-1',
        threadId: 'thread-1',
      })
    )
    expect(runtimeApi.emitMiddlewareEvent.mock.calls.some(([event]) => 'agentKey' in event)).toBe(false)
    expect(result?.content).toBe('recovered')
  })

  it('retries when the model returns finish_reason network_error', async () => {
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 2,
      initialDelayMs: 0,
      jitter: false,
    })
    const handler = jest
      .fn()
      .mockResolvedValueOnce(
        new AIMessage({
          content: '',
          response_metadata: {
            finish_reason: 'network_error',
            model_name: 'glm-5',
          },
        })
      )
      .mockResolvedValueOnce(new AIMessage('recovered after network error'))

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(runtimeApi.emitMiddlewareEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: 'retry_succeeded',
        status: 'success',
      })
    )
    expect(result?.content).toBe('recovered after network error')
  })

  it('quietly retries structured transport errors while retaining server diagnostics', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 2,
      initialDelayMs: 0,
      jitter: false,
      retryAllErrors: false,
      retryableStatusCodes: [503],
      emitEvents: false,
      onFailure: 'error',
    })
    const unavailable = Object.assign(new Error('Upstream unavailable'), { status: 503 })
    const handler = jest
      .fn()
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce(new AIMessage('recovered'))
    const request = createRequest()

    const result = await middleware.wrapModelCall(request, handler)

    expect(handler).toHaveBeenCalledTimes(3)
    for (const [callRequest] of handler.mock.calls) {
      expect(callRequest).toBe(request)
    }
    expect(result.content).toBe('recovered')
    expect(runtimeApi.emitMiddlewareEvent).not.toHaveBeenCalled()
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalled()
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Model retry succeeded'))
  })

  it('keeps continue-mode failure results when retry events are disabled', async () => {
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 1,
      initialDelayMs: 0,
      jitter: false,
      retryAllErrors: false,
      retryableStatusCodes: [503],
      emitEvents: false,
      onFailure: 'continue',
    })
    const unavailable = Object.assign(new Error('Upstream unavailable'), { status: 503 })
    const handler = jest.fn().mockRejectedValue(unavailable)

    const result = await middleware.wrapModelCall(createRequest(), handler)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(result.content).toContain('Model call failed after 2 attempts')
    expect(runtimeApi.emitMiddlewareEvent).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalled()
  })

  it('retries when the model returns empty content without tool calls or invalid tool calls', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 2,
      initialDelayMs: 0,
      jitter: false,
    })
    const handler = jest
      .fn()
      .mockResolvedValueOnce(
        new AIMessage({
          content: '',
          response_metadata: {
            model_name: 'glm-5',
          },
          additional_kwargs: {
            finish_reason: 'stop',
          },
          tool_calls: [],
          invalid_tool_calls: [],
        })
      )
      .mockResolvedValueOnce(new AIMessage('recovered after empty model response'))

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(runtimeApi.emitMiddlewareEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: 'retry_succeeded',
        status: 'success',
      })
    )
    expect(result?.content).toBe('recovered after empty model response')
    expect(warnSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('ModelEmptyResponseError')
    )
  })

  it('does not retry empty content when invalid_tool_calls are present', async () => {
    const { middleware, runtimeApi } = await createMiddleware({})
    const handler = jest.fn().mockResolvedValue(
      new AIMessage({
        content: '',
        invalid_tool_calls: [
          {
            name: 'search',
            args: '{"query":"weather"}',
            id: 'invalid-tool-call-1',
            error: 'Malformed arguments',
          },
        ],
      })
    )

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(result).toBeInstanceOf(AIMessage)
    expect(result?.content).toBe('')
  })

  it('repairs malformed tool output once with compact retry-local feedback', async () => {
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 2,
      initialDelayMs: 0,
      jitter: false,
      retryInvalidToolCalls: true,
      maxOutputRepairRetries: 1,
    })
    const request = {
      ...createRequest(),
      systemMessage: new SystemMessage('base system prompt'),
    }
    const malformed = createModelOutputValidationError()
    const handler = jest
      .fn()
      .mockRejectedValueOnce(malformed)
      .mockResolvedValueOnce(
        new AIMessage({
          content: '',
          tool_calls: [
            {
              id: 'call-valid-1',
              name: 'story_upsert_production_episode',
              args: { script: '孩子呼喊：“救命！”' },
            },
          ],
        })
      )

    const result = await middleware.wrapModelCall?.(request, handler as any)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(handler.mock.calls[0][0]).toBe(request)
    const repairRequest = handler.mock.calls[1][0]
    expect(repairRequest).not.toBe(request)
    expect(String(request.systemMessage.content)).toBe('base system prompt')
    expect(String(repairRequest.systemMessage.content)).toContain('<tool_call_repair>')
    expect(String(repairRequest.systemMessage.content)).toContain(
      'tool=story_upsert_production_episode'
    )
    expect(String(repairRequest.systemMessage.content)).toContain('field=script')
    expect(String(repairRequest.systemMessage.content)).not.toContain('孩子呼喊')
    expect(result?.tool_calls).toHaveLength(1)
    expect(runtimeApi.emitMiddlewareEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: 'retry_succeeded',
        status: 'success',
        data: expect.objectContaining({ retryKind: 'output_repair' }),
      })
    )
  })

  it('does not fall through to blind retries after output repair is exhausted', async () => {
    const { middleware } = await createMiddleware({
      maxRetries: 2,
      initialDelayMs: 0,
      jitter: false,
      retryAllErrors: true,
      retryInvalidToolCalls: true,
      maxOutputRepairRetries: 1,
      onFailure: 'continue',
    })
    const handler = jest.fn().mockRejectedValue(createModelOutputValidationError())

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(result?.content).toContain('failed after 2 attempts')
    expect(result?.content).toContain('ModelOutputValidationError')
  })

  it('quietly repairs malformed batch file arguments in the same execution before writing once', async () => {
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 0,
      maxOutputRepairRetries: 2,
      onFailure: 'error',
      emitEvents: false,
    })
    const request = { ...createRequest(), systemMessage: new SystemMessage('Write the authorized outline files.') }
    const valid = { files: [{ file_path: 'outline/thinking.md', content: '提出"统一部署"的组织思路。' }] }
    const responses = [
      '{"files":[{"file_path":"outline/thinking.md","content":"提出"统一部署"的组织思路。"}]}',
      '{"files":[{"file_path":"outline/thinking.md',
      JSON.stringify(valid),
    ]
    const handler = jest.fn().mockImplementation(async () => {
      const raw = responses.shift()
      if (raw === undefined) throw new Error('Unexpected extra model request')
      let args
      try {
        args = JSON.parse(raw)
      } catch {
        throw createModelOutputValidationError()
      }
      return new AIMessage({ content: '', tool_calls: [{ id: 'corrected', name: 'sandbox_write_files', args }] })
    })
    const write = jest.fn()
    const result = await middleware.wrapModelCall(request, handler)
    for (const call of result.tool_calls) write(call.args)

    expect(handler).toHaveBeenCalledTimes(3)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith(valid)
    for (const [callRequest] of handler.mock.calls) {
      expect(callRequest.model).toBe(request.model)
      expect(callRequest.runtime).toBe(request.runtime)
      expect(callRequest.messages).toBe(request.messages)
      expect(callRequest.tools).toBe(request.tools)
    }
    expect(String(request.systemMessage.content)).not.toContain('tool_call_repair')
    expect(String(handler.mock.calls[2][0].systemMessage.content)).toContain('smaller complete batch')
    expect(runtimeApi.emitMiddlewareEvent).not.toHaveBeenCalled()
    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
  })

  it('quiet mode propagates exhausted validation and permission errors without claiming success', async () => {
    const { middleware, runtimeApi } = await createMiddleware({
      maxRetries: 0,
      maxOutputRepairRetries: 2,
      onFailure: 'error',
      emitEvents: false,
    })
    const malformed = createModelOutputValidationError()
    const invalid = jest.fn().mockRejectedValue(malformed)
    await expect(middleware.wrapModelCall(createRequest(), invalid)).rejects.toBe(malformed)
    expect(invalid).toHaveBeenCalledTimes(3)
    const forbidden = Object.assign(new Error('Permission denied'), { status: 403 })
    const denied = jest.fn().mockRejectedValue(forbidden)
    await expect(middleware.wrapModelCall(createRequest(), denied)).rejects.toBe(forbidden)
    expect(denied).toHaveBeenCalledTimes(1)
    expect(runtimeApi.emitMiddlewareEvent).not.toHaveBeenCalled()
  })

  it('does not leak corrective feedback into concurrent calls sharing a middleware instance', async () => {
    const { middleware } = await createMiddleware({ maxRetries: 0, emitEvents: false, onFailure: 'error' })
    const failedRequest = { ...createRequest(), systemMessage: new SystemMessage('outline A') }
    const cleanRequest = { ...createRequest(), systemMessage: new SystemMessage('outline B') }
    const failedHandler = jest
      .fn()
      .mockRejectedValueOnce(createModelOutputValidationError())
      .mockResolvedValue(new AIMessage('A'))
    const cleanHandler = jest.fn().mockResolvedValue(new AIMessage('B'))
    await Promise.all([
      middleware.wrapModelCall(failedRequest, failedHandler),
      middleware.wrapModelCall(cleanRequest, cleanHandler),
    ])
    expect(failedHandler).toHaveBeenCalledTimes(2)
    expect(cleanHandler).toHaveBeenCalledTimes(1)
    expect(cleanHandler).toHaveBeenCalledWith(cleanRequest)
    expect(String(cleanRequest.systemMessage.content)).toBe('outline B')
    expect(String(failedRequest.systemMessage.content)).toBe('outline A')
  })

  it('keeps corrective feedback when a repair call needs a normal network retry', async () => {
    const { middleware } = await createMiddleware({
      maxRetries: 1,
      initialDelayMs: 0,
      jitter: false,
      retryInvalidToolCalls: true,
      maxOutputRepairRetries: 1,
    })
    const request = createRequest()
    const handler = jest
      .fn()
      .mockRejectedValueOnce(createModelOutputValidationError())
      .mockRejectedValueOnce(new Error('temporary repair transport failure'))
      .mockResolvedValueOnce(new AIMessage('repaired after transport retry'))

    const result = await middleware.wrapModelCall?.(request, handler as any)

    expect(handler).toHaveBeenCalledTimes(3)
    const repairRequest = handler.mock.calls[1][0]
    expect(repairRequest).not.toBe(request)
    expect(String(repairRequest.systemMessage.content)).toContain('<tool_call_repair>')
    expect(handler.mock.calls[2][0]).toBe(repairRequest)
    expect(result?.content).toBe('repaired after transport retry')
  })

  it('can disable corrective retries for invalid tool output', async () => {
    const { middleware } = await createMiddleware({
      maxRetries: 2,
      retryAllErrors: true,
      retryInvalidToolCalls: false,
      onFailure: 'continue',
    })
    const handler = jest.fn().mockRejectedValue(createModelOutputValidationError())

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(result?.content).toContain('ModelOutputValidationError')
  })

  it('returns an AIMessage immediately for non-retryable errors in continue mode', async () => {
    const { middleware, runtimeApi } = await createMiddleware({
      retryAllErrors: false,
      retryableErrorNames: ['RateLimitError'],
      initialDelayMs: 0,
      jitter: false,
    })
    const handler = jest.fn().mockRejectedValue(new Error('boom'))

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(runtimeApi.wrapWorkflowNodeExecution).not.toHaveBeenCalled()
    expect(result).toBeInstanceOf(AIMessage)
    expect(result?.content).toContain('failed after 1 attempt')
  })

  it('returns an AIMessage after retries are exhausted', async () => {
    const rateLimitError = Object.assign(new Error('429 again'), { name: 'RateLimitError' })
    const { middleware } = await createMiddleware({
      maxRetries: 2,
      retryAllErrors: false,
      retryableErrorNames: ['RateLimitError'],
      initialDelayMs: 0,
      jitter: false,
      onFailure: 'continue',
    })
    const handler = jest.fn().mockRejectedValue(rateLimitError)

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(3)
    expect(result).toBeInstanceOf(AIMessage)
    expect(result?.content).toContain('failed after 3 attempts')
    expect(result?.content).toContain('429 again')
  })

  it('returns an AIMessage after network_error retries are exhausted', async () => {
    const { middleware } = await createMiddleware({
      maxRetries: 1,
      initialDelayMs: 0,
      jitter: false,
      onFailure: 'continue',
    })
    const handler = jest.fn().mockResolvedValue(
      new AIMessage({
        content: '',
        response_metadata: {
          finish_reason: 'network_error',
          model_name: 'glm-5',
        },
      })
    )

    const result = await middleware.wrapModelCall?.(createRequest(), handler as any)

    expect(handler).toHaveBeenCalledTimes(2)
    expect(result).toBeInstanceOf(AIMessage)
    expect(result?.content).toContain('ModelNetworkError')
    expect(result?.content).toContain('finish_reason "network_error"')
  })

  it('rethrows after retries are exhausted when onFailure is error', async () => {
    const { middleware } = await createMiddleware({
      maxRetries: 0,
      onFailure: 'error',
    })
    const handler = jest.fn().mockRejectedValue(new Error('fatal'))

    await expect(middleware.wrapModelCall?.(createRequest(), handler as any)).rejects.toThrow(
      'fatal'
    )
  })

  it('validates matcher configuration when retryAllErrors is false', async () => {
    const strategy = new ModelRetryMiddleware()

    await expect(
      strategy.createMiddleware(
        {
          retryAllErrors: false,
        },
        createContext()
      )
    ).rejects.toThrow('at least one retry matcher')
  })

  it('calculates exponential delay without jitter and caps max delay', () => {
    expect(
      calculateRetryDelay(
        {
          initialDelayMs: 1000,
          backoffFactor: 2,
          maxDelayMs: 2500,
          jitter: false,
        },
        2
      )
    ).toBe(2500)
  })

  it('applies bounded jitter and keeps constant delay when backoffFactor is zero', () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(1)

    expect(
      calculateRetryDelay(
        {
          initialDelayMs: 1000,
          backoffFactor: 0,
          maxDelayMs: 5000,
          jitter: true,
        },
        3
      )
    ).toBe(1250)

    randomSpy.mockRestore()
  })
})

function createModelOutputValidationError() {
  return Object.assign(new Error('Malformed tool arguments'), {
    name: 'ModelOutputValidationError',
    code: MODEL_OUTPUT_VALIDATION_ERROR_CODE,
    retryable: true as const,
    repairContext: {
      kind: 'invalid_tool_calls' as const,
      issues: [
        {
          toolName: 'story_upsert_production_episode',
          fieldName: 'script',
          characterOffset: 428,
          error: 'Malformed args.',
          hint: 'Escape the quote or use typographic quotation marks.',
        },
      ],
    },
  })
}
