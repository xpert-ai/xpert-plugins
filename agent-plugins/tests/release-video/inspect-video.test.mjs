import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  cliOptions,
  containedFile,
  frameRate,
  inspectVideo,
  parseProbe,
  relativeFile,
  runProcess
} from '../../release-video/skills/release-video/scripts/inspect-video.mjs'

const expectations = { width: 1920, height: 1080, fps: 30, durationSeconds: 6 }
const probe = () => ({
  format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '6.0' },
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30/1', duration: '6.0' }
  ]
})

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'release-video-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(path.join(root, 'out'))
  await writeFile(path.join(root, 'out/final.mp4'), 'test candidate bytes')
  return root
}

test('paths must be normalized relative files, never path traversal or Windows paths', () => {
  for (const value of ['../a.mp4', '/a.mp4', 'C:/a.mp4', 'a\\b.mp4', 'a/./b', 'a//b', 'a/../b', 'a\n.mp4', '']) {
    assert.throws(() => relativeFile(value), /VIDEO_PATH_INVALID/)
  }
  assert.equal(relativeFile('round-1/out/final.mp4'), 'round-1/out/final.mp4')
})

test('directory and file symlinks cannot escape or alias candidate paths', async (t) => {
  const root = await fixture(t)
  const outside = await fixture(t)
  await symlink(outside, path.join(root, 'external'))
  await symlink(path.join(root, 'out/final.mp4'), path.join(root, 'alias.mp4'))
  await assert.rejects(containedFile(root, 'external/out/final.mp4'), /VIDEO_SYMLINK_FORBIDDEN/)
  await assert.rejects(containedFile(root, 'alias.mp4'), /VIDEO_SYMLINK_FORBIDDEN/)
})

test('reject empty files and directories before invoking media tools', async (t) => {
  const root = await fixture(t)
  await writeFile(path.join(root, 'out/empty.mp4'), '')
  await assert.rejects(containedFile(root, 'out/empty.mp4'), /VIDEO_FILE_EMPTY/)
  await assert.rejects(containedFile(root, 'out'), /VIDEO_FILE_EMPTY/)
})

test('rational FPS is preserved and invalid rates are rejected', () => {
  assert.equal(frameRate('30000/1001'), 30000 / 1001)
  for (const value of ['0/0', '30/0', '-30/1', 'foo', '241/1', 30])
    assert.throws(() => frameRate(value), /VIDEO_FPS_INVALID/)
})

test('metadata mismatches, fake containers and absent requested audio cannot pass', () => {
  assert.throws(
    () => parseProbe({ ...probe(), format: { format_name: 'matroska' } }, expectations),
    /CONTAINER_INVALID/
  )
  assert.throws(() => parseProbe(probe(), { ...expectations, width: 1280 }), /DIMENSIONS_MISMATCH/)
  assert.throws(() => parseProbe(probe(), { ...expectations, fps: 25 }), /FPS_MISMATCH/)
  assert.throws(() => parseProbe(probe(), { ...expectations, durationSeconds: 7 }), /DURATION_MISMATCH/)
  assert.throws(() => parseProbe(probe(), { ...expectations, requireAudio: true }), /AUDIO_MISSING/)
  assert.throws(() => parseProbe(probe(), { ...expectations, durationSeconds: NaN }), /EXPECTATION_INVALID/)
  const attachedPicture = probe()
  attachedPicture.streams.push({ ...attachedPicture.streams[0] })
  assert.throws(() => parseProbe(attachedPicture, expectations), /STREAM_COUNT_INVALID/)
})

test('successful receipt hashes the real candidate and requires full decode progress', async (t) => {
  const root = await fixture(t)
  const commands = []
  const result = await inspectVideo({ root, file: 'out/final.mp4', ...expectations }, async (exe, args) => {
    commands.push({ exe, args })
    return exe === 'ffprobe' ? JSON.stringify(probe()) : 'frame=90\nprogress=continue\nframe=180\nprogress=end\n'
  })
  assert.match(result.file.sha256, /^[a-f0-9]{64}$/)
  assert.equal(result.video.frames, 180)
  assert.deepEqual(result.checks, { probe: true, decode: true, expectations: true })
  assert.equal(result.audio.present, false)
  assert.ok(commands[1].args.includes('-xerror'))
  assert.ok(commands[1].args.includes('0:a?'))
  assert.equal(commands[1].args.at(-1), '-')
})

test('a valid header does not hide decode failure or incomplete output', async (t) => {
  const root = await fixture(t)
  const opts = { root, file: 'out/final.mp4', ...expectations }
  await assert.rejects(
    inspectVideo(opts, async (exe) => {
      if (exe === 'ffprobe') return JSON.stringify(probe())
      throw new Error('decoder rejected corrupt frame')
    }),
    /corrupt frame/
  )
  await assert.rejects(
    inspectVideo(opts, async (exe) => (exe === 'ffprobe' ? JSON.stringify(probe()) : 'frame=180\nprogress=continue\n')),
    /DECODE_INCOMPLETE/
  )
  await assert.rejects(
    inspectVideo(opts, async (exe) => (exe === 'ffprobe' ? JSON.stringify(probe()) : 'frame=1\nprogress=end\n')),
    /FRAME_COUNT_MISMATCH/
  )
})

test('changing a candidate while inspection runs invalidates the result', async (t) => {
  const root = await fixture(t)
  await assert.rejects(
    inspectVideo({ root, file: 'out/final.mp4', ...expectations }, async (exe) => {
      if (exe === 'ffprobe') return JSON.stringify(probe())
      await writeFile(path.join(root, 'out/final.mp4'), 'different candidate')
      return 'frame=180\nprogress=end\n'
    }),
    /VIDEO_CHANGED_DURING_INSPECTION/
  )
})

test('process runner rejects nonzero exits, missing executables and hung tools', async () => {
  assert.equal(await runProcess(process.execPath, ['-e', 'process.stdout.write("ok")'], 3000), 'ok')
  await assert.rejects(runProcess(process.execPath, ['-e', 'process.exit(2)'], 3000), /VIDEO_TOOL_FAILED/)
  await assert.rejects(runProcess('/does-not-exist/ffprobe', [], 3000), /VIDEO_TOOL_UNAVAILABLE/)
  await assert.rejects(
    runProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], 50),
    /VIDEO_INSPECTION_TIMEOUT/
  )
})

test('CLI rejects missing, duplicate and unrecognized options', () => {
  const args = [
    '--root',
    '.',
    '--file',
    'out/final.mp4',
    '--width',
    '1920',
    '--height',
    '1080',
    '--fps',
    '30',
    '--duration',
    '6'
  ]
  assert.equal(cliOptions(args).durationSeconds, 6)
  assert.throws(() => cliOptions(args.concat('--fps', '30')), /VIDEO_ARGUMENT_INVALID/)
  assert.throws(() => cliOptions(args.concat('--no-decode', 'true')), /VIDEO_ARGUMENT_INVALID/)
  assert.throws(() => cliOptions(args.concat('--require-audio', 'yes')), /VIDEO_AUDIO_EXPECTATION_INVALID/)
  assert.throws(() => cliOptions([]), /VIDEO_ARGUMENT_REQUIRED/)
})
