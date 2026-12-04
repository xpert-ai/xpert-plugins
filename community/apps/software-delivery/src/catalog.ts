import { localizedText, text } from './i18n.js'
import { readFileSync } from 'node:fs'
import { submitter, submitterPath } from './submitter.js'
import {
  projectTaskConfigurationSchema,
  XpertTypeEnum,
  type PluginMarketplaceContribution,
  type TAvatar,
} from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import {
  roles,
  agent,
  template,
  type,
  pkg,
  type Role,
} from './domain.js'
const keys = Object.keys(roles) as Role[]
export const templates: XpertTemplateContribution[] = keys.map((role) => {
  const name = template(role),
    key = agent(role),
    title = roles[role]
  const portrait = readFileSync(
    new URL(`../assets/avatars/${role}.png`, import.meta.url),
  )
  const avatar: TAvatar = {
    appearance: { kind: 'image', version: 1 },
    url: `data:image/png;base64,${portrait.toString('base64')}`,
  }
  const providers = [
    agent(role),
    ...(role === 'developer'
      ? ['project-tasks', 'ProComputer', 'SandboxShell']
      : []),
  ]
  const order = providers.map((_, i) => key + '_middleware_' + i)
  const prompt = text(`roles.${role}Description`)
  return {
    key: name,
    type: XpertTypeEnum.Agent,
    primaryAgentKey: key,
    title: localizedText(`roles.${role}`),
    avatar,
    description: localizedText(`roles.${role}Description`),
    manifest: {
      schemaVersion: 2,
      version: pkg.version,
      execution: { offline: 'requires-online' },
      ...(role === 'developer'
        ? {
            files: {
              scope: 'user' as const,
              entries: [
                {
                  kind: 'file' as const,
                  path: submitterPath,
                  content: submitter,
                  contentVersion: pkg.version,
                  policy: 'create-only' as const,
                },
              ],
            },
          }
        : {}),
    },
    default: role === 'coordinator',
    dependencies: { plugins: [pkg.name] },
    dslContent: JSON.stringify({
      team: {
        name,
        title,
        avatar,
        type: 'agent',
        version: '1',
        ...(role === 'developer' ? { workspaceDataScope: 'user' } : {}),
        options: {
          templateKey: name,
          workspaceScope: {
            mode: 'project-required',
            onMissing: 'create',
            projectType: type,
          },
          workbench: {
            initialLayout: 'workbench-maximized',
            defaultViewKey: 'software_delivery.views__results',
          },
        },
        agent: { key },
        features: {
          sandbox: {
            enabled: role === 'developer',
            ...(role === 'developer' ? { provider: 'docker-sandbox' } : {}),
          },
        },
        agentConfig: { recursionLimit: role === 'developer' ? 240 : 120 },
      },
      nodes: [
        {
          key,
          type: 'agent',
          position: { x: 240, y: 30 },
          entity: {
            key,
            name: key,
            title,
            avatar,
            prompt,
            options: { parallelToolCalls: false, middlewares: { order } },
          },
        },
        ...providers.map((provider, i) => ({
          key: order[i],
          type: 'workflow',
          position: { x: i * 230, y: 260 },
          entity: {
            key: order[i],
            type: 'middleware',
            provider,
            required: true,
            options: {},
          },
        })),
      ],
      connections: order.map((to) => ({
        key: key + '/' + to,
        type: 'workflow',
        from: key,
        to,
        required: true,
      })),
    }),
  }
})
export const app: PluginMarketplaceContribution = {
  type: 'app',
  name: 'delivery',
  displayName: localizedText('app.name'),
  description: localizedText('app.description'),
  projectTypes: [
    {
      key: 'delivery',
      title: localizedText('project.title'),
      binding: { kind: 'project' },
      configuration: {
        providerKey: 'software_delivery.configuration',
        schema: {
          ...projectTaskConfigurationSchema(),
          properties: {
            ...projectTaskConfigurationSchema().properties,
            deliveryRepository: {type: 'string', title: localizedText('project.repository')},
            deliveryBranch: {type: 'string', title: localizedText('project.branch')},
            deliveryEnvironment: {type: 'string', title: localizedText('project.environment')},
          }
        },
      },
    },
  ],
  appConfig: {
    scope: 'organization',
    assistantTemplateKey: template('coordinator'),
    assistantSuite: {
      version: '1',
      coordinatorAgentKey: agent('coordinator'),
      roles: keys
        .filter((r) => r !== 'coordinator')
        .map((r) => ({
          key: r,
          templateKey: template(r),
          primaryAgentKey: agent(r),
          title: localizedText(`roles.${r}`),
        })),
    },
    workspace: {
      mode: 'dedicated',
      name: localizedText('workspace.name'),
      description: localizedText('workspace.description'),
      sharing: 'organization',
    },
    knowledgebases: [],
    modelRequirements: { primary: true },
    presentation: {
      tagline: localizedText('app.tagline'),
      longDescription: localizedText('app.longDescription'),
      developer: 'Community',
      screenshots: [],
      features: [],
    },
  },
}
