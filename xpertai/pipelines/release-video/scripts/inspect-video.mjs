#!/usr/bin/env node
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { cliOptions, inspectVideo } from '../skills/release-video/scripts/inspect-video.mjs'
export * from '../skills/release-video/scripts/inspect-video.mjs'

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.stdout.write(`${JSON.stringify(await inspectVideo(cliOptions(process.argv.slice(2))), null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'VIDEO_INSPECTION_FAILED'}\n`)
    process.exitCode = 1
  }
}
