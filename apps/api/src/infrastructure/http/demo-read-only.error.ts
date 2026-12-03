export class DemoReadOnlyError extends Error {
  constructor(
    message = "This deployment is in demo read-only mode. Writes are disabled.",
  ) {
    super(message);
    this.name = "DemoReadOnlyError";
  }
}
