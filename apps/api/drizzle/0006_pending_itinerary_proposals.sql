CREATE TABLE IF NOT EXISTS "pending_itinerary_proposals" (
	"trip_id" uuid PRIMARY KEY NOT NULL,
	"base_revision" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pending_itinerary_proposals" ADD CONSTRAINT "pending_itinerary_proposals_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
