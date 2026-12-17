jest.mock('@xpert-ai/plugin-sdk/collaboration-client', () => ({}))
import { BoardChanges } from './board-sync.js'
import * as Y from 'yjs'

it('a late ack never marks the pending deletion saved, even with identical state vectors', () => {
  const board = new BoardChanges()
  const doc = new Y.Doc()
  const updates: Uint8Array[] = []
  doc.on('update', (bytes: Uint8Array) => { updates.push(bytes); board.append(bytes) })
  doc.getMap('items').set('item', 'value')
  board.merge([updates[0]])
  const before = Y.encodeStateVector(doc)
  doc.getMap('items').delete('item')
  expect(Y.encodeStateVector(doc)).toEqual(before)
  board.ack()
  expect(board.dirty).toBe(true)
  board.merge([updates[1]])
  board.disconnected()
  board.ack()
  expect(board.dirty).toBe(true)
  const replayed: Uint8Array[] = []
  board.replay(update => replayed.push(update))
  expect(replayed).toEqual([updates[1]])
  board.merge(replayed)
  board.ack()
  expect(board.dirty).toBe(false)
  doc.destroy()
})
