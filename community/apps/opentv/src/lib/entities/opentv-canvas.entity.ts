import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { PLUGIN_NAMESPACE } from '../constants.js'
import { OpenTvScope } from './opentv-project.entity.js'

@Entity(pluginArtifactTableName(PLUGIN_NAMESPACE, 'canvas'))
@Index(['tenantId', 'organizationId', 'workspaceId', 'xpertId', 'projectId', 'revision'], { unique: true })
export class OpenTvCanvas extends OpenTvScope {
  @PrimaryColumn({ type: 'varchar', length: 64 }) id!: string
  @Column({ type: 'varchar', length: 64 }) projectId!: string
  @Column({ type: 'int' }) revision!: number
  @Column({ type: 'text' }) graphJson!: string
  @Column({ type: 'varchar', length: 40 }) createdAt!: string
  @Column({ type: 'varchar', length: 40 }) updatedAt!: string
}
