import { io } from 'socket.io-client'
import * as Y from 'yjs'
import { createCollaborationClient, createCollaborationPresenceStore, createSocketIoTransportAdapter,
  type CollaborationClient } from '@xpert-ai/plugin-sdk/collaboration-client'
import { LOCAL_TLDRAW_ORIGIN, type CanvasCollaborationDescriptor, type CanvasPresenceState } from './collaboration.js'

/** One SDK batch may be in flight. Reconnect resends the same updates, so count
 * local transactions just once, and retire exactly the acknowledged prefix. */
export class BoardChanges {
  private updates: Uint8Array[] = []
  private batch = 0
  get dirty() { return this.updates.length > 0 }
  append(update: Uint8Array) { this.updates.push(update) }
  replay(send: (bytes: Uint8Array, origin: unknown) => void) {
    for (const update of this.updates) send(update, LOCAL_TLDRAW_ORIGIN)
  }
  merge(updates: Uint8Array[]) {
    this.batch = updates.length
    return Y.mergeUpdates(updates)
  }
  ack() {
    this.updates.splice(0, this.batch)
    this.batch = 0
  }
  disconnected() { this.batch = 0 }
}

export type BoardStatus = 'connecting' | 'saved' | 'saving' | 'disconnected' | 'readonly' | 'failed'
export function connectBoard(doc: Y.Doc, changes: BoardChanges, session: CanvasCollaborationDescriptor, hooks: {
  status(state: BoardStatus): void
  revision(value: number): void
  presence(people: CanvasPresenceState[]): void
  render(): void
  error(): void
}) {
  const socket = io(session.connectionUrl, { autoConnect: false, transports: ['websocket'],
    auth: { sessionId: session.sessionId, clientKey: session.clientKey, documentId: session.documentId } })
  let ready = false, disposed = false
  const presence = createCollaborationPresenceStore({ selfActor: session.actor, includeSelf: true,
    onChange: view => hooks.presence(view.collaborators) })
  const update = () => {
    if (!disposed && ready) hooks.status(changes.dirty ? 'saving' : session.access === 'write' ? 'saved' : 'readonly')
  }
  const fail = () => { ready = false; if (!disposed) hooks.error() }
  const client: CollaborationClient = createCollaborationClient({
    session, transport: createSocketIoTransportAdapter(socket), initialPresence: { mode: session.access === 'write' ? 'edit' : 'view' },
    document: {
      encodeStateVector: () => Y.encodeStateVector(doc),
      applyUpdate(bytes, origin) {
        Y.applyUpdate(doc, bytes, origin)
        hooks.render()
      },
      mergeUpdates: updates => changes.merge(updates),
      onUpdate(send) {
        changes.replay(send)
        const local = (bytes: Uint8Array, origin: unknown) => {
          if (origin !== LOCAL_TLDRAW_ORIGIN || session.access !== 'write') return
          changes.append(bytes)
          send(bytes, origin)
          update()
        }
        doc.on('update', local)
        return () => doc.off('update', local)
      }
    },
    onPresence: item => presence.upsert(item),
    onPresenceSnapshot: (items, metadata) => presence.replace(items, metadata.selfClientId),
    onPresenceRemove: id => presence.remove(id),
    onAck(ack) {
      if (disposed || !socket.connected) return
      hooks.revision(ack.sequenceNumber)
      changes.ack()
      update()
    },
    onConnectionChange(state) {
      if (disposed) return
      if (state === 'disconnected') { ready = false; changes.disconnected() }
      hooks.status(state === 'disconnected' ? 'disconnected' : 'connecting')
    },
    onError: fail,
    batchMs: 40, syncIntervalMs: 2000, presenceHeartbeatMs: 5000
  })
  client.connect()
  const revision = (payload: { sequenceNumber?: number }) => {
    if (typeof payload.sequenceNumber === 'number') hooks.revision(payload.sequenceNumber)
  }
  socket.on('sync', payload => {
    if (disposed || !payload?.updateBase64) return
    ready = true
    revision(payload)
    update()
  })
  socket.on('update', revision)
  socket.on('connect_error', () => hooks.status('disconnected'))
  return { client, disconnect() {
    disposed = true
    changes.disconnected()
    client.disconnect()
    socket.removeAllListeners()
    presence.clear()
  } }
}
