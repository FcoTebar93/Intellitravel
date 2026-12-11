import { Controller, Get, HttpException, HttpStatus } from "@nestjs/common";
import type { HealthResponse } from "@intellitravel/contracts";
import { HealthService } from "./health.service.js";

@Controller("health")
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  async getHealth(): Promise<HealthResponse> {
    const body = await this.health.getHealth();
    if (body.database === "down") {
      throw new HttpException(body, HttpStatus.SERVICE_UNAVAILABLE);
    }

    return body;
  }
}
