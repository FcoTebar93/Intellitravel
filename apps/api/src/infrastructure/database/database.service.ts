import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { Pool } from "pg";

export const DATABASE_URL = Symbol("DATABASE_URL");

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor(@Inject(DATABASE_URL) connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 10000,
      // Survive brief Postgres blips (broken pipe / restart) without wedging.
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      allowExitOnIdle: false,
    });
    this.pool.on("error", (error: Error & { code?: string }) => {
      console.error(`PostgreSQL pool error: ${error.code ?? "UNKNOWN"}`);
    });
    this.pool.on("connect", (client) => {
      client.on("error", (error: Error & { code?: string }) => {
        console.error(`PostgreSQL client error: ${error.code ?? "UNKNOWN"}`);
      });
    });
  }

  getPool(): Pool {
    return this.pool;
  }

  async check(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch (error) {
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : "UNKNOWN";
      console.error(`PostgreSQL health check failed: ${code}`);
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
