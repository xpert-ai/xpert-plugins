import { startRemoteBridge } from './runtime.js'

describe('Canvas frame startup', () => {
  const parent = { postMessage: jest.fn() }
  const listeners = new Set<(event: MessageEvent) => void>()
  const context = jest.fn()
  const emit = (source: object, instanceId?: string) => {
    const event = new MessageEvent('message', {
      data: { channel: 'xpertai.remote_component', protocolVersion: 1, type: 'init', instanceId }
    })
    Object.defineProperty(event, 'source', { value: source })
    listeners.forEach(receive => receive(event))
  }

  beforeEach(() => {
    jest.useFakeTimers()
    Object.assign(globalThis, {
      window: {
        addEventListener: (_type: string, fn: (event: MessageEvent) => void) => listeners.add(fn),
        removeEventListener: (_type: string, fn: (event: MessageEvent) => void) => listeners.delete(fn)
      },
      parent,
      document: { body: { scrollHeight: 500 }, documentElement: { scrollHeight: 500 } }
    })
  })

  afterEach(() => {
    for (const key of ['window', 'document', 'parent']) Reflect.deleteProperty(globalThis, key)
    listeners.clear()
    jest.clearAllMocks()
    jest.useRealTimers()
  })

  it('repeats only ready during conversation revalidation and stops on a valid parent init', () => {
    const stop = startRemoteBridge(context, jest.fn())
    emit({}, 'foreign')
    emit(parent)
    jest.advanceTimersByTime(2100)
    expect(context).not.toHaveBeenCalled()
    expect(parent.postMessage.mock.calls.map(([msg]) => msg.type)).toEqual(['ready', 'ready', 'ready'])
    emit(parent, 'board')
    jest.advanceTimersByTime(5000)
    expect(context).toHaveBeenCalledTimes(1)
    expect(parent.postMessage.mock.calls.map(([msg]) => msg.type)).toEqual(['ready', 'ready', 'ready', 'resize'])
    stop()
    expect(listeners.size).toBe(0)
  })

  it('bounds announcements and stops them on unmount', () => {
    const close = startRemoteBridge(context, jest.fn())
    jest.runAllTimers()
    expect(parent.postMessage).toHaveBeenCalledTimes(60)
    close()
    const stop = startRemoteBridge(context, jest.fn())
    stop()
    jest.advanceTimersByTime(2000)
    expect(parent.postMessage).toHaveBeenCalledTimes(61)
    expect(listeners.size).toBe(0)
  })
})
