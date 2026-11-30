import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { ns, type Step, type Evidence, type Target } from './domain.js'
abstract class Scoped {
  @PrimaryColumn('uuid') id!: string
  @Column('uuid') tenantId!: string
  @Column('uuid') organizationId!: string
  @Column('uuid') projectId!: string
}
@Entity(pluginArtifactTableName(ns, 'requirement'))
@Index(['projectId', 'tenantId', 'organizationId', 'requestKey'], {
  unique: true,
})
export class Requirement extends Scoped {
  @Column('varchar') requestKey!: string
  @Column('uuid') requester!: string
  @Column('uuid') coordinator!: string
  @Column('uuid') developer!: string
  @Column('uuid') reviewer!: string
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) feedback!: string[]
  @Column('text') brief!: string
  @Column('jsonb') target!: Target
  @Column({ type: 'uuid', nullable: true }) instance!: string | null
}
@Entity(pluginArtifactTableName(ns, 'work'))
@Index(['projectId', 'caseId', 'roundId', 'step'])
export class Work extends Scoped {
  @Column('uuid') caseId!: string
  @Column('uuid') roundId!: string
  @Column('uuid') nodeId!: string
  @Column('varchar') step!: Step
  @Column({ type: 'uuid', nullable: true }) executor!: string | null
  @Column({ type: 'uuid', nullable: true }) conversation!: string | null
  @Column({ type: 'uuid', nullable: true }) taskId!: string | null
  @Column({ type: 'jsonb', nullable: true }) result!: Evidence | null
  @Column({ type: 'varchar', nullable: true }) hash!: string | null
}
/** An accountable acceptance correction preserves the original independent opinion. */
@Entity(pluginArtifactTableName(ns, 'acceptance_return'))
@Index(['tenantId', 'organizationId', 'projectId', 'caseId', 'roundId'], { unique: true })
export class AcceptanceReturn extends Scoped {
  @Column('uuid') caseId!: string
  @Column('uuid') roundId!: string
  @Column('uuid') reviewId!: string
  @Column('varchar') reviewHash!: string
  @Column('uuid') requestedBy!: string
  @Column('text') reason!: string
  @Column('timestamptz') createdAt!: Date
}
@Entity(pluginArtifactTableName(ns, 'decision_notice'))
@Index(['binding', 'revision', 'attention'], { unique: true })
export class Notice extends Scoped {
  @Column('uuid') attention!: string
  @Column('uuid') binding!: string
  @Column('int') revision!: number
  @Column('uuid') userId!: string
  @Column('uuid') caseId!: string
  @Column('int') version!: number
  @Column('int') generation!: number
  @Column('varchar') inputDigest!: string
  @Column('timestamptz') created!: Date
  @Column({ type: 'timestamptz', nullable: true }) due!: Date | null
  @Column({ type: 'uuid', nullable: true }) message!: string | null
  @Column({ type: 'varchar', nullable: true }) choice!: string | null
}

@Entity(pluginArtifactTableName(ns, 'repository_grant'))
@Index(
  [
    'tenantId',
    'organizationId',
    'connection',
    'repository',
    'base',
    'environment',
  ],
  { unique: true },
)
export class RepositoryGrant {
  @PrimaryColumn('uuid') id!: string
  @Column('uuid') tenantId!: string
  @Column('uuid') organizationId!: string
  @Column('varchar') connection!: string
  @Column('varchar') repository!: string
  @Column('varchar') base!: string
  @Column('varchar') environment!: string
  /** Null grants this combination to all delivery projects within this organization. */
  @Column({ type: 'jsonb', nullable: true }) projectIds!: string[] | null
  @Column('boolean') enabled!: boolean
  @Column('int') revision!: number
  @Column('uuid') updatedBy!: string
}
@Entity(pluginArtifactTableName(ns, 'project_destination'))
@Index(['tenantId', 'organizationId', 'projectId'], { unique: true })
export class ProjectDestination extends Scoped {
  @Column('uuid') grantId!: string
  @Column('int') revision!: number
  @Column('uuid') updatedBy!: string
}
@Entity(pluginArtifactTableName(ns, 'binding_request'))
@Index(['tenantId', 'organizationId', 'projectId', 'requestKey'], {
  unique: true,
})
export class BindingRequest extends Scoped {
  @Column('uuid') requestKey!: string
  @Column('uuid') requester!: string
  @Column('uuid') coordinator!: string
  @Column('text') brief!: string
  @Column('int') bindingRevision!: number
  @Column({ type: 'uuid', nullable: true }) proposed!: string | null
  @Column({ type: 'varchar', nullable: true }) proposedDigest!: string | null
  @Column({ type: 'varchar', default: 'pending' }) state!:
    | 'pending'
    | 'confirmed'
    | 'rejected'
  @Column({ type: 'uuid', nullable: true }) chosen!: string | null
}
