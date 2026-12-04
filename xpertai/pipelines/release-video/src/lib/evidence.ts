import { Injectable } from '@nestjs/common'
import { isDeepStrictEqual } from 'node:util'
import { IsNull } from 'typeorm'
import {
  ArtifactsRuntimeCapability,
  ProjectTasksRuntimeCapability,
  type ProjectPipelineContext,
  type ProjectPipelineOperationContext
} from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineEvidenceRef } from '@xpert-ai/contracts'
import { VideoStore, scopeWhere, conflict } from './store.js'
import { resultSchema, evidenceSchema, type Evidence } from './schemas.js'
import { canonical, digest, bytesDigest, refs } from './constants.js'
import { validateManifest, validateMediaReceipt, validateRequirementsReceipt } from './validation.js'
export const evidenceRef = (evidence: Evidence): ProjectPipelineEvidenceRef => ({
  resolverRef: refs.evidence,
  schemaRef: refs.evidenceSchema,
  objectKey: evidence.work.operationId,
  version: '1',
  digest: digest(evidence),
  producerOperationId: evidence.work.operationId
})
@Injectable()
export class VideoEvidence {
  constructor(readonly store: VideoStore) {}
  async read(c: ProjectPipelineContext, reference: ProjectPipelineEvidenceRef, access: 'read' | 'edit' = 'edit') {
    const row = await this.store.operation(c, reference.objectKey, access)
    if (!row.evidence || canonical(evidenceRef(row.evidence)) !== canonical(reference))
      throw conflict('VIDEO_EVIDENCE_IDENTITY_MISMATCH')
    return row.evidence
  }
  async input(c: ProjectPipelineOperationContext, access: 'read' | 'edit' = 'edit') {
    const input = c.inputs.previous
    if (input?.kind !== 'evidence') throw conflict('VIDEO_PREVIOUS_EVIDENCE_REQUIRED')
    const evidence = await this.read(c, input.value, access)
    if (
      evidence.work.roundId !== c.work.roundId ||
      evidence.work.generation !== c.work.generation ||
      evidence.work.inputDigest !== c.work.inputDigest
    )
      throw conflict('VIDEO_EVIDENCE_STALE')
    return evidence
  }
  async lineage(c: ProjectPipelineOperationContext) {
    const results: Evidence[] = []
    let current = c
    while (current.inputs.previous) {
      if (results.length >= 3) throw conflict('VIDEO_UPSTREAM_CHAIN_INVALID')
      const previous = await this.input(current)
      if (
        previous.work.roundId !== c.work.roundId ||
        previous.work.generation !== c.work.generation ||
        previous.work.inputDigest !== c.work.inputDigest
      )
        throw conflict('VIDEO_EVIDENCE_STALE')
      results.push(previous)
      const operation = await this.store.operation(c, previous.work.operationId)
      current = { ...operation.context, actor: c.actor }
    }
    return results.reverse()
  }
  async load(
    c: ProjectPipelineContext,
    ref: { artifactId: string; versionId: string },
    purpose: 'view' | 'copy' = 'copy'
  ) {
    const result = await this.store.capabilities
      .require(ArtifactsRuntimeCapability)
      .readArtifactVersion({ artifactId: ref.artifactId, artifactVersionId: ref.versionId, purpose })
    if (
      result.artifact.projectId !== c.projectId ||
      result.artifact.tenantId !== c.actor.tenantId ||
      (result.artifact.organizationId ?? null) !== (c.actor.organizationId ?? null)
    )
      throw conflict('VIDEO_ARTIFACT_SCOPE_MISMATCH')
    return {
      ...result,
      reference: { ...ref, fileName: result.fileName, size: result.buffer.length, sha256: bytesDigest(result.buffer) }
    }
  }
  async submit(
    c: ProjectPipelineContext,
    conversationId: string,
    operationId: string,
    taskId: string,
    manifestArtifactId?: string
  ) {
    const row = await this.store.operation(c, operationId)
    if (
      row.context.executor.conversationId !== conversationId ||
      (row.context.executor.userId ?? row.context.actor.userId) !== c.actor.userId
    )
      throw conflict('VIDEO_EXECUTOR_SCOPE_MISMATCH')
    if (row.evidence) {
      if (
        row.evidence.taskId !== taskId ||
        (manifestArtifactId && row.evidence.artifacts[0].artifactId !== manifestArtifactId)
      )
        throw conflict('VIDEO_EVIDENCE_ALREADY_SEALED')
      return { submitted: true, evidence: evidenceRef(row.evidence) }
    }
    await this.store.assertActive(row, c)
    const accepted = await this.store.capabilities.require(ProjectTasksRuntimeCapability).readAcceptance(c, taskId)
    if (!accepted || accepted.projectId !== c.projectId || accepted.taskId !== taskId)
      throw conflict('VIDEO_FORMAL_ACCEPTANCE_REQUIRED')
    if (accepted.conversationId !== conversationId || accepted.review?.mode !== 'execution')
      throw conflict('VIDEO_INDEPENDENT_EXECUTION_REVIEW_REQUIRED')
    if (accepted.artifacts.length > 30) throw conflict('VIDEO_TOO_MANY_ARTIFACTS')
    const materials = []
    for (const ref of accepted.artifacts) materials.push(await this.load(c, ref))
    const manifests = materials.filter((item) =>
      manifestArtifactId ? item.reference.artifactId === manifestArtifactId : item.fileName === 'stage-result.json'
    )
    if (manifests.length !== 1) throw conflict('VIDEO_UNIQUE_STAGE_RESULT_REQUIRED')
    const manifestFile = manifests[0]
    if (manifestFile.buffer.length > 256 * 1024) throw conflict('VIDEO_MANIFEST_TOO_LARGE')
    const manifest = resultSchema.parse(JSON.parse(manifestFile.buffer.toString('utf8')))
    if (manifest.stage !== row.stage || canonical(manifest.work) !== canonical(row.context.work))
      throw conflict('VIDEO_MANIFEST_WORK_MISMATCH')
    const brief = await this.store.get(c, row.briefId)
    const previous = row.stage === 'research' ? undefined : await this.input({ ...row.context, actor: c.actor })
    validateManifest(manifest, brief.brief, previous)
    const artifacts = [{ ...manifestFile.reference, path: 'stage-result.json', mimeType: 'application/json' }]
    const matched = new Map<string, typeof manifestFile>()
    for (const file of manifest.files) {
      const matching = materials.filter(
        (item) =>
          item !== manifestFile &&
          item.fileName === file.path.split('/').at(-1) &&
          item.reference.sha256 === file.sha256 &&
          item.reference.size === file.size
      )
      if (matching.length !== 1) throw conflict(`VIDEO_FILE_NOT_ACCEPTED:${file.path}`)
      artifacts.push({ ...file, ...matching[0].reference })
      matched.set(file.path, matching[0])
    }
    if (manifest.stage === 'produce' || manifest.stage === 'review') {
      const production = manifest.stage === 'produce' ? manifest : previous?.manifest
      const video =
        production?.stage === 'produce'
          ? production.files.find((file) => file.path === production.payload.videoPath)
          : undefined
      const media = matched.get(manifest.payload.mediaCheckPath)
      if (!video || !media) throw conflict('VIDEO_MEDIA_EVIDENCE_REQUIRED')
      validateMediaReceipt(media.buffer, brief.brief, video)
    }
    if (manifest.stage === 'review' && brief.brief.requirements) {
      const checklist = manifest.payload.requirementsCheckPath && matched.get(manifest.payload.requirementsCheckPath)
      if (!checklist) throw conflict('VIDEO_REQUIREMENTS_CHECKLIST_REQUIRED')
      validateRequirementsReceipt(checklist.buffer, brief.brief, manifest.payload.verdict)
    }
    const evidence = evidenceSchema.parse({
      schemaVersion: 1,
      stage: row.stage,
      work: row.context.work,
      briefId: row.briefId,
      taskId,
      taskRevision: accepted.taskRevision,
      decisionId: accepted.decisionId,
      reviewExecutionId: accepted.review.executionId,
      manifest,
      artifacts
    })
    // Check both active operation and acceptance again after reading bytes. No plugin transaction spans capabilities.
    await this.store.assertActive(row, c)
    const fresh = await this.store.capabilities.require(ProjectTasksRuntimeCapability).readAcceptance(c, taskId)
    if (!isDeepStrictEqual(fresh, accepted)) throw conflict('VIDEO_ACCEPTANCE_CHANGED')
    const changed = await this.store.works.update({ ...scopeWhere(c), id: row.id, evidence: IsNull() }, { evidence })
    if (changed.affected !== 1) {
      const replay = await this.store.operation(c, row.id)
      if (!replay.evidence || canonical(replay.evidence) !== canonical(evidence))
        throw conflict('VIDEO_EVIDENCE_ALREADY_SEALED')
    }
    return {
      submitted: true,
      evidence: evidenceRef(evidence),
      verdict: manifest.stage === 'review' ? manifest.payload.verdict : undefined
    }
  }
}
