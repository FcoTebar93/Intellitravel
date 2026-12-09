CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"destination_query" text NOT NULL,
	"destination_name" text,
	"destination_lat" double precision,
	"destination_lon" double precision,
	"duration_days" integer NOT NULL,
	"interests" text[] NOT NULL,
	"free_text_preferences" text NOT NULL,
	"pace" text NOT NULL,
	"transport_mode" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trips_duration_days_range" CHECK ("trips"."duration_days" between 1 and 7),
	CONSTRAINT "trips_pace" CHECK ("trips"."pace" in ('relaxed', 'balanced', 'intensive')),
	CONSTRAINT "trips_transport_mode" CHECK ("trips"."transport_mode" = 'walking')
);
