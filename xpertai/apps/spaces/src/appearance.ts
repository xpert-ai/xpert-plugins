import { z } from 'zod/v3'

// Persist only named visual choices. Both readers and the editor use this finite palette.
export const spaceIcons = [
  'layers', 'folder', 'files', 'bookmark', 'pencil', 'palette', 'code', 'bot',
  'music', 'film', 'image', 'shapes', 'coffee', 'sun', 'star', 'sparkles',
  'building', 'chart', 'finance', 'calendar', 'tasks', 'target', 'globe', 'rocket',
  'tools', 'database', 'network', 'workflow', 'team', 'messages', 'pin', 'shield'
] as const
export const spaceColors = ['neutral', 'red', 'orange', 'amber', 'green', 'blue', 'violet', 'pink'] as const
export const spaceAppearance = z.object({ icon: z.enum(spaceIcons), color: z.enum(spaceColors) }).strict()
export type SpaceAppearance = z.infer<typeof spaceAppearance>
