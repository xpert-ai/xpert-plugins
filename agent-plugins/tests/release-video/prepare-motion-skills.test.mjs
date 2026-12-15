import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { installSnapshot, prepareMotionSkills, snapshot } from '../../release-video/skills/release-video/scripts/prepare-motion-skills.mjs'

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'motion-skill-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = path.join(root, 'source')
  await mkdir(path.join(source, 'references'), { recursive: true })
  await writeFile(path.join(source, 'SKILL.md'), 'A pinned skill\n')
  await writeFile(path.join(source, 'references/motion.md'), 'Frame-driven motion\n')
  return { root, source, target: path.join(root, 'installed'), expected: (await snapshot(source)).contentSha256 }
}

test('installs the complete snapshot and reuses identical files', async (t) => {
  const { source, target, expected } = await fixture(t)
  assert.equal(await installSnapshot(source, target, expected), 'installed')
  assert.deepEqual(await snapshot(target), { contentSha256: expected, fileCount: 2 })
  assert.equal(await installSnapshot(source, target, expected), 'reused')
})

test('rejects altered upstream content before creating a target', async (t) => {
  const { source, target, expected } = await fixture(t)
  await writeFile(path.join(source, 'SKILL.md'), 'Unexpected replacement')
  await assert.rejects(installSnapshot(source, target, expected), /digest mismatch/)
  await assert.rejects(readFile(path.join(target, 'SKILL.md')), { code: 'ENOENT' })
})

test('preserves locally modified installed skills', async (t) => {
  const { source, target, expected } = await fixture(t)
  await installSnapshot(source, target, expected)
  await writeFile(path.join(target, 'SKILL.md'), 'User changes')
  await assert.rejects(installSnapshot(source, target, expected), /Existing skill differs/)
  assert.equal(await readFile(path.join(target, 'SKILL.md'), 'utf8'), 'User changes')
})

test('does not read linked upstream files or write through linked skill roots', async (t) => {
  const { root, source, target, expected } = await fixture(t)
  await symlink(source, target)
  await assert.rejects(installSnapshot(source, target, expected), /real directory/)
  await symlink(path.join(root, 'installed/SKILL.md'), path.join(source, 'link'))
  await assert.rejects(snapshot(source), /link or special file/)
  const project = path.join(root, 'project')
  await mkdir(project)
  await symlink(source, path.join(project, '.agents'))
  await assert.rejects(prepareMotionSkills(project), /Refusing linked directory/)
})

test('packaged shot references match their upstream attribution inventory', async () => {
  const root = new URL('../../release-video/skills/release-video/references/shotcraft/', import.meta.url)
  const origin = JSON.parse(await readFile(new URL('UPSTREAM.json', root), 'utf8'))
  assert.equal(origin.license, 'Apache-2.0')
  for (const [relative, expected] of Object.entries(origin.files)) {
    assert.equal(createHash('sha256').update(await readFile(new URL(relative, root))).digest('hex'), expected, relative)
  }
  const gallery = JSON.parse(await readFile(new URL('gallery-selection.json', root), 'utf8'))
  assert.deepEqual(gallery.cards.map((card) => card.name).sort(), ['card-stack', 'collab-cursor-moves', 'timeline-travel'])
  for (const card of gallery.cards) assert.ok(origin.files[card.source], card.source)
})

test('selected demo local imports are included in the distributed skill', async () => {
  const root = new URL('../../release-video/skills/release-video/references/shotcraft/', import.meta.url)
  const origin = JSON.parse(await readFile(new URL('UPSTREAM.json', root), 'utf8'))
  for (const relative of Object.keys(origin.files).filter((file) => file.endsWith('.tsx'))) {
    const text = await readFile(new URL(relative, root), 'utf8')
    for (const match of text.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(relative), match[1])) + '.tsx'
      assert.ok(origin.files[dependency], `${relative} needs ${dependency}`)
    }
  }
})
