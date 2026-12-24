import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { PLUGIN_NAMESPACE } from '../constants.js'
import { OpenTvScope } from './opentv-project.entity.js'

@Entity(pluginArtifactTableName(PLUGIN_NAMESPACE, 'job'))
@Index(['tenantId', 'organizationId', 'workspaceId', 'xpertId', 'projectId', 'status'])
export class OpenTvJob extends OpenTvScope {
  @PrimaryColumn({ type: 'varchar', length: 64 }) id!: string
  @Column({ type: 'varchar', length: 64 }) projectId!: string
  @Column({ type: 'varchar', length: 64 }) kind!: string
  @Column({ type: 'varchar', length: 32 }) status!: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  @Column({ type: 'text', nullable: true }) inputJson!: string | null
  @Column({ type: 'text', nullable: true }) outputJson!: string | null
  @Column({ type: 'varchar', length: 128, nullable: true }) errorCode!: string | null
  @Column({ type: 'varchar', length: 40 }) createdAt!: string
  @Column({ type: 'varchar', length: 40 }) updatedAt!: string
}
