import { UPSTREAM_REF } from './constants.js'
import type { OpenTvGraph } from './opentv.types.js'

export const OPENTV_UPSTREAM = {
  repository: 'nexu-io/opentv',
  ref: UPSTREAM_REF,
  trackedPaths: [
    'server/projects/schema.ts',
    'server/projects/store.ts',
    'server/mcp/tools.ts',
    'server/agents/runtime.ts'
  ] as const
} as const

export interface UpstreamProjectRecord {
  id: string
  name: string
  description?: string | null
}

export interface UpstreamCanvasRecord {
  revision: number
  graph: unknown
}

export function toXpertGraph(record: UpstreamCanvasRecord): OpenTvGraph {
  const graph = record.graph as Partial<OpenTvGraph> | null | undefined
  return {
    nodes: Array.isArray(graph?.nodes) ? graph.nodes as OpenTvGraph['nodes'] : [],
    edges: Array.isArray(graph?.edges) ? graph.edges as OpenTvGraph['edges'] : []
  }
}

export function fromXpertGraph(graph: OpenTvGraph): UpstreamCanvasRecord {
  return { revision: 0, graph }
}
