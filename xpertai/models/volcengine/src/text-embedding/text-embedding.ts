import { Embeddings } from '@langchain/core/embeddings'
import { AiModelTypeEnum, type ICopilotModel } from '@xpert-ai/contracts'
import { Injectable } from '@nestjs/common'
import {
  CredentialsValidateFailedError,
  getErrorMessage,
  TextEmbeddingModelManager,
  type TChatModelOptions
} from '@xpert-ai/plugin-sdk'
import { VolcengineProviderStrategy } from '../provider.strategy.js'
import type { VolcengineModelCredentials } from '../types.js'
import { VolcengineTextEmbeddings } from './embeddings.js'

@Injectable()
export class VolcengineTextEmbeddingModel extends TextEmbeddingModelManager {
  constructor(override readonly modelProvider: VolcengineProviderStrategy) {
    super(modelProvider, AiModelTypeEnum.TEXT_EMBEDDING)
  }
  getEmbeddingInstance(model: ICopilotModel, runtime?: TChatModelOptions): Embeddings {
    return new VolcengineTextEmbeddings({
      credentials: model.copilot.modelProvider.credentials as VolcengineModelCredentials,
      model: model.model || model.copilot.copilotModel.model,
      dimensions: typeof model.options?.dimensions === 'number' ? model.options.dimensions : undefined,
      runtime
    })
  }
  async validateCredentials(model: string, credentials: VolcengineModelCredentials): Promise<void> {
    try {
      await new VolcengineTextEmbeddings({ model, credentials, maxRetries: 0, timeout: 10_000 }).embedQuery('ping')
    } catch (error) {
      throw new CredentialsValidateFailedError(getErrorMessage(error))
    }
  }
}
