#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
async function files(directory) {
  const result = []
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    const relative = `${directory}/${entry.name}`
    if (entry.isDirectory()) result.push(...(await files(relative)))
    else if (entry.isFile()) result.push(relative)
    else throw new Error(`Unsupported packaged file: ${relative}`)
  }
  return result.sort()
}
async function hashes(paths) {
  return Object.fromEntries(
    await Promise.all(paths.map(async (relative) => [relative, digest(await readFile(path.join(root, relative)))]))
  )
}
const source = await hashes([
  ...(await files('src')).filter((file) => file.endsWith('.ts')),
  'tsconfig.lib.json',
  'tsconfig.json'
])
const outputs = (await files('dist')).filter((file) => /\.(js|d\.ts)$/.test(file))
for (const input of Object.keys(source).filter((file) => file.startsWith('src/') && !file.endsWith('.spec.ts'))) {
  const output = input.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js')
  if (!outputs.includes(output)) throw new Error(`Missing compiled output: ${output}`)
}
for (const file of [
  'dist/index.js',
  'dist/index.d.ts',
  'skills/release-video/SKILL.md',
  'skills/release-video/references/requirements-intake.md',
  'skills/release-video/assets/requirements-template.md',
  'skills/release-video/scripts/inspect-video.mjs',
  'skills/release-video/scripts/prepare-motion-skills.mjs',
  'skills/release-video/motion-skills.lock.json',
  'skills/release-video/references/motion-design.md',
  'skills/release-video/references/shotcraft/LICENSE',
  'skills/release-video/references/shotcraft/UPSTREAM.json',
  'docs/PLAN.zh-CN.md',
  'docs/example-brief.json',
  'profiles/release-video.json',
  'README.md'
]) {
  if (!(await stat(path.join(root, file))).size) throw new Error(`Empty packaged file: ${file}`)
}
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const profile = JSON.parse(await readFile(path.join(root, 'profiles/release-video.json'), 'utf8'))
if (manifest.name !== profile.plugin.name || (profile.plugin.version && manifest.version !== profile.plugin.version))
  throw new Error('Package/profile identity mismatch')
const bundle = JSON.parse(await readFile(path.join(root, '.xpertai-plugin/plugin.json'), 'utf8'))
if (
  bundle.name !== manifest.name ||
  bundle.version !== manifest.version ||
  bundle.artifactNamespace !== manifest.xpert.plugin.artifactNamespace ||
  !bundle.skills.includes('./skills/release-video')
)
  throw new Error('Package/resource manifest mismatch')
for (const directory of ['dist', 'skills', 'scripts', 'docs', 'profiles', '.xpertai-plugin']) {
  if (!manifest.files.includes(directory)) throw new Error(`Package omits ${directory}`)
}
const receipt = { schemaVersion: 1, source, outputs: await hashes(outputs), skills: await hashes(await files('skills')) }
const receiptPath = path.join(root, 'dist/.build-inputs.json')
if (process.argv.slice(2).length === 1 && process.argv[2] === '--record') {
  await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`Recorded ${outputs.length} compiled files`)
} else {
  if (process.argv.length !== 2) throw new Error('Usage: node scripts/verify-dist.mjs [--record]')
  const prior = JSON.parse(await readFile(receiptPath, 'utf8'))
  if (JSON.stringify(prior) !== JSON.stringify(receipt))
    throw new Error('Compiled outputs are stale or modified; rebuild before packaging')
  console.log(`Verified ${outputs.length} compiled files and packaged resources`)
}
