import type { ProjectConfigurationValues } from '@xpert-ai/contracts'
import type { RepositoryGrant } from './entities.js'
import type { Target } from './domain.js'
export const legacyBindingValues = (target: Target): ProjectConfigurationValues => ({
  deliveryRepository: JSON.stringify(['legacy', target.projectId, target.repository]),
  deliveryBranch: target.base,
  deliveryEnvironment: 'legacy'
})
export const sameBinding = (a: ProjectConfigurationValues, b: ProjectConfigurationValues) =>
  ['deliveryRepository', 'deliveryBranch', 'deliveryEnvironment'].every((key) => a[key] === b[key])

export const repositoryChoice = (g: Pick<RepositoryGrant, 'connection' | 'repository'>) =>
  JSON.stringify([g.connection, g.repository])
export const bindingValues = (
  g?: Pick<RepositoryGrant, 'connection' | 'repository' | 'base' | 'environment'>
): ProjectConfigurationValues => ({
  deliveryRepository: g ? repositoryChoice(g) : '',
  deliveryBranch: g?.base ?? '',
  deliveryEnvironment: g?.environment ?? ''
})
export const hasBindingValues = (values: ProjectConfigurationValues) =>
  ['deliveryRepository', 'deliveryBranch', 'deliveryEnvironment'].some((key) => values[key] !== undefined)
export const selectedGrant = (rows: RepositoryGrant[], values: ProjectConfigurationValues) =>
  rows.find(
    (g) =>
      repositoryChoice(g) === values.deliveryRepository &&
      g.base === values.deliveryBranch &&
      g.environment === values.deliveryEnvironment
  )
