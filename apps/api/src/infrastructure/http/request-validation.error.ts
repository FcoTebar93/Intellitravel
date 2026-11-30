export interface FieldError {
  field: string;
  message: string;
}

export class RequestValidationError extends Error {
  constructor(readonly details: FieldError[]) {
    super("The request is invalid.");
    this.name = "RequestValidationError";
  }
}
