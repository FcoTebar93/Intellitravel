import { Module, type DynamicModule } from "@nestjs/common";
import { DATABASE_URL, DatabaseService } from "./database.service.js";

@Module({})
export class DatabaseModule {
  static forRoot(connectionString: string): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      providers: [
        { provide: DATABASE_URL, useValue: connectionString },
        DatabaseService,
      ],
      exports: [DatabaseService],
    };
  }
}
