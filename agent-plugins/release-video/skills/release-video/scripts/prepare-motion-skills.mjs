#!/usr/bin/env node
// Install data-only skill files at a reviewed revision; never execute upstream installers.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const lockUrl = new URL('../motion-skills.lock.json', import.meta.url)

export async function snapshot(directory) {
  const records = []
  async function walk(relative = '') {
    for (const entry of await readdir(path.join(directory, relative), { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(name)
      else if (entry.isFile()) records.push([name, hash(await readFile(path.join(directory, name)))])
      else throw new Error(`Skill snapshot contains a link or special file: ${name}`)
    }
  }
  if (!(await lstat(directory)).isDirectory()) throw new Error('Skill root must be a real directory')
  await walk()
  records.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return { contentSha256: hash(JSON.stringify(records)), fileCount: records.length }
}

async function exists(file) {
  try {
    await lstat(file)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function safeDirectory(parent, name) {
  const directory = path.join(parent, name)
  if (!(await exists(directory))) await mkdir(directory)
  if (!(await lstat(directory)).isDirectory()) throw new Error(`Refusing linked directory: ${directory}`)
  return directory
}

export async function installSnapshot(source, target, expected) {
  if ((await snapshot(source)).contentSha256 !== expected) throw new Error('Upstream skill digest mismatch')
  if (await exists(target)) {
    if ((await snapshot(target)).contentSha256 !== expected)
      throw new Error(`Existing skill differs from the pinned version; preserve it and use a new video directory: ${target}`)
    return 'reused'
  }
  const temporary = await mkdtemp(path.join(path.dirname(target), '.motion-skill-'))
  try {
    const staged = path.join(temporary, 'skill')
    await cp(source, staged, { recursive: true, errorOnExist: true, force: false })
    if ((await snapshot(staged)).contentSha256 !== expected) throw new Error('Copied skill digest mismatch')
    await rename(staged, target)
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
  return 'installed'
}

export async function prepareMotionSkills(projectDirectory, sourceCheckout) {
  const lock = JSON.parse(await readFile(lockUrl, 'utf8'))
  if (
    lock.schemaVersion !== 1 || lock.name !== 'remotion-best-practices' ||
    lock.repository !== 'https://github.com/remotion-dev/skills.git' ||
    lock.directory !== 'skills/remotion-best-practices' ||
    !/^[a-f0-9]{40}$/.test(lock.revision) || !/^[a-f0-9]{64}$/.test(lock.contentSha256)
  ) throw new Error('Invalid packaged motion skills lock')
  const root = await realpath(projectDirectory)
  const agents = await safeDirectory(root, '.agents')
  const skills = await safeDirectory(agents, 'skills')
  const target = path.join(skills, lock.name)
  let status = 'reused'
  let temporary
  try {
    if (await exists(target)) {
      if ((await snapshot(target)).contentSha256 !== lock.contentSha256)
        throw new Error('Existing Remotion skill has local changes or another version; use a new video directory')
    } else {
      let checkout = sourceCheckout && await realpath(sourceCheckout)
      if (!checkout) {
        const cache = await safeDirectory(root, '.release-video-cache')
        temporary = await mkdtemp(path.join(cache, 'remotion-'))
        checkout = temporary
        const git = (args) => exec('git', ['-C', checkout, ...args], { timeout: 120_000, maxBuffer: 1024 * 1024 })
        await git(['init', '--quiet'])
        await git(['fetch', '--quiet', '--depth=1', lock.repository, lock.revision])
        await git(['checkout', '--quiet', '--detach', 'FETCH_HEAD'])
      }
      const { stdout } = await exec('git', ['-C', checkout, 'rev-parse', 'HEAD'], { timeout: 10_000 })
      if (stdout.trim() !== lock.revision) throw new Error('Upstream checkout revision mismatch')
      status = await installSnapshot(path.join(checkout, lock.directory), target, lock.contentSha256)
    }
    const inspected = await snapshot(target)
    if (inspected.fileCount !== lock.fileCount) throw new Error('Installed skill inventory differs from lock')
    const receipt = {
      schemaVersion: 1, status, name: lock.name, repository: lock.repository, revision: lock.revision,
      ...inspected, skillPath: '.agents/skills/remotion-best-practices/SKILL.md'
    }
    await writeFile(path.join(root, 'motion-skills-receipt.json'), JSON.stringify(receipt, null, 2) + '\n')
    return receipt
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    if (![2, 4].includes(args.length) || args[0] !== '--project' || (args.length === 4 && args[2] !== '--checkout'))
      throw new Error('Usage: node prepare-motion-skills.mjs --project <existing-video-directory> [--checkout <pinned-upstream-checkout>]')
    console.log(JSON.stringify(await prepareMotionSkills(args[1], args[3]), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
