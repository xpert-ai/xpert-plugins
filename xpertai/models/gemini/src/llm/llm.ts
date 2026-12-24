import { ChatGoogleGenerativeAI, GoogleGenerativeAIChatInput } from '@langchain/google-genai';
import { AiModelTypeEnum, ICopilotModel } from '@xpert-ai/contracts';
import { Injectable, Logger } from '@nestjs/common';
import {
  CredentialsValidateFailedError,
  getErrorMessage,
  LargeLanguageModel,
  mergeCredentials,
  TChatModelOptions,
} from '@xpert-ai/plugin-sdk';
import { Gemini4ChatModel, gemini4Models } from './gemini4.js';
import { GeminiProviderStrategy } from '../provider.strategy.js';
import { GeminiModelCredentials, toCredentialKwargs } from '../types.js';
import {
  buildGeminiInvocationParams,
  GeminiModelOptions,
  isGeminiThinkingLevelModel,
  toGeminiFiniteNumber,
} from './model-parameters.js';

class GeminiChatGoogleGenerativeAI extends ChatGoogleGenerativeAI {
  readonly #modelOptions: GeminiModelOptions;

  constructor(fields: GoogleGenerativeAIChatInput, modelOptions: GeminiModelOptions) {
    super(fields);
    this.#modelOptions = modelOptions;
  }

  override invocationParams(options?: Parameters<ChatGoogleGenerativeAI['invocationParams']>[0]) {
    return buildGeminiInvocationParams(
      { ...super.invocationParams(options) },
      this.#modelOptions,
      this.model
    ) as ReturnType<ChatGoogleGenerativeAI['invocationParams']>;
  }
}

@Injectable()
export class GeminiLargeLanguageModel extends LargeLanguageModel {
  readonly #logger = new Logger(GeminiLargeLanguageModel.name);

  constructor(modelProvider: GeminiProviderStrategy) {
    super(modelProvider, AiModelTypeEnum.LLM);
  }

  override predefinedModels(): ReturnType<LargeLanguageModel['predefinedModels']> {
    const schemas = super.predefinedModels();
    // Google's published introductory rates for Gemini 3.8 Flash end December 31, 2026.
    if (Date.now() < Date.UTC(2027, 0, 1)) return schemas;
    return schemas.map(schema => {
      if (schema.model !== 'gemini-3.8-flash') return schema;
      const pricing = schema.pricing;
      if (!pricing || !('input' in pricing)) return schema;
      return {
        ...schema,
        pricing: {
          ...pricing,
          input: 1.5,
          output: 7.5,
          rules: pricing.rules?.map(rule => ({ ...rule, unit_price: rule.unit_price * 2 })),
        },
      };
    });
  }

  async validateCredentials(
    model: string,
    credentials: GeminiModelCredentials
  ): Promise<void> {
    try {
      const chatModel = new ChatGoogleGenerativeAI({
        ...toCredentialKwargs(credentials),
        model: model,
        maxOutputTokens: 5,
      });
      await chatModel.invoke('Hello, how are you?');
    } catch (err) {
      this.#logger.error(getErrorMessage(err));
      throw new CredentialsValidateFailedError(getErrorMessage(err));
    }
  }

  override getChatModel(
    copilotModel: ICopilotModel,
    options?: TChatModelOptions
  ) {
    const { handleLLMTokens } = options ?? {};
    const { copilot } = copilotModel;
    const { modelProvider } = copilot;

    const modelCredentials = mergeCredentials(
      modelProvider.credentials,
      options?.modelProperties
    ) as GeminiModelCredentials;
    const params = toCredentialKwargs(modelCredentials);
    const modelOptions = copilotModel.options ?? {};

    const usesThinkingLevel = isGeminiThinkingLevelModel(copilotModel.model);
    const fields = {
      ...params,
      model: copilotModel.model,
      streaming: true,
      ...(usesThinkingLevel
        ? {}
        : {
            temperature: toGeminiFiniteNumber(modelOptions['temperature']),
            topP: toGeminiFiniteNumber(modelOptions['top_p']),
            topK: toGeminiFiniteNumber(modelOptions['top_k']),
          }),
      maxOutputTokens: toGeminiFiniteNumber(modelOptions['max_output_tokens'] ?? modelOptions['max_tokens']),
      maxRetries: modelCredentials?.maxRetries,
    };
    const ChatModel = gemini4Models.has(copilotModel.model) ? Gemini4ChatModel : GeminiChatGoogleGenerativeAI;
    return new ChatModel(
      {
        ...fields,
        callbacks: [
          ...this.createHandleUsageCallbacks(
            copilot,
            copilotModel.model,
            modelCredentials,
            handleLLMTokens
          ),
          this.createHandleLLMErrorCallbacks(fields, this.#logger),
        ],
      },
      modelOptions
    );
  }
}
