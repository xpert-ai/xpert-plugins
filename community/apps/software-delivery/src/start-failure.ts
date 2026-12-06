type StartPhase = 'configuration' | 'start' | 'link'

/** Keep public exception details without serializing stacks, requests or credentials. */
export function startFailure(error: unknown, requestId: string, caseId: string, phase: StartPhase) {
  const exception = error as { getResponse?: () => unknown; getStatus?: () => number }
  const response = typeof exception?.getResponse === 'function' ? exception.getResponse() : undefined
  const body = response && typeof response === 'object'
    ? response as { code?: unknown; message?: unknown } : undefined
  const code = typeof body?.code === 'string' && /^[A-Z][A-Z0-9_]{0,119}$/.test(body.code)
    ? body.code : 'DELIVERY_START_FAILED'
  const message = typeof body?.message === 'string' ? body.message
    : typeof response === 'string' ? response
    : error instanceof Error ? error.message : 'Delivery start failed'
  const status = typeof exception?.getStatus === 'function' ? exception.getStatus() : undefined
  return {
    status: phase === 'configuration' ? 'failed' as const : 'unknown' as const,
    requestId,
    caseId,
    requestSaved: true,
    phase,
    pipelineCreation: phase === 'configuration' ? 'not_started' : phase === 'link' ? 'started' : 'unknown',
    error: { code, message, ...(status === undefined ? {} : { httpStatus: status }) },
    recovery: {
      tool: 'delivery_start',
      input: { requestId },
      instruction: code === 'DEFINITION_VERSION_IMMUTABLE'
        ? 'Publish a new pipeline definition version, then resume this saved requirement. Keep the existing definitions and records; do not submit a new requirement.'
        : 'Inspect the saved requirement and any existing pipeline before resuming. Resolve the reported cause; do not submit a new requirement.',
    },
  }
}
