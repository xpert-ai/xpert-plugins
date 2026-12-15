import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { Injectable } from '@nestjs/common'
import {
  AgentMiddlewareStrategy,
  ConnectorRuntimeCapability,
  WorkspaceFilesRuntimeCapability,
  type AgentMiddleware,
  type ConnectorRuntimeApi,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type WorkspaceFilesApi
} from '@xpert-ai/plugin-sdk'
import { MAIL_CONNECTOR_ICON } from './branding.js'
import { MAIL_AUTH_METHOD_ID, MAIL_CONNECTOR_PROVIDER, MAIL_RUNTIME_MIDDLEWARE_NAME } from './constants.js'
import { MailConfirmationStore } from './confirmation-store.js'
import { MailConnectorError } from './errors.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { createMailTools } from './mail-tools.js'

type MailConnectorRuntimeConfig = {
  provider?: string
  connectorId?: string
  bindingId?: string
}

type HiddenAgentMiddlewareMeta = TAgentMiddlewareMeta & {
  builtin: true
}

@Injectable()
@AgentMiddlewareStrategy(MAIL_RUNTIME_MIDDLEWARE_NAME)
export class MailRuntimeMiddleware implements IAgentMiddlewareStrategy<MailConnectorRuntimeConfig> {
  constructor(
    private readonly mailService: MailProtocolService,
    private readonly confirmationStore: MailConfirmationStore
  ) {}

  readonly meta: HiddenAgentMiddlewareMeta = {
    name: MAIL_RUNTIME_MIDDLEWARE_NAME,
    label: {
      en_US: 'Mail connector runtime',
      zh_Hans: '通用邮箱连接器运行时'
    },
    description: {
      en_US: 'Hidden runtime implementation used by the platform connector middleware for IMAP/SMTP mail.',
      zh_Hans: '供平台连接器中间件调用的通用 IMAP/SMTP 邮箱隐藏运行时实现。'
    },
    icon: MAIL_CONNECTOR_ICON,
    builtin: true,
    configSchema: {
      type: 'object',
      properties: {}
    }
  }

  createMiddleware(options: MailConnectorRuntimeConfig, context: IAgentMiddlewareContext): AgentMiddleware {
    const bindingId = readOptionalString(options.bindingId)
    const connectorId = readOptionalString(options.connectorId)

    return {
      name: MAIL_RUNTIME_MIDDLEWARE_NAME,
      tools: createMailTools({
        mailService: this.mailService,
        confirmationStore: this.confirmationStore,
        getConnection: async () => {
          const workspaceId = context.workspaceId
          if (!workspaceId && !bindingId) {
            throw new MailConnectorError('MAIL_RUNTIME_UNAVAILABLE', 'Mail tools require a workspace or binding context.')
          }
          const connectorRuntime = context.runtime?.capabilities?.get(ConnectorRuntimeCapability)
          const api = requireConnectorRuntime(connectorRuntime)
          const resolved = await api.getConnectorCredential({
            ...(bindingId ? { bindingId } : {}),
            ...(workspaceId ? { workspaceId } : {}),
            provider: MAIL_CONNECTOR_PROVIDER,
            ...(connectorId ? { connectorId } : {})
          })
          if (resolved.authMethodId !== MAIL_AUTH_METHOD_ID) {
            throw new MailConnectorError(
              'MAIL_AUTH_FAILED',
              `The Mail connector authentication method '${resolved.authMethodId}' is invalid.`
            )
          }
          return {
            connectorId: resolved.connectorId,
            credentials: resolved.credentials
          }
        },
        getWorkspaceFiles: () =>
          requireWorkspaceFiles(context.runtime?.capabilities?.get(WorkspaceFilesRuntimeCapability))
      })
    }
  }
}

function requireConnectorRuntime(
  value: ConnectorRuntimeApi | undefined
): Required<Pick<ConnectorRuntimeApi, 'getConnectorCredential'>> {
  if (!value?.getConnectorCredential) {
    throw new MailConnectorError(
      'MAIL_RUNTIME_UNAVAILABLE',
      'The platform.connector runtime capability with getConnectorCredential support is required.'
    )
  }
  return { getConnectorCredential: value.getConnectorCredential.bind(value) }
}

function requireWorkspaceFiles(
  value: WorkspaceFilesApi | undefined
): Pick<WorkspaceFilesApi, 'readRuntimeBuffer' | 'writeRuntimeBuffer'> {
  if (!value?.readRuntimeBuffer || !value.writeRuntimeBuffer) {
    throw new MailConnectorError(
      'MAIL_RUNTIME_UNAVAILABLE',
      'The platform.workspace.files runtime capability is required for email attachments.'
    )
  }
  return {
    readRuntimeBuffer: value.readRuntimeBuffer.bind(value),
    writeRuntimeBuffer: value.writeRuntimeBuffer.bind(value)
  }
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
