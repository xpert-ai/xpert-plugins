#!/usr/bin/env node
// Inspect the delivered file, then decode it completely. Metadata alone is not a render receipt.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, realpath, stat } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function relativeFile(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 1000 ||
    value.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(value) ||
    path.posix.isAbsolute(value) ||
    /^[a-z]:/i.test(value) ||
    value.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw new Error('VIDEO_PATH_INVALID: supply a normalized Project-relative file path')
  }
  return value
}

export async function containedFile(root, relative) {
  relativeFile(relative)
  const directory = await realpath(root)
  let current = directory
  // Reject even in-root symlinks: a candidate must refer to its own stable file.
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if ((await lstat(current)).isSymbolicLink()) throw new Error('VIDEO_SYMLINK_FORBIDDEN')
  }
  const resolved = await realpath(current)
  const fromRoot = path.relative(directory, resolved)
  if (fromRoot.startsWith(`..${path.sep}`) || fromRoot === '..' || path.isAbsolute(fromRoot)) {
    throw new Error('VIDEO_PATH_OUTSIDE_PROJECT')
  }
  const info = await stat(resolved)
  if (!info.isFile() || info.size === 0) throw new Error('VIDEO_FILE_EMPTY_OR_NOT_REGULAR')
  return { absolute: resolved, info }
}

async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export function frameRate(value) {
  if (typeof value !== 'string' || !/^\d+(?:\/\d+)?$/.test(value)) throw new Error('VIDEO_FPS_INVALID')
  const [numerator, denominator = '1'] = value.split('/').map(Number)
  const fps = numerator / denominator
  if (!Number.isFinite(fps) || fps <= 0 || fps > 240) throw new Error('VIDEO_FPS_INVALID')
  return fps
}

function positive(value, field, maximum) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > maximum) {
    throw new Error(`VIDEO_EXPECTATION_INVALID: ${field}`)
  }
  return value
}

function validateExpectations(options) {
  positive(options.width, 'width', 7680)
  positive(options.height, 'height', 7680)
  positive(options.fps, 'fps', 240)
  positive(options.durationSeconds, 'durationSeconds', 600)
  if (!Number.isInteger(options.width) || !Number.isInteger(options.height)) throw new Error('VIDEO_DIMENSIONS_INVALID')
  if (options.requireAudio !== undefined && typeof options.requireAudio !== 'boolean')
    throw new Error('VIDEO_AUDIO_EXPECTATION_INVALID')
  positive(options.timeoutMs ?? 120000, 'timeoutMs', 600000)
}

export function parseProbe(value, options) {
  validateExpectations(options)
  if (
    !value ||
    typeof value !== 'object' ||
    !Array.isArray(value.streams) ||
    typeof value.format?.format_name !== 'string' ||
    !value.format.format_name.split(',').includes('mp4')
  ) {
    throw new Error('VIDEO_CONTAINER_INVALID')
  }
  const videos = value.streams.filter((stream) => stream && stream.codec_type === 'video')
  if (videos.length !== 1) throw new Error('VIDEO_STREAM_COUNT_INVALID')
  const video = videos[0]
  if (video.codec_name !== 'h264') throw new Error('VIDEO_CODEC_INVALID: delivery requires H.264')
  const fps = frameRate(video.avg_frame_rate)
  const durationSeconds = Number(video.duration ?? value.format.duration)
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error('VIDEO_DURATION_INVALID')
  if (video.width !== options.width || video.height !== options.height) throw new Error('VIDEO_DIMENSIONS_MISMATCH')
  if (Math.abs(fps - options.fps) > 0.01) throw new Error('VIDEO_FPS_MISMATCH')
  if (Math.abs(durationSeconds - options.durationSeconds) > Math.max(0.1, 2 / options.fps))
    throw new Error('VIDEO_DURATION_MISMATCH')
  const audio = value.streams.filter((stream) => stream && stream.codec_type === 'audio')
  if (options.requireAudio === true && audio.length === 0) throw new Error('VIDEO_AUDIO_MISSING')
  return {
    video: { codec: video.codec_name, width: video.width, height: video.height, fps, durationSeconds },
    audio: { present: audio.length > 0, streams: audio.length }
  }
}

