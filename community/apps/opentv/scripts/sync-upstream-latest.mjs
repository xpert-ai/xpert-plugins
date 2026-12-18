import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifestPath = join(root, 'vendor/opentv-upstream.json')
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
const update = process.argv.includes('--update')
const upstreamRef = update ? (manifest.defaultBranch || 'main') : manifest.ref
const baseUrl = `https://raw.githubusercontent.com/${manifest.repository}/${upstreamRef}/`

async function fetchText(path) {
  const response = await fetch(baseUrl + path, { headers: { 'User-Agent': 'xpert-opentv-plugin-sync' } })
  if (!response.ok) throw new Error(`OpenTV upstream path failed (${response.status}): ${path}`)
  return response.text()
}

for (const path of manifest.trackedPaths) {
  const text = await fetchText(path)
  if (!text.trim()) throw new Error(`OpenTV upstream path is empty: ${path}`)
}

const commitResponse = await fetch(`https://api.github.com/repos/${manifest.repository}/commits/${upstreamRef}`, {
  headers: { 'User-Agent': 'xpert-opentv-plugin-sync', Accept: 'application/vnd.github+json' }
})
if (!commitResponse.ok) throw new Error(`Unable to resolve OpenTV ref ${upstreamRef}`)
const commit = await commitResponse.json()

if (update) {
  const next = { ...manifest, ref: commit.sha, checkedAt: new Date().toISOString() }
  await writeFile(manifestPath, JSON.stringify(next, null, 2) + '\n')
  console.log(`Pinned OpenTV ${manifest.repository} at ${commit.sha}`)
} else {
  console.log(`OpenTV upstream ${manifest.repository}@${commit.sha} is reachable`)
}
