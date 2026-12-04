import { readFile, readdir } from 'node:fs/promises'
import { zodToJsonSchema } from 'zod-to-json-schema'
import {
  ProjectFilesRuntimeCapability,
  type ProjectPipelineAssistantContext
} from '@xpert-ai/plugin-sdk'
import { VideoEvidence } from './evidence.js'
import { bytesDigest, canonical, digest, stageRoot, stages } from './constants.js'
import { stageResultSchema, type Stage } from './schemas.js'
import { conflict } from './store.js'
import { pinnedWrite } from './pinned-files.js'
export { pinnedWrite } from './pinned-files.js'
export async function prepareFiles(evidence: VideoEvidence, c: ProjectPipelineAssistantContext, stage: Stage) {
  const brief = await evidence.store.current(c, c.subjects[0])
  const previous = stage === 'research' ? undefined : await evidence.input(c)
  const ancestors = stage === 'research' ? [] : await evidence.lineage(c)
  if (ancestors.map((item) => item.stage).join(',') !== stages.slice(0, stages.indexOf(stage)).join(','))
    throw conflict('VIDEO_UPSTREAM_CHAIN_INVALID')
  const files = evidence.store.capabilities.require(ProjectFilesRuntimeCapability)
  const root = stageRoot(c.work.operationId)
  let requirements
  if (brief.brief.requirements) {
    const fixed = brief.brief.requirements
    const document = await files.read({ ...c, path: fixed.path })
    if (bytesDigest(document.buffer) !== fixed.sha256) throw conflict('VIDEO_REQUIREMENTS_SNAPSHOT_CHANGED')
    const materials = []
    for (const [index, material] of fixed.materials.entries()) {
      const content = await files.read({ ...c, path: material.path })
      if (bytesDigest(content.buffer) !== material.sha256 || content.buffer.length !== material.size)
        throw conflict('VIDEO_REQUIREMENTS_MATERIAL_CHANGED')
      materials.push({ ...material, ...(await pinnedWrite(files, c, `${root}/inputs/materials/${index}/${material.path.split('/').at(-1)}`, content.buffer)) })
    }
    requirements = { ...fixed, ...(await pinnedWrite(files, c, `${root}/inputs/requirements.md`, document.buffer)), materials }
  }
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
    ...(requirements ? { requirements } : {}),
    previous: previous ?? null,
    previousDigest: previous ? digest(previous) : null,
    upstream,
    outputDirectory: `${root}/output`
  }
  await pinnedWrite(files, c, `${root}/context.json`, Buffer.from(canonical(context) + '\n'))
  const schema = stageResultSchema(stage, context.previousDigest, !!requirements, c.work.operationId)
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
