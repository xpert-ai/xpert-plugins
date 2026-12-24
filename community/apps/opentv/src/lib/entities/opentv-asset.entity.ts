import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { PLUGIN_NAMESPACE } from '../constants.js'
import { OpenTvScope } from './opentv-project.entity.js'

@Entity(pluginArtifactTableName(PLUGIN_NAMESPACE, 'asset'))
@Index(['tenantId', 'organizationId', 'workspaceId', 'xpertId', 'projectId'])
export class OpenTvAsset extends OpenTvScope {
  @PrimaryColumn({ type: 'varchar', length: 64 }) id!: string
  @Column({ type: 'varchar', length: 64 }) projectId!: string
  @Column({ type: 'varchar', length: 32 }) kind!: 'image' | 'video' | 'audio' | 'document' | 'other'
  @Column({ type: 'varchar', length: 512 }) uri!: string
  @Column({ type: 'text', nullable: true }) metadataJson!: string | null
  @Column({ type: 'varchar', length: 40 }) createdAt!: string
}
