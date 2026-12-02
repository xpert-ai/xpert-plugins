import { readFile, readdir } from 'node:fs/promises'
import { zodToJsonSchema } from 'zod-to-json-schema'
import {
  ProjectFilesRuntimeCapability,
  type ProjectFilesApi,
  type ProjectPipelineContext,
  type ProjectPipelineAssistantContext
} from '@xpert-ai/plugin-sdk'
import { VideoEvidence } from './evidence.js'
import { bytesDigest, canonical, digest, stageRoot, stages } from './constants.js'
import { stageResultSchema, type Stage } from './schemas.js'
import { conflict } from './store.js'
export async function pinnedWrite(files: ProjectFilesApi, c: ProjectPipelineContext, path: string, buffer: Buffer) {
  const sha256 = bytesDigest(buffer)
  await files.mkdir({ ...c, path: path.split('/').slice(0, -1).join('/') })
  try {
    await files.write({ ...c, path, buffer, expectedHash: null })
  } catch (error) {
    if (
      typeof error !== 'object' ||
      error === null ||
      !('getStatus' in error) ||
      typeof error.getStatus !== 'function' ||
      error.getStatus() !== 409
    )
      throw error
    const existing = await files.read({ ...c, path })
    if (existing.sha256 !== sha256) throw conflict(`VIDEO_PINNED_FILE_CHANGED:${path}`)
  }
  return { path, sha256 }
}
export async function prepareFiles(evidence: VideoEvidence, c: ProjectPipelineAssistantContext, stage: Stage) {
  const brief = await evidence.store.current(c, c.subjects[0])
  const previous = stage === 'research' ? undefined : await evidence.input(c)
  const ancestors = stage === 'research' ? [] : await evidence.lineage(c)
  if (ancestors.map((item) => item.stage).join(',') !== stages.slice(0, stages.indexOf(stage)).join(','))
    throw conflict('VIDEO_UPSTREAM_CHAIN_INVALID')
  const files = evidence.store.capabilities.require(ProjectFilesRuntimeCapability)
  const root = stageRoot(c.work.operationId)
  const upstream = []
  for (const ancestor of ancestors) {
    const materials = []
    for (const artifact of ancestor.artifacts) {
      const material = await evidence.load(c, artifact)
      if (material.reference.sha256 !== artifact.sha256) throw conflict('VIDEO_ARTIFACT_CHANGED')
      materials.push({
        ...(await pinnedWrite(files, c, `${root}/inputs/${ancestor.stage}/${artifact.fileName}`, material.buffer)),
        originalPath: artifact.path
      })
    }
    upstream.push({ stage: ancestor.stage, evidence: ancestor, digest: digest(ancestor), files: materials })
  }
  const context = {
    schemaVersion: 1,
    stage,
    work: c.work,
    brief: brief.brief,
    previous: previous ?? null,
    previousDigest: previous ? digest(previous) : null,
    upstream,
    outputDirectory: `${root}/output`
  }
  await pinnedWrite(files, c, `${root}/context.json`, Buffer.from(canonical(context) + '\n'))
  const schema = stageResultSchema(stage, context.previousDigest)
  await pinnedWrite(
    files,
    c,
    `${root}/stage-result.schema.json`,
    Buffer.from(JSON.stringify(zodToJsonSchema(schema)) + '\n')
  )
  const skillSource = new URL('../../skills/release-video/', import.meta.url)
  async function copySkill(relative = '') {
    for (const entry of await readdir(new URL(relative, skillSource), { withFileTypes: true })) {
      const child = relative + entry.name
      if (entry.isDirectory()) await copySkill(child + '/')
      else if (entry.isFile())
        await pinnedWrite(files, c, `${root}/skill/${child}`, await readFile(new URL(child, skillSource)))
    }
  }
  await copySkill()
  return {
    ...context,
    contextPath: `${root}/context.json`,
    schemaPath: `${root}/stage-result.schema.json`,
    skillPath: `${root}/skill/SKILL.md`
  }
}
