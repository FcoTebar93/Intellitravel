import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import {
  healthResponseSchema,
  type ApiErrorCode,
} from "@intellitravel/contracts";
import { randomUUID } from "node:crypto";
import { ConversationMessageNotFoundError } from "../../modules/conversations/application/conversation-message-not-found.error.js";
import { MessageFeedbackNotAllowedError } from "../../modules/conversations/application/message-feedback-not-allowed.error.js";
import {
  ItineraryNotFoundError,
  ItineraryValidationFailedError,
} from "../../modules/itineraries/application/itinerary-errors.js";
import { PlaceNotFoundError } from "../../modules/places/application/place-not-found.error.js";
import { PlacesRequestError } from "../../modules/places/places-provider.js";
import { RoutingRequestError } from "../../modules/routing/routing-provider.js";
import { TripNotFoundError } from "../../modules/trips/application/trip-not-found.error.js";
import { DemoReadOnlyError } from "./demo-read-only.error.js";
import { InboundRateLimitedError } from "./inbound-rate-limited.error.js";
import {
  RequestValidationError,
  type FieldError,
} from "./request-validation.error.js";

interface HttpReply {
  status(code: number): { json(body: unknown): void };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpReply>();

    if (exception instanceof HttpException) {
      const body: unknown = exception.getResponse();
      if (
        exception.getStatus() === HttpStatus.SERVICE_UNAVAILABLE &&
        healthResponseSchema.safeParse(body).success
      ) {
        response.status(exception.getStatus()).json(body);
        return;
      }

      if (exception.getStatus() === HttpStatus.BAD_REQUEST) {
        response
          .status(HttpStatus.BAD_REQUEST)
          .json(errorBody("VALIDATION_ERROR", "The request is invalid.", []));
        return;
      }

      response.status(exception.getStatus()).json(body);
      return;
    }

    if (exception instanceof RequestValidationError) {
      response
        .status(HttpStatus.BAD_REQUEST)
        .json(
          errorBody("VALIDATION_ERROR", exception.message, exception.details),
        );
      return;
    }

    if (exception instanceof DemoReadOnlyError) {
      response
        .status(HttpStatus.FORBIDDEN)
        .json(errorBody("DEMO_READ_ONLY", exception.message, []));
      return;
    }

    if (exception instanceof InboundRateLimitedError) {
      response
        .status(HttpStatus.TOO_MANY_REQUESTS)
        .json(errorBody("RATE_LIMITED", exception.message, []));
      return;
    }

    if (exception instanceof ItineraryValidationFailedError) {
      response
        .status(HttpStatus.UNPROCESSABLE_ENTITY)
        .json(
          errorBody(
            "ITINERARY_VALIDATION_FAILED",
            exception.message,
            exception.details,
          ),
        );
      return;
    }

    if (exception instanceof MessageFeedbackNotAllowedError) {
      response
        .status(HttpStatus.BAD_REQUEST)
        .json(
          errorBody("VALIDATION_ERROR", exception.message, [
            { field: "messageId", message: exception.message },
          ]),
        );
      return;
    }

    if (
      exception instanceof TripNotFoundError ||
      exception instanceof PlaceNotFoundError ||
      exception instanceof ItineraryNotFoundError ||
      exception instanceof ConversationMessageNotFoundError
    ) {
      response
        .status(HttpStatus.NOT_FOUND)
        .json(errorBody("NOT_FOUND", exception.message, []));
      return;
    }

    if (
      exception instanceof PlacesRequestError ||
      exception instanceof RoutingRequestError
    ) {
      if (exception.reason === "rate-limited") {
        response
          .status(HttpStatus.TOO_MANY_REQUESTS)
          .json(
            errorBody(
              "PROVIDER_RATE_LIMITED",
              "An external provider rate limit was hit.",
              [],
            ),
          );
        return;
      }

      response
        .status(HttpStatus.BAD_GATEWAY)
        .json(
          errorBody(
            "PROVIDER_UNAVAILABLE",
            "An external provider is unavailable.",
            [],
          ),
        );
      return;
    }

    if (isTransientDatabaseError(exception)) {
      const detail =
        exception instanceof Error ? exception.message : String(exception);
      console.error(`Transient database error: ${detail}`);
      response
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .json(
          errorBody(
            "INTERNAL_ERROR",
            "Temporary database issue. Please retry shortly.",
            [],
          ),
        );
      return;
    }

    const code = pgCode(exception);
    const detail =
      exception instanceof Error
        ? `${exception.name}: ${exception.message}`
        : String(exception);
    console.error(`Unhandled API error: ${code} (${detail})`);
    if (exception instanceof Error && exception.stack) {
      console.error(exception.stack.split("\n").slice(0, 8).join("\n"));
    }
    response
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json(
        errorBody("INTERNAL_ERROR", "The request could not be completed.", []),
      );
  }
}

/** Drizzle/pg blips (broken pipe, pool exhaustion) that deserve a 503 retry. */
function isTransientDatabaseError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message.toLowerCase();
  if (
    message.includes("failed query") ||
    message.includes("connection terminated") ||
    message.includes("connection refused") ||
    message.includes("timeout expired") ||
    message.includes("econnreset") ||
    message.includes("broken pipe")
  ) {
    return true;
  }
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : "";
  return (
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "57P01" ||
    code === "57P03" ||
    code === "08006" ||
    code === "08001"
  );
}

function errorBody(
  code: ApiErrorCode,
  message: string,
  details: FieldError[],
): {
  error: {
    code: ApiErrorCode;
    message: string;
    details: FieldError[];
    requestId: string;
  };
} {
  return {
    error: {
      code,
      message,
      details,
      requestId: randomUUID(),
    },
  };
}

function pgCode(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return error instanceof Error ? error.name : "UNKNOWN";
}
