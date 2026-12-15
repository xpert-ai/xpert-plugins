import { BadRequestException, PayloadTooLargeException } from '@nestjs/common'
import { fileSizeError } from './file-size.js'

export function assertFileSize(size: number, { allowEmpty = false }: { allowEmpty?: boolean } = {}) {
  const error = fileSizeError(size)
  if (error === 'spaces.file_empty' && !allowEmpty) throw new BadRequestException(error)
  if (error === 'spaces.file_too_large') throw new PayloadTooLargeException(error)
}
