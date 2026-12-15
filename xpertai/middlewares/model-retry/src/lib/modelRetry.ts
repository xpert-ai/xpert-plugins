import { z } from 'zod/v3'
import { z as z4 } from 'zod/v4'
import { InvalidToolCall, ToolCall } from '@langchain/core/messages/tool'
import { Injectable, Logger } from '@nestjs/common'
import {
  AgentBuiltInState,
  AgentMiddlewareStrategy,
  IAgentMiddlewareContext,
  IAgentMiddlewareStrategy,
  ModelRequest,
  WrapModelCallHandler,
  type AgentMiddlewareEvent,
} from '@xpert-ai/plugin-sdk'
import type {
  JsonSchemaObjectType,
  TAgentMiddlewareMeta,
  TAgentRunnableConfigurable,
} from '@xpert-ai/contracts'
import { AIMessage } from '@langchain/core/messages'
import { ModelRetryIcon } from './types.js'
import { appendOutputRepairFeedback, isModelOutputValidationError } from './output-repair.js'
import {
  calculateRetryDelay,
  normalizeError,
  normalizeRetryConfig,
  retryBaseSchema,
  shouldRetryError,
  sleep,
} from './retry.js'


export type ModelRetryMiddlewareConfig = z.input<typeof retryBaseSchema>

