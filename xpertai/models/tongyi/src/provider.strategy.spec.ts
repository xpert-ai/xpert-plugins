import { AiModelTypeEnum } from '@xpert-ai/contracts'
import { CredentialsValidateFailedError } from '@xpert-ai/plugin-sdk'
import { TongyiProviderStrategy } from './provider.strategy.js'
import {
  TongyiCodingPlanBaseUrl,
  TongyiCredentialValidationModel,
  TongyiPlanCredentialValidationModel,
  TongyiTokenPlanBaseUrl,
  type TongyiCredentials
} from './types.js'

describe('TongyiProviderStrategy.validateProviderCredentials', () => {
  const credentials: TongyiCredentials = {
    dashscope_api_key: 'test-key'
  }

  it('validates DashScope keys with qwen3.8-flash', async () => {
    const strategy = new TongyiProviderStrategy()
    const validateCredentials = jest.fn().mockResolvedValue(undefined)
    jest.spyOn(strategy, 'getModelManager').mockReturnValue({ validateCredentials } as never)
    await strategy.validateProviderCredentials(credentials)
    expect(strategy.getModelManager).toHaveBeenCalledWith(AiModelTypeEnum.LLM)
    expect(validateCredentials).toHaveBeenCalledWith(TongyiCredentialValidationModel, credentials)
  })

  it('keeps workspace authentication on the realtime handshake', async () => {
    const strategy = new TongyiProviderStrategy()
    const validateCredentials = jest.fn().mockResolvedValue(undefined)
    const workspaceCredentials: TongyiCredentials = {
      ...credentials,
      api_host: 'example.cn-beijing.maas.aliyuncs.com'
    }
    jest.spyOn(strategy, 'getModelManager').mockReturnValue({ validateCredentials } as never)
    await strategy.validateProviderCredentials(workspaceCredentials)
    expect(strategy.getModelManager).toHaveBeenCalledWith(AiModelTypeEnum.REALTIME)
    expect(validateCredentials).toHaveBeenCalledWith('qwen3.8-omni-flash-realtime', workspaceCredentials)
  })

  it('validates Token Plan keys with qwen3.7-plus against the Token Plan base URL', async () => {
    const strategy = new TongyiProviderStrategy()
    const validateCredentials = jest.fn().mockResolvedValue(undefined)
    const tokenPlanCredentials: TongyiCredentials = {
      dashscope_api_key: 'sk-sp-test-key',
      credential_mode: 'token_plan'
    }
    jest.spyOn(strategy, 'getModelManager').mockReturnValue({ validateCredentials } as never)

    expect(strategy.getBaseUrl(tokenPlanCredentials)).toBe(TongyiTokenPlanBaseUrl)
    await strategy.validateProviderCredentials(tokenPlanCredentials)
    expect(strategy.getModelManager).toHaveBeenCalledWith(AiModelTypeEnum.LLM)
    expect(validateCredentials).toHaveBeenCalledWith(TongyiPlanCredentialValidationModel, tokenPlanCredentials)
  })

  it('validates Token Plan keys with qwen3.7-plus even when api_host matches the Bailian maas host pattern', async () => {
    const strategy = new TongyiProviderStrategy()
    const validateCredentials = jest.fn().mockResolvedValue(undefined)
    const tokenPlanWithHost: TongyiCredentials = {
      dashscope_api_key: 'sk-sp-test-key',
      credential_mode: 'token_plan',
      api_host: 'token-plan.cn-beijing.maas.aliyuncs.com'
    }
    jest.spyOn(strategy, 'getModelManager').mockReturnValue({ validateCredentials } as never)

    expect(strategy.getBaseUrl(tokenPlanWithHost)).toBe(TongyiTokenPlanBaseUrl)
    await strategy.validateProviderCredentials(tokenPlanWithHost)
    expect(strategy.getModelManager).toHaveBeenCalledWith(AiModelTypeEnum.LLM)
    expect(validateCredentials).toHaveBeenCalledWith(TongyiPlanCredentialValidationModel, tokenPlanWithHost)
  })

  it('validates Coding Plan keys with qwen3.7-plus against the Coding Plan base URL', async () => {
    const strategy = new TongyiProviderStrategy()
    const validateCredentials = jest.fn().mockResolvedValue(undefined)
    const codingPlanCredentials: TongyiCredentials = {
      dashscope_api_key: 'sk-sp-test-key',
      credential_mode: 'coding_plan'
    }
    jest.spyOn(strategy, 'getModelManager').mockReturnValue({ validateCredentials } as never)

    expect(strategy.getBaseUrl(codingPlanCredentials)).toBe(TongyiCodingPlanBaseUrl)
    await strategy.validateProviderCredentials(codingPlanCredentials)
    expect(strategy.getModelManager).toHaveBeenCalledWith(AiModelTypeEnum.LLM)
    expect(validateCredentials).toHaveBeenCalledWith(TongyiPlanCredentialValidationModel, codingPlanCredentials)
  })

  it('wraps upstream 401 authentication errors in CredentialsValidateFailedError so the host does not return 401', async () => {
    const strategy = new TongyiProviderStrategy()
    const upstream401 = Object.assign(new Error('401 invalid access token or token expired'), { status: 401 })
    const validateCredentials = jest.fn().mockRejectedValue(upstream401)
    jest.spyOn(strategy, 'getModelManager').mockReturnValue({ validateCredentials } as never)
    jest.spyOn(strategy, 'getProviderSchema').mockReturnValue({ provider: 'tongyi' } as never)
    jest.spyOn(strategy.logger, 'error').mockImplementation(() => undefined)

    await expect(strategy.validateProviderCredentials(credentials)).rejects.toBeInstanceOf(
      CredentialsValidateFailedError
    )
  })
})
