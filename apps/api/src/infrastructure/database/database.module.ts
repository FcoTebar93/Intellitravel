import { Module, type DynamicModule } from "@nestjs/common";
import { createDatabase, type Database } from "./database.js";
import { DATABASE_URL, DatabaseService } from "./database.service.js";

export const DRIZZLE = Symbol("DRIZZLE");

@Module({})
export class DatabaseModule {
  static forRoot(connectionString: string): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      providers: [
        { provide: DATABASE_URL, useValue: connectionString },
        DatabaseService,
        {
          provide: DRIZZLE,
          inject: [DatabaseService],
          useFactory: (database: DatabaseService): Database =>
            createDatabase(database.getPool()),
        },
      ],
      exports: [DatabaseService, DRIZZLE],
    };
  }
}
