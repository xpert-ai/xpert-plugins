import { LarkNotificationChannel } from './lark-notification.channel.js'
import { LarkEventDispatch, LarkEventIngress } from './lark-event-ingress.js'
import { LarkEventCardAccess } from './lark-event-card-access.service.js'
import { LarkEventSource } from './lark-event-source.js'
import { LarkEventRoute, LarkEventFact } from './event-journal.js'
import chalk from 'chalk'
import { XpertServerPlugin, IOnPluginBootstrap, IOnPluginDestroy } from '@xpert-ai/plugin-sdk'
import { CqrsModule } from '@nestjs/cqrs'
import { DiscoveryModule } from '@nestjs/core'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Logger } from '@nestjs/common'

import { LarkChannelStrategy } from './lark-channel.strategy.js'
import { LarkIntegrationStrategy } from './lark-integration.strategy.js'
import { LarkHooksController } from './lark.controller.js'
import { LarkConversationService } from './conversation.service.js'
import { LarkTokenStrategy } from './auth/lark-token.strategy.js'
import { LarkChatDispatchService } from './handoff/lark-chat-dispatch.service.js'
import { LarkChatRunStateService } from './handoff/lark-chat-run-state.service.js'
import { LarkChatStreamCallbackProcessor } from './handoff/lark-chat-callback.processor.js'
import { LarkCapabilityService } from './lark-capability.service.js'
import { LarkInboundIdentityService } from './lark-inbound-identity.service.js'
import { LarkContextToolService } from './lark-context-tool.service.js'
import { LarkConversationBindingSchemaService } from './lark-conversation-binding-schema.service.js'
import { LarkLongConnectionService } from './lark-long-connection.service.js'
import { LarkGroupMentionWindowService } from './lark-group-mention-window.service.js'
import { LarkRecipientDirectoryService } from './lark-recipient-directory.service.js'
import { LarkConversationBindingEntity } from './entities/lark-conversation-binding.entity.js'
import { LarkTriggerBindingEntity } from './entities/lark-trigger-binding.entity.js'
import { LarkMessageFileEntity, LarkMessageLogEntity } from './entities/index.js'
import {
  LarkConversationContextMiddleware,
  LarkLocalHistoryMiddleware,
  LarkNotifyMiddleware,
  LarkRuntimeMiddleware
} from './middlewares/index.js'
import { LarkTriggerStrategy } from './workflow/lark-trigger.strategy.js'
import { LarkTriggerAggregationService } from './workflow/lark-trigger-aggregation.service.js'
import { LarkTriggerFlushProcessor } from './workflow/lark-trigger-flush.processor.js'
import { LarkSourceStrategy } from './source.strategy.js'
import { LarkDocTransformerStrategy } from './transformer.strategy.js'
import { Handlers } from './handoff/commands/handlers/index.js'
import { LARK_CONVERSATION_QUEUE_SERVICE, LARK_LONG_CONNECTION_SERVICE } from './tokens.js'
import { LarkIntegrationViewProvider } from './views/index.js'
import { LarkMessageHistoryService } from './lark-message-history.service.js'
import { LarkMessageHistoryQueueService } from './lark-message-history-queue.service.js'
import { LarkMessageHistoryQueueProcessor } from './lark-message-history-queue.processor.js'
import { LarkMessageHistorySchemaService } from './lark-message-history-schema.service.js'

@XpertServerPlugin({
  imports: [
    DiscoveryModule,
    CqrsModule,
    TypeOrmModule.forFeature([
      LarkEventRoute, LarkEventFact, LarkEventDispatch,
      LarkConversationBindingEntity,
      LarkTriggerBindingEntity,
      LarkMessageLogEntity,
      LarkMessageFileEntity
    ])
  ],
  entities: [LarkEventRoute, LarkEventFact, LarkEventDispatch, LarkConversationBindingEntity, LarkTriggerBindingEntity, LarkMessageLogEntity, LarkMessageFileEntity],
  controllers: [LarkHooksController],
  providers: [
    LarkNotificationChannel,
    LarkEventIngress, LarkEventSource, LarkEventCardAccess,
    LarkConversationService,
    LarkConversationBindingSchemaService,
    LarkContextToolService,
    LarkGroupMentionWindowService,
    LarkChannelStrategy,
    LarkCapabilityService,
    LarkInboundIdentityService,
    LarkIntegrationStrategy,
    LarkTriggerStrategy,
    LarkTriggerAggregationService,
    LarkTriggerFlushProcessor,
    LarkLongConnectionService,
    LarkChatDispatchService,
    LarkChatRunStateService,
    LarkChatStreamCallbackProcessor,
    LarkRecipientDirectoryService,
    LarkMessageHistoryService,
    LarkMessageHistorySchemaService,
    LarkMessageHistoryQueueService,
    LarkMessageHistoryQueueProcessor,
    LarkIntegrationViewProvider,
    LarkTokenStrategy,
    LarkConversationContextMiddleware,
    LarkLocalHistoryMiddleware,
    LarkNotifyMiddleware,
    LarkRuntimeMiddleware,
    LarkSourceStrategy,
    LarkDocTransformerStrategy,
    {
      provide: LARK_LONG_CONNECTION_SERVICE,
      useExisting: LarkLongConnectionService
    },
    {
      provide: LARK_CONVERSATION_QUEUE_SERVICE,
      useExisting: LarkConversationService
    },
    ...Handlers
  ],
  exports: [
    LarkChannelStrategy,
    LarkCapabilityService,
    LarkIntegrationStrategy,
    LarkTriggerStrategy,
    LarkLongConnectionService,
    LarkChatDispatchService,
    LarkRecipientDirectoryService,
    LarkGroupMentionWindowService,
    LarkContextToolService,
    LarkMessageHistoryService,
    LarkLocalHistoryMiddleware,
    LarkConversationContextMiddleware,
    LarkNotifyMiddleware,
    LarkRuntimeMiddleware
  ]
})
export class IntegrationLarkPlugin implements IOnPluginBootstrap, IOnPluginDestroy {
  private logEnabled = true
  private readonly logger = new Logger(IntegrationLarkPlugin.name)

  constructor(private readonly messageHistorySchemaService: LarkMessageHistorySchemaService) {}

  onPluginBootstrap(): void {
    // Index creation may scan a large history table. Keep plugin startup and
    // trigger publishing available while the PostgreSQL concurrent build runs.
    void this.messageHistorySchemaService
      .ensureSchema()
      .catch((error) => this.logger.warn(`Unable to initialize Lark history search schema: ${String(error)}`))
    if (this.logEnabled) {
      console.log(chalk.green(`${IntegrationLarkPlugin.name} is being bootstrapped...`))
    }
  }

  onPluginDestroy(): void | Promise<void> {
    if (this.logEnabled) {
      console.log(chalk.green(`${IntegrationLarkPlugin.name} is being destroyed...`))
    }
  }
}
