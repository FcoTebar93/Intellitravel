export class InboundRateLimitedError extends Error {
  constructor(message = "Too many requests. Try again later.") {
    super(message);
    this.name = "InboundRateLimitedError";
  }
}
