import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { NAMESPACE } from './constants.js'
import type { Brief, Evidence, Stage } from './schemas.js'
@Entity(pluginArtifactTableName(NAMESPACE, 'brief'))
@Index(['tenantId', 'organizationId', 'projectId'])
export class VideoBrief {
  @PrimaryColumn('uuid') id!: string
  @Column({ type: 'uuid', nullable: true }) tenantId!: string | null
  @Column({ type: 'uuid', nullable: true }) organizationId!: string | null
  @Column('uuid') projectId!: string
  @Column('uuid') createdById!: string
  @Column('uuid') bindingId!: string
  @Column('int') revision!: number
  @Column('jsonb') brief!: Brief
  @Column({ type: 'uuid', nullable: true }) instanceId!: string | null
  @Column('timestamptz') createdAt!: Date
}
@Entity(pluginArtifactTableName(NAMESPACE, 'work'))
@Index(['tenantId', 'organizationId', 'projectId', 'briefId'])
export class VideoWork {
  @PrimaryColumn('uuid') id!: string
  @Column({ type: 'uuid', nullable: true }) tenantId!: string | null
  @Column({ type: 'uuid', nullable: true }) organizationId!: string | null
  @Column('uuid') projectId!: string
  @Column('uuid') briefId!: string
  @Column('varchar') stage!: Stage
  @Column('jsonb') context!: object
  @Column({ type: 'jsonb', nullable: true }) evidence!: Evidence | null
  @Column('timestamptz') createdAt!: Date
}
