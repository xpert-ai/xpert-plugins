import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { PLUGIN_NAMESPACE } from '../constants.js'
import { OpenTvScope } from './opentv-project.entity.js'

@Entity(pluginArtifactTableName(PLUGIN_NAMESPACE, 'action_log'))
@Index(['tenantId', 'organizationId', 'workspaceId', 'xpertId', 'createdAt'])
export class OpenTvActionLog extends OpenTvScope {
  @PrimaryColumn({ type: 'varchar', length: 64 }) id!: string
  @Column({ type: 'varchar', length: 64, nullable: true }) projectId!: string | null
  @Column({ type: 'varchar', length: 128 }) toolName!: string
  @Column({ type: 'text' }) inputJson!: string
  @Column({ type: 'text', nullable: true }) resultJson!: string | null
  @Column({ type: 'varchar', length: 40 }) createdAt!: string
}
