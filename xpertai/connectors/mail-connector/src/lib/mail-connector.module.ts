import { XpertServerPlugin } from '@xpert-ai/plugin-sdk'
import { MailConfirmationStore } from './confirmation-store.js'
import { ImapClientFactory } from './imap-client.factory.js'
import { MailConnectorStrategy } from './mail-connector.strategy.js'
import { MailProtocolService } from './mail-protocol.service.js'
import { MailReferenceService } from './mail-reference.service.js'
import { MailRuntimeMiddleware } from './mail-runtime.middleware.js'
import { SmtpClientFactory } from './smtp-client.factory.js'

@XpertServerPlugin({
  imports: [],
  providers: [
    ImapClientFactory,
    SmtpClientFactory,
    MailReferenceService,
    MailConfirmationStore,
    MailProtocolService,
    MailConnectorStrategy,
    MailRuntimeMiddleware
  ]
})
export class MailConnectorPluginModule {}
