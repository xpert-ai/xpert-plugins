import { AiModelTypeEnum } from '@xpert-ai/contracts'
import { Injectable, Logger } from '@nestjs/common'
import { AIModelProviderStrategy, CredentialsValidateFailedError, getErrorMessage, ModelProvider } from '@xpert-ai/plugin-sdk'
import {
  isTongyiPlanMode,
  isTongyiWorkspaceApiHost,
  TongyiCredentialValidationModel,
  TongyiCredentials,
  TongyiModelProvider,
  TongyiPlanCredentialValidationModel,
  toCredentialKwargs
} from './types.js'

@Injectable()
@AIModelProviderStrategy(TongyiModelProvider)
export class TongyiProviderStrategy extends ModelProvider {
  override logger = new Logger(TongyiProviderStrategy.name)

  getBaseUrl(credentials: TongyiCredentials): string {
    const params = toCredentialKwargs(credentials)
    return params.configuration.baseURL
  }

  getAuthorization(credentials: TongyiCredentials): string {
    return `Bearer ${credentials.dashscope_api_key}`
  }

  async validateProviderCredentials(credentials: TongyiCredentials): Promise<void> {
    try {
      if (isTongyiPlanMode(credentials)) {
        const modelInstance = this.getModelManager(AiModelTypeEnum.LLM)
        await modelInstance.validateCredentials(TongyiPlanCredentialValidationModel, credentials)
        return
      }
      // Workspace endpoints have their own model catalog and may not grant access to qwen3.8-flash.
      // Authentication itself is checked by the realtime WebSocket handshake.
      if (isTongyiWorkspaceApiHost(credentials.api_host)) {
        await this.getModelManager(AiModelTypeEnum.REALTIME).validateCredentials('qwen3.8-omni-flash-realtime', credentials)
        return
      }
      // qwen-turbo was retired on 2026-10-10. qwen3.8-flash is available in Beijing and Singapore.
      const modelInstance = this.getModelManager(AiModelTypeEnum.LLM)
      await modelInstance.validateCredentials(TongyiCredentialValidationModel, credentials)
    } catch (ex: unknown) {
      if (ex instanceof CredentialsValidateFailedError) {
        throw ex
      } else {
        this.logger.error(
          `${this.getProviderSchema().provider}: credentials verification failed`,
          ex instanceof Error ? ex.stack : ex
        )
        throw new CredentialsValidateFailedError(getErrorMessage(ex))
      }
    }
  }
}
