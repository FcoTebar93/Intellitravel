CREATE TABLE "itineraries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "itineraries_trip_id_unique" UNIQUE("trip_id"),
	CONSTRAINT "itineraries_status" CHECK ("itineraries"."status" in ('draft', 'ready', 'stale'))
);
--> statement-breakpoint
CREATE TABLE "itinerary_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"day_number" integer NOT NULL,
	"title" text NOT NULL,
	"notes" text NOT NULL,
	CONSTRAINT "itinerary_days_revision_day_unique" UNIQUE("revision_id","day_number"),
	CONSTRAINT "itinerary_days_day_number" CHECK ("itinerary_days"."day_number" between 1 and 7)
);
--> statement-breakpoint
CREATE TABLE "itinerary_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"itinerary_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"planning_summary" text NOT NULL,
	"created_by" text NOT NULL,
	"warnings" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "itinerary_revisions_itinerary_revision_unique" UNIQUE("itinerary_id","revision_number"),
	CONSTRAINT "itinerary_revisions_number" CHECK ("itinerary_revisions"."revision_number" >= 1),
	CONSTRAINT "itinerary_revisions_created_by" CHECK ("itinerary_revisions"."created_by" in ('assistant', 'user'))
);
--> statement-breakpoint
CREATE TABLE "itinerary_stops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"estimated_visit_minutes" integer NOT NULL,
	"reason" text NOT NULL,
	"opening_status" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"provider" text NOT NULL,
	"provider_place_id" text NOT NULL,
	"source_url" text,
	CONSTRAINT "itinerary_stops_day_position_unique" UNIQUE("day_id","position"),
	CONSTRAINT "itinerary_stops_day_place_unique" UNIQUE("day_id","place_id"),
	CONSTRAINT "itinerary_stops_position" CHECK ("itinerary_stops"."position" between 1 and 8),
	CONSTRAINT "itinerary_stops_visit_minutes" CHECK ("itinerary_stops"."estimated_visit_minutes" between 15 and 240),
	CONSTRAINT "itinerary_stops_opening_status" CHECK ("itinerary_stops"."opening_status" in ('unknown', 'reported_open', 'reported_closed'))
);
--> statement-breakpoint
CREATE TABLE "places" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"provider_place_id" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"source_url" text,
	"attribution" text NOT NULL,
	"last_fetched_at" timestamp with time zone NOT NULL,
	"tags" text[] NOT NULL,
	CONSTRAINT "places_provider_place_id_unique" UNIQUE("provider","provider_place_id"),
	CONSTRAINT "places_provider" CHECK ("places"."provider" in ('mock', 'osm')),
	CONSTRAINT "places_lat_range" CHECK ("places"."lat" between -90 and 90),
	CONSTRAINT "places_lon_range" CHECK ("places"."lon" between -180 and 180)
);
--> statement-breakpoint
CREATE TABLE "route_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_id" uuid NOT NULL,
	"from_stop_id" uuid,
	"to_stop_id" uuid NOT NULL,
	"estimates" jsonb NOT NULL,
	"geometry" jsonb,
	"provider" text NOT NULL,
	"calculated_at" timestamp with time zone NOT NULL,
	"is_estimate" boolean NOT NULL,
	CONSTRAINT "route_segments_provider" CHECK ("route_segments"."provider" in ('mock', 'osrm'))
);
--> statement-breakpoint
ALTER TABLE "itineraries" ADD CONSTRAINT "itineraries_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_days" ADD CONSTRAINT "itinerary_days_revision_id_itinerary_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."itinerary_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_revisions" ADD CONSTRAINT "itinerary_revisions_itinerary_id_itineraries_id_fk" FOREIGN KEY ("itinerary_id") REFERENCES "public"."itineraries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_stops" ADD CONSTRAINT "itinerary_stops_day_id_itinerary_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."itinerary_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_stops" ADD CONSTRAINT "itinerary_stops_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_segments" ADD CONSTRAINT "route_segments_day_id_itinerary_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."itinerary_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_segments" ADD CONSTRAINT "route_segments_from_stop_id_itinerary_stops_id_fk" FOREIGN KEY ("from_stop_id") REFERENCES "public"."itinerary_stops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_segments" ADD CONSTRAINT "route_segments_to_stop_id_itinerary_stops_id_fk" FOREIGN KEY ("to_stop_id") REFERENCES "public"."itinerary_stops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "itinerary_stops_place_id_idx" ON "itinerary_stops" USING btree ("place_id");--> statement-breakpoint
CREATE INDEX "route_segments_day_id_idx" ON "route_segments" USING btree ("day_id");