const configSchemaProperties: JsonSchemaObjectType['properties'] = {
  maxRetries: {
    type: 'number',
    minimum: 0,
    default: 2,
    title: {
      en_US: 'Max Retries',
      zh_Hans: '最大重试次数',
    },
    description: {
      en_US: 'Number of retry attempts after the initial model failure.',
      zh_Hans: '模型首次失败后的重试次数。',
    },
  },
  initialDelayMs: {
    type: 'number',
    minimum: 0,
    default: 1000,
    title: {
      en_US: 'Initial Delay (ms)',
      zh_Hans: '初始延迟（毫秒）',
    },
    description: {
      en_US: 'Delay before the first retry attempt.',
      zh_Hans: '第一次重试前的等待时间。',
    },
  },
  backoffFactor: {
    type: 'number',
    minimum: 0,
    default: 2,
    title: {
      en_US: 'Backoff Factor',
      zh_Hans: '退避因子',
    },
    description: {
      en_US: 'Exponential multiplier applied to each retry delay. Set to 0 for constant delay.',
      zh_Hans: '每次重试延迟使用的指数乘数。设置为 0 表示固定延迟。',
    },
  },
  maxDelayMs: {
    type: 'number',
    minimum: 0,
    default: 60000,
    title: {
      en_US: 'Max Delay (ms)',
      zh_Hans: '最大延迟（毫秒）',
    },
    description: {
      en_US: 'Upper bound for the computed retry delay.',
      zh_Hans: '重试等待时间的最大值。',
    },
  },
  jitter: {
    type: 'boolean',
    default: true,
    title: {
      en_US: 'Jitter',
      zh_Hans: '随机抖动',
    },
    description: {
      en_US: 'Adds bounded jitter to retry delays to avoid synchronized retries.',
      zh_Hans: '为重试延迟增加有限随机抖动，避免并发重试集中发生。',
    },
  },
  retryAllErrors: {
    type: 'boolean',
    default: true,
    title: {
      en_US: 'Retry All Errors',
      zh_Hans: '重试所有错误',
    },
    description: {
      en_US: 'Retry every error when enabled. Disable to use explicit matchers.',
      zh_Hans: '启用后对所有错误重试。关闭后仅对显式匹配规则重试。',
    },
  },
  retryableErrorNames: {
    type: 'array',
    default: [],
    title: {
      en_US: 'Retryable Error Names',
      zh_Hans: '可重试错误名',
    },
    description: {
      en_US: 'Retry when error.name matches any configured value.',
      zh_Hans: '当 error.name 命中任一配置值时进行重试。',
    },
    items: {
      type: 'string',
    },
  } as unknown as JsonSchemaObjectType['properties'][string],
  retryableStatusCodes: {
    type: 'array',
    default: [],
    title: {
      en_US: 'Retryable Status Codes',
      zh_Hans: '可重试状态码',
    },
    description: {
      en_US: 'Retry when status, statusCode, or response.status matches any configured value.',
      zh_Hans: '当 status、statusCode 或 response.status 命中任一配置值时进行重试。',
    },
    items: {
      type: 'number',
    },
  } as unknown as JsonSchemaObjectType['properties'][string],
  retryableMessageIncludes: {
    type: 'array',
    default: [],
    title: {
      en_US: 'Retryable Message Fragments',
      zh_Hans: '可重试消息片段',
    },
    description: {
      en_US: 'Retry when the error message contains any configured fragment.',
      zh_Hans: '当错误消息包含任一配置片段时进行重试。',
    },
    items: {
      type: 'string',
    },
  } as unknown as JsonSchemaObjectType['properties'][string],
  retryInvalidToolCalls: {
    type: 'boolean',
    default: true,
    title: {
      en_US: 'Repair Invalid Tool Calls',
      zh_Hans: '修复无效工具调用',
    },
    description: {
      en_US:
        'Feed compact validation feedback to the model and regenerate malformed tool-call JSON before any tool executes.',
      zh_Hans: '在工具执行前，将精简的校验反馈提供给模型并重新生成格式错误的工具调用 JSON。',
    },
  },
  maxOutputRepairRetries: {
    type: 'number',
    minimum: 0,
    maximum: 2,
    default: 1,
    title: {
      en_US: 'Output Repair Retries',
      zh_Hans: '输出修复重试次数',
    },
    description: {
      en_US: 'Immediate corrective retries for malformed model tool output. One retry is recommended.',
      zh_Hans: '模型工具输出格式错误时的即时定向修复次数，建议设置为 1。',
    },
  },
  onFailure: {
    type: 'string',
    enum: ['continue', 'error'],
    default: 'continue',
    title: {
      en_US: 'On Failure',
      zh_Hans: '失败处理',
    },
    description: {
      en_US: 'Return an AI message or rethrow the last error after retries are exhausted.',
      zh_Hans: '重试耗尽后返回 AI 消息或重新抛出最后一个错误。',
    },
    'x-ui': {
      enumLabels: {
        continue: {
          en_US: 'Continue',
          zh_Hans: '继续',
        },
        error: {
          en_US: 'Error',
          zh_Hans: '错误',
        },
      },
    },
  },
  emitEvents: {
    type: 'boolean',
    default: true,
    title: { en_US: 'Show Retry Events', zh_Hans: '显示重试事件' },
    description: {
      en_US: 'Emit retry progress to the conversation. Server diagnostics are retained when disabled.',
      zh_Hans: '向对话发送重试进度，关闭后仍保留服务端诊断日志。',
    },
  },
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const hasMessageContent = (message: AIMessage): boolean => {
  const { content } = message

  if (typeof content === 'string') {
    return content.trim().length > 0
  }

  return content != null
}

const extractToolCalls = (message: AIMessage) => {
  const toolCalls: ToolCall[] = []

  if (Array.isArray(message['tool_calls'])) {
    toolCalls.push(...message['tool_calls'])
  }

  return toolCalls
}

const extractInvalidToolCalls = (message: AIMessage) => {
  const invalidToolCalls: InvalidToolCall[] = []

  if (Array.isArray(message['invalid_tool_calls'])) {
    invalidToolCalls.push(...message['invalid_tool_calls'])
  }

  return invalidToolCalls
}

const isEmptyModelResult = (message: AIMessage): boolean =>
  !hasMessageContent(message) &&
  extractToolCalls(message).length === 0 &&
  extractInvalidToolCalls(message).length === 0


const extractFinishReason = (message: AIMessage): string | null => {
  const candidates: unknown[] = [
    message.response_metadata?.['finish_reason'],
    message.response_metadata?.['finishReason'],
    message.additional_kwargs?.['finish_reason'],
    message.additional_kwargs?.['finishReason'],
  ]

  const messageRecord = message as unknown as Record<string, unknown>
  if (isRecord(messageRecord['generationInfo'])) {
    candidates.push(messageRecord['generationInfo']['finish_reason'])
    candidates.push(messageRecord['generationInfo']['finishReason'])
  }

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim()
    }
  }

  return null
}

