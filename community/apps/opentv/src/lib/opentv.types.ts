export interface OpenTvGraphNode {
  id: string
  type: 'story' | 'script' | 'image' | 'video' | 'audio' | 'publish'
  title: string
  status: 'draft' | 'ready' | 'running' | 'done' | 'failed'
  x: number
  y: number
}

export interface OpenTvGraph {
  nodes: OpenTvGraphNode[]
  edges: Array<{ id: string; source: string; target: string }>
}
