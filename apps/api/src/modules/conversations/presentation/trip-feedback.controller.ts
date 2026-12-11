import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
} from "@nestjs/common";
import {
  tripFeedbackSummarySchema,
  tripIdSchema,
  type TripFeedbackSummary,
} from "@intellitravel/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { SummarizeTripFeedback } from "../application/summarize-trip-feedback.js";

@Controller("trips/:tripId")
export class TripFeedbackController {
  constructor(
    @Inject(SummarizeTripFeedback)
    private readonly summarize: SummarizeTripFeedback,
  ) {}

  @Get("feedback-summary")
  @HttpCode(HttpStatus.OK)
  async summary(
    @Param("tripId") tripId: string,
  ): Promise<TripFeedbackSummary> {
    const id = tripIdSchema.safeParse(tripId);
    if (!id.success) {
      throw new RequestValidationError(
        id.error.issues.map((issue) => ({
          field: "tripId",
          message: issue.message,
        })),
      );
    }
    const result = await this.summarize.execute(id.data);
    return tripFeedbackSummarySchema.parse(result);
  }
}
