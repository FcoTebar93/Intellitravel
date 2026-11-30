import type { ZodError } from "zod";
import type { FieldError } from "../../../infrastructure/http/request-validation.error.js";

export function zodDetails(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "body",
    message: issue.message,
  }));
}