export function runProcess(executable, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false })
    let stdout = '',
      stderr = '',
      bytes = 0,
      failure
    const fail = (message) => {
      failure ??= new Error(message)
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => fail('VIDEO_INSPECTION_TIMEOUT'), timeoutMs)
    timer.unref()
    child.stdout.on('data', (data) => {
      bytes += data.length
      if (bytes > 4 * 1024 * 1024) fail('VIDEO_INSPECTION_OUTPUT_LIMIT')
      else stdout += data.toString()
    })
    child.stderr.on('data', (data) => {
      stderr = (stderr + data.toString()).slice(-4096)
    })
    child.on('error', (error) => {
      failure ??= new Error(`VIDEO_TOOL_UNAVAILABLE: ${error.code ?? 'spawn'}`)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (failure) reject(failure)
      else if (code !== 0) reject(new Error(`VIDEO_TOOL_FAILED: exit ${code}; ${stderr.slice(-1000)}`))
      else resolve(stdout)
    })
  })
}

export async function inspectVideo(options, run = runProcess) {
  validateExpectations(options)
  relativeFile(options.file)
  if (!options.file.toLowerCase().endsWith('.mp4')) throw new Error('VIDEO_EXTENSION_INVALID')
  const before = await containedFile(options.root, options.file)
  const initialHash = await sha256(before.absolute)
  const timeout = options.timeoutMs ?? 120000
  const probeText = await run(
    options.ffprobe ?? 'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', before.absolute],
    timeout
  )
  let probe
  try {
    probe = JSON.parse(probeText)
  } catch {
    throw new Error('VIDEO_PROBE_JSON_INVALID')
  }
  const media = parseProbe(probe, options)
  const decoded = await run(
    options.ffmpeg ?? 'ffmpeg',
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-i',
      before.absolute,
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-progress',
      'pipe:1',
      '-nostats',
      '-f',
      'null',
      '-'
    ],
    timeout
  )
  const frames = [...decoded.matchAll(/^frame=(\d+)\s*$/gm)].at(-1)?.[1]
  if (!/^progress=end\s*$/m.test(decoded) || !frames || Number(frames) <= 0) throw new Error('VIDEO_DECODE_INCOMPLETE')
  if (Math.abs(Number(frames) - options.durationSeconds * options.fps) > 2)
    throw new Error('VIDEO_FRAME_COUNT_MISMATCH')
  const after = await containedFile(options.root, options.file)
  const finalHash = await sha256(after.absolute)
  if (
    initialHash !== finalHash ||
    before.info.ino !== after.info.ino ||
    before.info.dev !== after.info.dev ||
    before.info.size !== after.info.size ||
    before.info.mtimeMs !== after.info.mtimeMs
  )
    throw new Error('VIDEO_CHANGED_DURING_INSPECTION')
  return {
    schemaVersion: 1,
    file: { path: options.file, size: after.info.size, sha256: finalHash },
    video: { ...media.video, frames: Number(frames) },
    audio: media.audio,
    checks: { probe: true, decode: true, expectations: true }
  }
}

export function cliOptions(argv) {
  const values = new Map()
  const accepted = new Set([
    'root',
    'file',
    'width',
    'height',
    'fps',
    'duration',
    'timeout-ms',
    'ffprobe',
    'ffmpeg',
    'require-audio'
  ])
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]
    const key = flag.startsWith('--') ? flag.slice(2) : ''
    const value = argv[i + 1]
    if (!accepted.has(key) || values.has(key) || value === undefined || value.startsWith('--'))
      throw new Error('VIDEO_ARGUMENT_INVALID')
    values.set(key, value)
  }
  for (const key of ['root', 'file', 'width', 'height', 'fps', 'duration'])
    if (!values.has(key)) throw new Error(`VIDEO_ARGUMENT_REQUIRED: --${key}`)
  if (values.has('require-audio') && !['true', 'false'].includes(values.get('require-audio')))
    throw new Error('VIDEO_AUDIO_EXPECTATION_INVALID')
  return {
    root: values.get('root'),
    file: values.get('file'),
    width: Number(values.get('width')),
    height: Number(values.get('height')),
    fps: Number(values.get('fps')),
    durationSeconds: Number(values.get('duration')),
    ...(values.has('timeout-ms') ? { timeoutMs: Number(values.get('timeout-ms')) } : {}),
    ...(values.has('require-audio') ? { requireAudio: values.get('require-audio') === 'true' } : {}),
    ...(values.has('ffprobe') ? { ffprobe: values.get('ffprobe') } : {}),
    ...(values.has('ffmpeg') ? { ffmpeg: values.get('ffmpeg') } : {})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const result = await inspectVideo(cliOptions(process.argv.slice(2)))
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'VIDEO_INSPECTION_FAILED'}\n`)
    process.exitCode = 1
  }
}
