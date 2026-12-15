import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const packageManifest = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf8')) as {
  name: string
  version: string
  xpert: { plugin: { level: string } }
}

jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: object) => target,
  ConnectorStrategyKey: () => (target: object) => target,
  XpertServerPlugin: () => (target: object) => target,
  ConnectorRuntimeCapability: { id: 'platform.connector' },
  WorkspaceFilesRuntimeCapability: { id: 'platform.workspace.files' }
}))
jest.mock('@langchain/core/tools', () => ({
  tool: (handler: object, config: object) => ({ ...config, invoke: handler })
}))

import plugin, {
  MAIL_AUTH_METHOD_ID,
  MAIL_CONNECTOR_ACTION_DESCRIPTORS,
  MAIL_CONNECTOR_PROVIDER,
  MAIL_RUNTIME_MIDDLEWARE_NAME,
  MailConnectorPluginModule,
  MailConnectorStrategy,
  MailProtocolService,
  MailRuntimeMiddleware,
  createMailActions,
  parseMailConnectorCredential
} from './index.js'

describe('Mail connector plugin entry', () => {
  it('keeps runtime metadata aligned with package.json', () => {
    expect(plugin.meta.name).toBe(packageManifest.name)
    expect(plugin.meta.version).toBe(packageManifest.version)
    expect(plugin.meta.level).toBe(packageManifest.xpert.plugin.level)
    expect(plugin.meta.category).toBe('middleware')
    expect(plugin.meta.icon).toMatchObject({
      type: 'image',
      value: expect.stringMatching(/^data:image\/svg\+xml;base64,/)
    })
  })

  it('declares mail integration permissions and exports deterministic protocol APIs', () => {
    expect(plugin.permissions).toEqual([{ type: 'integration', service: 'mail', operations: ['read', 'write'] }])
    expect(MAIL_CONNECTOR_PROVIDER).toBe('mail')
    expect(MAIL_AUTH_METHOD_ID).toBe('imap_smtp')
    expect(MAIL_RUNTIME_MIDDLEWARE_NAME).toBe('ConnectorRuntime:mail')
    expect(MailConnectorPluginModule).toBeDefined()
    expect(MailConnectorStrategy).toBeDefined()
    expect(MailRuntimeMiddleware).toBeDefined()
    expect(MailProtocolService).toBeDefined()
    expect(typeof parseMailConnectorCredential).toBe('function')
    expect(typeof createMailActions).toBe('function')
    expect(MAIL_CONNECTOR_ACTION_DESCRIPTORS).toHaveLength(9)
    expect(createMailActions(new MailProtocolService()).list()).toEqual(MAIL_CONNECTOR_ACTION_DESCRIPTORS)
  })
})
