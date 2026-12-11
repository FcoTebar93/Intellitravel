import { Controller, Get, Inject, Param, ParseUUIDPipe } from "@nestjs/common";
import { tripKnowledgeStatusSchema } from "@intellitravel/contracts";
import { GetTripKnowledgeStatus } from "../application/get-trip-knowledge-status.js";

@Controller("trips/:tripId/knowledge")
export class KnowledgeController {
  constructor(
    @Inject(GetTripKnowledgeStatus)
    private readonly getStatus: GetTripKnowledgeStatus,
  ) {}

  @Get("status")
  async status(
    @Param("tripId", ParseUUIDPipe) tripId: string,
  ): Promise<unknown> {
    const status = await this.getStatus.execute(tripId);
    return tripKnowledgeStatusSchema.parse(status);
  }
}
