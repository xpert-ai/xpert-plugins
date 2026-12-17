import { BadRequestException } from '@nestjs/common'
import { PNG } from 'pngjs'

export function flattenPng(bytes: Buffer) {
  if (bytes.length < 33 || bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      bytes.toString('ascii', 12, 16) !== 'IHDR' || bytes.readUInt32BE(8) !== 13 ||
      bytes[24] !== 8 || bytes[28] !== 0) throw new BadRequestException('canvas.invalid_png')
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20)
  if (!w || !h || w > 4096 || h > 4096 || w * h > 8_000_000) throw new BadRequestException('canvas.invalid_png')
  try {
    const decoded = PNG.sync.read(bytes, { checkCRC: true })
    if (decoded.width !== w || decoded.height !== h) throw new Error('canvas.invalid_png')
    // Only pixels cross the public boundary. Strip all embedded metadata and trailing bytes.
    return PNG.sync.write(decoded, { deflateLevel: 3 })
  } catch { throw new BadRequestException('canvas.invalid_png') }
}