const toModelResultError = (message: AIMessage): Error | null => {
  const finishReason = extractFinishReason(message)
  if (finishReason === 'network_error') {
    const error = new Error(`Model call returned finish_reason "${finishReason}"`)
    error.name = 'ModelNetworkError'
    Object.assign(error, {
      finishReason,
      responseMetadata: message.response_metadata,
      additionalKwargs: message.additional_kwargs,
    })
    return error
  }

  if (!isEmptyModelResult(message)) {
    return null
  }

  const error = new Error(
    'Model call returned empty content without tool calls or invalid tool calls'
  )
  error.name = 'ModelEmptyResponseError'
  Object.assign(error, {
    content: message.content,
    toolCalls: extractToolCalls(message),
    invalidToolCalls: extractInvalidToolCalls(message),
    responseMetadata: message.response_metadata,
    additionalKwargs: message.additional_kwargs,
  })
  return error
}

type ModelRetryEventPhase =
  | 'retry_scheduled'
  | 'retry_started'
  | 'retry_succeeded'
  | 'retry_failed'

type ModelRetryMiddlewareEvent = AgentMiddlewareEvent & {
  phase: ModelRetryEventPhase
  status: NonNullable<AgentMiddlewareEvent['status']>
  message: string
  data?: Record<string, unknown>
}

@Injectable()
@AgentMiddlewareStrategy('ModelRetryMiddleware')
export class ModelRetryMiddleware implements IAgentMiddlewareStrategy {
  private readonly logger = new Logger(ModelRetryMiddleware.name)

  readonly meta: TAgentMiddlewareMeta = {
    name: 'ModelRetryMiddleware',
    label: {
      en_US: 'Model Retry Middleware',
      zh_Hans: '模型重试中间件',
    },
    icon: {
      type: 'svg',
      value: ModelRetryIcon,
      color: '#1565C0',
    },
    description: {
      en_US:
        'Retry failed model calls with configurable backoff, bounded jitter, and declarative error matching.',
      zh_Hans:
        '为失败的模型调用提供可配置退避、有限随机抖动和声明式错误匹配的重试能力。',
    },
    configSchema: {
      type: 'object',
      properties: configSchemaProperties,
      required: [],
    },
  }

