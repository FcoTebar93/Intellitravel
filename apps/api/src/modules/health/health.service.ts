import { Injectable } from "@nestjs/common";
import {
  healthResponseSchema,
  type HealthResponse,
} from "@intellitravel/contracts";
import { DatabaseService } from "../../infrastructure/database/database.service.js";

@Injectable()
export class HealthService {
  constructor(private readonly database: DatabaseService) {}

  async getHealth(): Promise<HealthResponse> {
    const databaseUp = await this.database.check();
    return healthResponseSchema.parse({
      status: databaseUp ? "ok" : "degraded",
      database: databaseUp ? "up" : "down",
    });
  }
}
