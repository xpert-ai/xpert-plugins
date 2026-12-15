import { text, type MessageKey } from './i18n.js'
import type { Step } from './domain.js'

const nodeMessages = {
  assess: 'nodes.assess',
  develop: 'nodes.develop',
  review: 'nodes.review',
  advance: 'nodes.advance',
  develop1: 'nodes.develop1',
  review1: 'nodes.review1',
  develop2: 'nodes.develop2',
  review2: 'nodes.review2',
  develop3: 'nodes.develop3',
  review3: 'nodes.review3',
  checks: 'nodes.checks',
  merge: 'nodes.merge',
  release: 'nodes.release',
  verify: 'nodes.verify',
  risk: 'nodes.risk',
  review_route: 'nodes.review_route',
  decision: 'nodes.decision',
  entry: 'nodes.entry',
  rework: 'nodes.rework',
  attention: 'nodes.attention',
  done: 'nodes.done',
  stopped: 'nodes.stopped',
  rescope: 'nodes.rescope',
} satisfies Record<Step | 'risk' | 'review_route' | 'decision' | 'entry' | 'rework' | 'attention' | 'done' | 'stopped' | 'rescope', MessageKey>

function hasNodeMessage(key: string): key is keyof typeof nodeMessages {
  return Object.hasOwn(nodeMessages, key)
}

export function nodeTitle(key: string, fallback = key, locale?: string) {
  return hasNodeMessage(key) ? text(nodeMessages[key], locale) : fallback
}