  async createMiddleware(options: ModelRetryMiddlewareConfig, context: IAgentMiddlewareContext) {
    options ??= {}
    const result = retryBaseSchema.safeParse(options)
    if (!result.success) {
      throw new Error(
        `Invalid model retry middleware options: ${z4.prettifyError(result.error)}`
      )
    }

    const retryConfig = normalizeRetryConfig(result.data)

    const handleFailure = (error: Error, attemptsMade: number): AIMessage => {
      if (retryConfig.onFailure === 'error') {
        throw error
      }

      const attemptWord = attemptsMade === 1 ? 'attempt' : 'attempts'
      const errorType = error.name || error.constructor.name
      return new AIMessage({
        content: `Model call failed after ${attemptsMade} ${attemptWord} with ${errorType}: ${error.message}`,
      })
    }

    return {
      name: 'ModelRetryMiddleware',
      wrapModelCall: async (
        request: ModelRequest<AgentBuiltInState>,
        handler: WrapModelCallHandler
      ): Promise<AIMessage> => {
        const logScope = this.buildLogScope(context, request)
        const startedAt = Date.now()
        try {
          return await this.invokeModel(request, handler, context)
        } catch (error) {
          let lastError = normalizeError(error)
          let retryRequest = request
          let attemptsBeforeStandardRetry = 1
          const repaired = await this.tryRepairInvalidToolOutput({
            error: lastError,
            request,
            handler,
            context,
            retryConfig,
            logScope,
            startedAt,
          })
          if (repaired) {
            if (repaired.result) return repaired.result
            if (repaired.validationExhausted) {
              return handleFailure(repaired.error, repaired.attemptsMade)
            }
            lastError = repaired.error
            retryRequest = repaired.request
            attemptsBeforeStandardRetry = repaired.attemptsMade
          }
          const totalAllowedAttempts = attemptsBeforeStandardRetry + retryConfig.maxRetries
          let retryable =
            !isModelOutputValidationError(lastError) && shouldRetryError(lastError, retryConfig)
          this.logger.warn(
            `Model call failed${logScope}. phase=initial attempt=${attemptsBeforeStandardRetry}/${totalAllowedAttempts} retryable=${retryable} elapsedMs=${Date.now() - startedAt}. ${this.formatError(lastError)}`
          )

          if (!retryable || retryConfig.maxRetries === 0) {
            this.logger.error(
              `Model retry stopped${logScope}. phase=initial attemptsMade=${attemptsBeforeStandardRetry}/${totalAllowedAttempts} retryable=${retryable} onFailure=${retryConfig.onFailure} elapsedMs=${Date.now() - startedAt}. ${this.formatError(lastError)}`
            )
            return handleFailure(lastError, attemptsBeforeStandardRetry)
          }

          for (let retryAttempt = 1; retryAttempt <= retryConfig.maxRetries; retryAttempt++) {
            const attemptsMade = attemptsBeforeStandardRetry + retryAttempt
            const delay = calculateRetryDelay(retryConfig, retryAttempt - 1)
            this.logger.warn(
              `Scheduling model retry${logScope}. phase=retry-scheduled attempt=${attemptsMade}/${totalAllowedAttempts} nextDelayMs=${delay} elapsedMs=${Date.now() - startedAt}`
            )
            await this.emitMiddlewareEvent(retryConfig, context, request, {
              phase: 'retry_scheduled',
              status: 'running',
              message: `Scheduling model retry attempt ${attemptsMade}/${totalAllowedAttempts}`,
              data: {
                attempt: attemptsMade,
                totalAttempts: totalAllowedAttempts,
                delayMs: delay,
                elapsedMs: Date.now() - startedAt,
              },
            })
            if (delay > 0) {
              await sleep(delay)
            }

            await this.emitMiddlewareEvent(retryConfig, context, request, {
              phase: 'retry_started',
              status: 'running',
              message: `Retrying model call, attempt ${attemptsMade}/${totalAllowedAttempts}`,
              data: {
                attempt: attemptsMade,
                totalAttempts: totalAllowedAttempts,
                elapsedMs: Date.now() - startedAt,
              },
            })

            try {
              const result = await this.invokeModel(retryRequest, handler, context)
              this.logger.log(
                `Model retry succeeded${logScope}. phase=retry-succeeded attempt=${attemptsMade}/${totalAllowedAttempts} elapsedMs=${Date.now() - startedAt}`
              )
              await this.emitMiddlewareEvent(retryConfig, context, request, {
                phase: 'retry_succeeded',
                status: 'success',
                message: `Model retry succeeded, attempt ${attemptsMade}/${totalAllowedAttempts}`,
                data: {
                  attempt: attemptsMade,
                  totalAttempts: totalAllowedAttempts,
                  elapsedMs: Date.now() - startedAt,
                },
              })
              return result
            } catch (retryError) {
              lastError = normalizeError(retryError)
              retryable =
                !isModelOutputValidationError(lastError) &&
                shouldRetryError(lastError, retryConfig)
              await this.emitMiddlewareEvent(retryConfig, context, request, {
                phase: 'retry_failed',
                status: 'fail',
                message: `Model retry failed, attempt ${attemptsMade}/${totalAllowedAttempts}`,
                error: this.serializeError(lastError),
                data: {
                  attempt: attemptsMade,
                  totalAttempts: totalAllowedAttempts,
                  retryable,
                  elapsedMs: Date.now() - startedAt,
                },
              })

              if (!retryable || retryAttempt === retryConfig.maxRetries) {
                this.logger.error(
                  `Model retry exhausted${logScope}. phase=retry-exhausted attemptsMade=${attemptsMade}/${totalAllowedAttempts} retryable=${retryable} onFailure=${retryConfig.onFailure} elapsedMs=${Date.now() - startedAt}. ${this.formatError(lastError)}`
                )
                return handleFailure(lastError, attemptsMade)
              }

              this.logger.warn(
                `Model retry attempt failed${logScope}. phase=retry-failed attempt=${attemptsMade}/${totalAllowedAttempts} retryable=${retryable} elapsedMs=${Date.now() - startedAt}. ${this.formatError(lastError)}`
              )
            }
          }

          return handleFailure(lastError, totalAllowedAttempts)
        }
      },
    }
  }

