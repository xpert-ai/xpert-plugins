/** Stable diagnostic codes contain no repository content, credentials or provider response bodies. */
export class DeliveryError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'DeliveryError'
  }
}
