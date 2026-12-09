export const MAX_FILE_BYTES = 25 * 1024 * 1024

export function fileSizeError(size: number) {
  if (size === 0) return 'spaces.file_empty'
  if (size > MAX_FILE_BYTES) return 'spaces.file_too_large'
  return null
}
