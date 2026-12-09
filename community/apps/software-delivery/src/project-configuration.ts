import { localizedText } from './i18n.js'
import { ConflictException } from '@nestjs/common'
import {
  ProjectConfigurationProvider,
  type IProjectConfigurationProvider,
  type ProjectConfigurationScope
} from '@xpert-ai/plugin-sdk'
import {
  projectConfigurationValuesSchema,
  type ProjectConfigurationValues,
  type ProjectConfigurationUpdate,
  type ProjectConfigurationFieldOptions
} from '@xpert-ai/contracts'
import { Destinations, projectScope } from './destinations.js'
import { Store } from './store.js'
import { BindingRequest } from './entities.js'
import { digest } from './domain.js'

import {
  repositoryChoice,
  bindingValues,
  hasBindingValues,
  selectedGrant,
  legacyBindingValues,
  sameBinding
} from './binding-values.js'

@ProjectConfigurationProvider('software_delivery.configuration')
export class DeliveryConfiguration implements IProjectConfigurationProvider {
  constructor(
    readonly destinations: Destinations,
    readonly store: Store
  ) {}

  async form(c: ProjectConfigurationScope, stored: ProjectConfigurationValues, draft?: ProjectConfigurationValues) {
    const projection = await this.destinations.projection(c)
    const grants = await this.destinations.options(c)
    const legacy = grants.find((g) => g.id === projection.binding)
    if (projection.binding && !legacy && !hasBindingValues(stored))
      throw new ConflictException('delivery_repository_grant_revoked')
    const installationTarget = await this.destinations.legacyTarget(c)
    const installationValues = installationTarget ? legacyBindingValues(installationTarget) : undefined
    const initial = legacy ? bindingValues(legacy) : (installationValues ?? bindingValues())
    const values = draft ?? (hasBindingValues(stored) ? stored : { ...stored, ...initial })
    const branches = grants.filter((g) => repositoryChoice(g) === values.deliveryRepository)
    const environments = branches.filter((g) => g.base === values.deliveryBranch)
    const options = (items: string[]) => [...new Set(items)].map((value) => ({ value, label: value }))
    const repositories = [
      ...new Map(
        grants.map((g) => [
          repositoryChoice(g),
          {
            value: repositoryChoice(g),
            label: g.repository + ' · ' + g.connection
          }
        ])
      ).values()
    ]
    const branchOptions = options(branches.map((g) => g.base))
    const environmentOptions: ProjectConfigurationFieldOptions['items'] = options(
      environments.map((g) => g.environment)
    )
    if (installationTarget && installationValues) {
      repositories.push({
        value: String(installationValues.deliveryRepository),
        label: installationTarget.repository
      })
      if (values.deliveryRepository === installationValues.deliveryRepository) {
        branchOptions.push({
          value: installationTarget.base,
          label: installationTarget.base
        })
        if (values.deliveryBranch === installationTarget.base)
          environmentOptions.push({
            value: 'legacy',
            label: localizedText('project.existingEnvironment')
          })
      }
    }
    return {
      formValues: values,
      options: {
        deliveryRepository: { dependencies: [], items: repositories },
        deliveryBranch: {
          dependencies: ['deliveryRepository'],
          items: branchOptions
        },
        deliveryEnvironment: {
          dependencies: ['deliveryRepository', 'deliveryBranch'],
          items: environmentOptions
        }
      },
      requests: projection.pending.map((r) => ({
        id: r.id,
        title: r.brief,
        values: bindingValues(grants.find((g) => g.id === r.proposed))
      }))
    }
  }

  async validate(c: ProjectConfigurationScope, input: ProjectConfigurationUpdate) {
    await this.destinations.manage(c)
    const grants = await this.destinations.options(c)
    const values = projectConfigurationValuesSchema.parse(input.values)
    const selected = selectedGrant(grants, values)
    const legacy = await this.destinations.legacyTarget(c)
    const retained = legacy && sameBinding(values, legacyBindingValues(legacy))
    if (
      hasBindingValues(values) &&
      !selected &&
      !retained &&
      [values.deliveryRepository, values.deliveryBranch, values.deliveryEnvironment].some(Boolean)
    )
      throw new ConflictException('delivery_repository_selection_unavailable')
    if (input.confirmationId) {
      const pending = await this.destinations.db.getRepository(BindingRequest).findOneByOrFail({
        ...projectScope(c),
        id: input.confirmationId,
        requester: c.actor.userId
      })
      if (pending.state === 'rejected' || !selected) throw new ConflictException('delivery_confirmation_unavailable')
      if (
        pending.state === 'confirmed' &&
        (pending.chosen !== selected.id ||
          pending.proposedDigest !== digest([selected.id, selected.revision, bindingValues(selected)]))
      )
        throw new ConflictException('delivery_configuration_changed_refresh')
    }
    return values
  }

  async continue(c: ProjectConfigurationScope, confirmationId: string, values: ProjectConfigurationValues) {
    await this.validate(c, { revision: 0, values, confirmationId })
    const current = await this.destinations.configuration(c)
    for (const key of ['deliveryRepository', 'deliveryBranch', 'deliveryEnvironment'])
      if (current[key] !== values[key]) throw new ConflictException('delivery_configuration_changed_refresh')
    const grant = selectedGrant(await this.destinations.options(c), values)!
    const stamp = digest([grant.id, grant.revision, bindingValues(grant)])
    const repo = this.destinations.db.getRepository(BindingRequest)
    await repo.update(
      {
        ...projectScope(c),
        id: confirmationId,
        requester: c.actor.userId,
        state: 'pending'
      },
      { state: 'confirmed', chosen: grant.id, proposedDigest: stamp }
    )
    const pending = await repo.findOneByOrFail({
      ...projectScope(c),
      id: confirmationId,
      requester: c.actor.userId
    })
    if (pending.state !== 'confirmed' || pending.chosen !== grant.id || pending.proposedDigest !== stamp)
      throw new ConflictException('delivery_configuration_changed_refresh')
    await this.store.start(c, pending.coordinator, pending.requestKey, pending.brief)
  }
}