  private async emitMiddlewareEvent(
    config: ReturnType<typeof normalizeRetryConfig>,
    context: IAgentMiddlewareContext,
    request: ModelRequest<AgentBuiltInState>,
    event: ModelRetryMiddlewareEvent
  ) {
    if (!config.emitEvents) return
    const emit = context.runtime.emitMiddlewareEvent
    if (typeof emit !== 'function') return

    const configurable = request.runtime?.configurable as
      | Partial<TAgentRunnableConfigurable>
      | undefined

    try {
      const payload: AgentMiddlewareEvent = {
        middlewareName: 'ModelRetryMiddleware',
        middlewareKey: context.node?.key,
        title: 'Model retry',
        ...event,
        ...(typeof configurable?.executionId === 'string'
          ? { executionId: configurable.executionId }
          : {}),
        ...(typeof configurable?.thread_id === 'string'
          ? { threadId: configurable.thread_id }
          : {}),
      }
      await emit.call(context.runtime, payload)
    } catch (error) {
      this.logger.debug(
        `Failed to emit model retry middleware event: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  private async invokeModel(
    request: ModelRequest<AgentBuiltInState>,
    handler: WrapModelCallHandler,
    context?: IAgentMiddlewareContext
  ): Promise<AIMessage> {
    const result = await handler(request)
    const resultError = toModelResultError(result)
    if (resultError) {
      throw resultError
    }
    return result
  }

  private async tryRepairInvalidToolOutput({
    error,
    request,
    handler,
    context,
    retryConfig,
    logScope,
    startedAt,
  }: {
    error: Error
    request: ModelRequest<AgentBuiltInState>
    handler: WrapModelCallHandler
    context: IAgentMiddlewareContext
    retryConfig: ReturnType<typeof normalizeRetryConfig>
    logScope: string
    startedAt: number
  }): Promise<
    | {
        result?: AIMessage
        error: Error
        request: ModelRequest<AgentBuiltInState>
        attemptsMade: number
        validationExhausted: boolean
      }
    | null
  > {
    if (
      !retryConfig.retryInvalidToolCalls ||
      retryConfig.maxOutputRepairRetries === 0 ||
      !isModelOutputValidationError(error)
    ) {
      return null
    }

    let lastError: Error = error
    let repairRequest = appendOutputRepairFeedback(request, error.repairContext, 1)
    let repairAttemptsMade = 0

    for (let repairAttempt = 1; repairAttempt <= retryConfig.maxOutputRepairRetries; repairAttempt++) {
      repairAttemptsMade = repairAttempt
      const message = `Repairing invalid model tool output, attempt ${repairAttempt}/${retryConfig.maxOutputRepairRetries}`
      this.logger.warn(
        `${message}${logScope}. phase=output-repair-started elapsedMs=${Date.now() - startedAt}`
      )
      await this.emitMiddlewareEvent(retryConfig, context, request, {
        phase: 'retry_started',
        status: 'running',
        message,
        data: {
          retryKind: 'output_repair',
          attempt: repairAttempt,
          totalAttempts: retryConfig.maxOutputRepairRetries,
          elapsedMs: Date.now() - startedAt,
        },
      })

      try {
        const result = await this.invokeModel(repairRequest, handler, context)
        await this.emitMiddlewareEvent(retryConfig, context, request, {
          phase: 'retry_succeeded',
          status: 'success',
          message: `Invalid model tool output repaired, attempt ${repairAttempt}/${retryConfig.maxOutputRepairRetries}`,
          data: {
            retryKind: 'output_repair',
            attempt: repairAttempt,
            totalAttempts: retryConfig.maxOutputRepairRetries,
            elapsedMs: Date.now() - startedAt,
          },
        })
        return {
          result,
          error: lastError,
          request: repairRequest,
          attemptsMade: 1 + repairAttempt,
          validationExhausted: false,
        }
      } catch (repairError) {
        lastError = normalizeError(repairError)
        await this.emitMiddlewareEvent(retryConfig, context, request, {
          phase: 'retry_failed',
          status: 'fail',
          message: `Model output repair failed, attempt ${repairAttempt}/${retryConfig.maxOutputRepairRetries}`,
          error: this.serializeError(lastError),
          data: {
            retryKind: 'output_repair',
            attempt: repairAttempt,
            totalAttempts: retryConfig.maxOutputRepairRetries,
            elapsedMs: Date.now() - startedAt,
          },
        })

        if (!isModelOutputValidationError(lastError)) break
        repairRequest = appendOutputRepairFeedback(request, lastError.repairContext, repairAttempt + 1)
      }
    }

    return {
      error: lastError,
      request: repairRequest,
      attemptsMade: 1 + repairAttemptsMade,
      validationExhausted: isModelOutputValidationError(lastError),
    }
  }

  private buildLogScope(
    context: IAgentMiddlewareContext,
    request?: ModelRequest<AgentBuiltInState>
  ): string {
    const configurable = request?.runtime?.configurable as
      | Partial<TAgentRunnableConfigurable>
      | undefined
    const modelInfo = this.extractModelInfo(request?.model)

    const segments = [
      context.xpertId ? `xpertId=${context.xpertId}` : null,
      context.agentKey ? `agentKey=${context.agentKey}` : null,
      context.conversationId ? `conversationId=${context.conversationId}` : null,
      context.node?.key ? `nodeKey=${context.node.key}` : null,
      context.node?.title ? `nodeTitle=${JSON.stringify(context.node.title)}` : null,
      configurable?.executionId ? `executionId=${configurable.executionId}` : null,
      configurable?.thread_id ? `threadId=${configurable.thread_id}` : null,
      configurable?.checkpoint_ns ? `checkpointNs=${configurable.checkpoint_ns}` : null,
      configurable?.checkpoint_id ? `checkpointId=${configurable.checkpoint_id}` : null,
      modelInfo.provider ? `provider=${modelInfo.provider}` : null,
      modelInfo.model ? `model=${modelInfo.model}` : null,
      request?.toolChoice ? `toolChoice=${this.formatToolChoice(request.toolChoice)}` : null,
      Array.isArray(request?.tools) ? `toolCount=${request.tools.length}` : null,
      Array.isArray(request?.messages) ? `messageCount=${request.messages.length}` : null,
      request?.systemMessage ? 'hasSystemMessage=true' : null,
    ].filter(Boolean)

    return segments.length > 0 ? ` [${segments.join(' ')}]` : ''
  }

  private extractModelInfo(model: unknown): { provider?: string; model?: string } {
    if (!isRecord(model)) {
      return {}
    }

    const provider = this.pickString(model, [
      'provider',
      'providerName',
      '_provider',
      '_providerName',
    ])

    const modelName = this.pickString(model, [
      'model',
      'modelName',
      '_model',
      '_modelName',
    ])

    return {
      provider: provider ?? model.constructor?.name,
      model: modelName,
    }
  }

  private pickString(source: Record<string, unknown>, keys: string[]): string | undefined {
    for (const key of keys) {
      const value = source[key]
      if (typeof value === 'string' && value.trim().length > 0) {
        return value
      }
    }

    return undefined
  }

  private formatToolChoice(
    toolChoice: ModelRequest<AgentBuiltInState>['toolChoice']
  ): string {
    if (typeof toolChoice === 'string') {
      return toolChoice
    }

    const functionName = toolChoice?.function?.name
    return functionName ? `function:${functionName}` : 'function'
  }

  private formatError(error: Error): string {
    const errorType = error.name || error.constructor.name || 'Error'
    const errorStatusCode = this.extractErrorStatusCode(error)
    const segments = [
      `errorName=${errorType}`,
      errorStatusCode != null ? `errorStatusCode=${errorStatusCode}` : null,
      `errorMessage=${JSON.stringify(error.message)}`,
    ].filter(Boolean)

    return segments.join(' ')
  }

  private serializeError(error: Error) {
    const statusCode = this.extractErrorStatusCode(error)
    return {
      name: error.name || error.constructor.name || 'Error',
      message: error.message,
      ...(statusCode != null ? { statusCode } : {}),
    }
  }

  private extractErrorStatusCode(error: Error): number | undefined {
    const candidate = error as Error & {
      status?: unknown
      statusCode?: unknown
      response?: { status?: unknown } | null
      cause?: {
        status?: unknown
        statusCode?: unknown
        response?: { status?: unknown } | null
      } | null
    }

    const values = [
      candidate.status,
      candidate.statusCode,
      candidate.response?.status,
      candidate.cause?.status,
      candidate.cause?.statusCode,
      candidate.cause?.response?.status,
    ]

    for (const value of values) {
      const statusCode = this.toStatusCode(value)
      if (statusCode != null) {
        return statusCode
      }
    }

    return undefined
  }

  private toStatusCode(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.trunc(value)
    }

    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) {
        return Math.trunc(parsed)
      }
    }

    return undefined
  }
}
