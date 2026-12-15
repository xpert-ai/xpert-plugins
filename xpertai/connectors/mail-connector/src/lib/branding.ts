import type { IconDefinition } from '@xpert-ai/contracts'

const MAIL_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect width="64" height="64" rx="14" fill="#2563EB"/><rect x="12" y="18" width="40" height="28" rx="4" stroke="#FFFFFF" stroke-width="3.5"/><path d="M14 21L32 35L50 21" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`

export const MAIL_CONNECTOR_ICON: IconDefinition = {
  type: 'image',
  value: `data:image/svg+xml;base64,${Buffer.from(MAIL_ICON_SVG, 'utf8').toString('base64')}`,
  size: 32,
  alt: 'Mail'
}
