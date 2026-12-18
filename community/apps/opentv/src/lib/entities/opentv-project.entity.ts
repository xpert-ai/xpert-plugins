import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { PLUGIN_NAMESPACE } from '../constants.js'

export abstract class OpenTvScope {
  @Column({ type: 'varchar', length: 128 }) tenantId!: string
  @Column({ type: 'varchar', length: 128, nullable: true }) organizationId!: string | null
  @Column({ type: 'varchar', length: 128, nullable: true }) workspaceId!: string | null
  @Column({ type: 'varchar', length: 128, nullable: true }) xpertId!: string | null
}

@Entity(pluginArtifactTableName(PLUGIN_NAMESPACE, 'project'))
@Index(['tenantId', 'organizationId', 'workspaceId', 'xpertId', 'name'], { unique: true })
export class OpenTvProject extends OpenTvScope {
  @PrimaryColumn({ type: 'varchar', length: 64 }) id!: string
  @Column({ type: 'varchar', length: 160 }) name!: string
  @Column({ type: 'text', nullable: true }) description!: string | null
  @Column({ type: 'varchar', length: 32, default: 'draft' }) status!: 'draft' | 'active' | 'archived'
  @Column({ type: 'varchar', length: 64, nullable: true }) upstreamProjectId!: string | null
  @Column({ type: 'varchar', length: 128, nullable: true }) createdBy!: string | null
  @Column({ type: 'varchar', length: 40 }) createdAt!: string
  @Column({ type: 'varchar', length: 40 }) updatedAt!: string
}
