CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_entities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"canonical_name" text NOT NULL,
	"description" text,
	"address" text,
	"latitude" double precision,
	"longitude" double precision,
	"place_id" uuid,
	"external_ids" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_entities_type" CHECK ("knowledge_entities"."entity_type" in ('destination', 'neighborhood', 'theme', 'place', 'attraction', 'other'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"source_type" text NOT NULL,
	"url" text,
	"canonical_url" text,
	"domain" text,
	"title" text,
	"retrieved_at" timestamp with time zone NOT NULL,
	"last_verified_at" timestamp with time zone NOT NULL,
	"reliability" double precision DEFAULT 0.5 NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "knowledge_sources_type" CHECK ("knowledge_sources"."source_type" in ('wikipedia', 'wikidata', 'official_site', 'place_website', 'web_search', 'places_provider', 'other'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_builds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"build_type" text NOT NULL,
	"itinerary_version" integer,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"error" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_builds_status" CHECK ("knowledge_builds"."status" in ('pending', 'building', 'completed', 'partially_completed', 'failed')),
	CONSTRAINT "knowledge_builds_type" CHECK ("knowledge_builds"."build_type" in ('full', 'destination', 'incremental', 'entity_rebuild'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trip_knowledge" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"relevance" double precision DEFAULT 1 NOT NULL,
	"knowledge_role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_knowledge_trip_entity_unique" UNIQUE("trip_id","entity_id"),
	CONSTRAINT "trip_knowledge_role" CHECK ("trip_knowledge"."knowledge_role" in ('destination', 'itinerary_place', 'interest_topic', 'context'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"entity_id" uuid,
	"source_id" uuid NOT NULL,
	"document_type" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"language" text DEFAULT 'es' NOT NULL,
	"content_hash" text NOT NULL,
	"content_origin" text DEFAULT 'extracted' NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	"last_verified_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_documents_trip_hash_unique" UNIQUE("trip_id","content_hash"),
	CONSTRAINT "knowledge_documents_type" CHECK ("knowledge_documents"."document_type" in ('destination_overview', 'historical_context', 'cultural_information', 'restaurant_information', 'museum_information', 'practical_information', 'opening_hours', 'exhibitions', 'events', 'transportation', 'topic_research')),
	CONSTRAINT "knowledge_documents_origin" CHECK ("knowledge_documents"."content_origin" in ('extracted', 'normalized', 'llm_synthesis'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"entity_id" uuid,
	"content" text NOT NULL,
	"chunk_index" integer NOT NULL,
	"embedding" vector(64),
	"embedding_model" text DEFAULT 'mock-hash-v1' NOT NULL,
	"token_count" integer DEFAULT 0 NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_chunks_document_index_unique" UNIQUE("document_id","chunk_index")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"build_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"job_type" text NOT NULL,
	"target_entity_id" uuid,
	"target_place_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_retry_at" timestamp with time zone,
	"error" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_jobs_idempotency_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "knowledge_jobs_type" CHECK ("knowledge_jobs"."job_type" in ('destination_research', 'place_research', 'unlink_place', 'interest_research')),
	CONSTRAINT "knowledge_jobs_status" CHECK ("knowledge_jobs"."status" in ('pending', 'running', 'completed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_outbox_event_type" CHECK ("knowledge_outbox"."event_type" in ('TripCreated', 'ItineraryPlaceAdded', 'ItineraryPlaceRemoved', 'ItineraryPlaceUpdated', 'TripDestinationChanged', 'TripInterestsChanged', 'ItineraryGenerated'))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_entities" ADD CONSTRAINT "knowledge_entities_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_builds" ADD CONSTRAINT "knowledge_builds_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_knowledge" ADD CONSTRAINT "trip_knowledge_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "trip_knowledge" ADD CONSTRAINT "trip_knowledge_entity_id_knowledge_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."knowledge_entities"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_entity_id_knowledge_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."knowledge_entities"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_source_id_knowledge_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."knowledge_sources"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_document_id_knowledge_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_entity_id_knowledge_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."knowledge_entities"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_jobs" ADD CONSTRAINT "knowledge_jobs_build_id_knowledge_builds_id_fk" FOREIGN KEY ("build_id") REFERENCES "public"."knowledge_builds"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_jobs" ADD CONSTRAINT "knowledge_jobs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_jobs" ADD CONSTRAINT "knowledge_jobs_target_entity_id_knowledge_entities_id_fk" FOREIGN KEY ("target_entity_id") REFERENCES "public"."knowledge_entities"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_jobs" ADD CONSTRAINT "knowledge_jobs_target_place_id_places_id_fk" FOREIGN KEY ("target_place_id") REFERENCES "public"."places"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "knowledge_outbox" ADD CONSTRAINT "knowledge_outbox_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_entities_place_id_idx" ON "knowledge_entities" USING btree ("place_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_entities_canonical_name_idx" ON "knowledge_entities" USING btree ("canonical_name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_sources_canonical_url_idx" ON "knowledge_sources" USING btree ("canonical_url");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_sources_provider_idx" ON "knowledge_sources" USING btree ("provider");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_builds_trip_id_idx" ON "knowledge_builds" USING btree ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_builds_status_idx" ON "knowledge_builds" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trip_knowledge_trip_id_idx" ON "trip_knowledge" USING btree ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trip_knowledge_entity_id_idx" ON "trip_knowledge" USING btree ("entity_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_documents_trip_id_idx" ON "knowledge_documents" USING btree ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_documents_entity_id_idx" ON "knowledge_documents" USING btree ("entity_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_documents_source_id_idx" ON "knowledge_documents" USING btree ("source_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_documents_type_idx" ON "knowledge_documents" USING btree ("document_type");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_chunks_trip_id_idx" ON "knowledge_chunks" USING btree ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_chunks_entity_id_idx" ON "knowledge_chunks" USING btree ("entity_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_chunks_document_id_idx" ON "knowledge_chunks" USING btree ("document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_jobs_build_id_idx" ON "knowledge_jobs" USING btree ("build_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_jobs_trip_id_idx" ON "knowledge_jobs" USING btree ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_jobs_status_idx" ON "knowledge_jobs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_outbox_trip_id_idx" ON "knowledge_outbox" USING btree ("trip_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_outbox_unprocessed_idx" ON "knowledge_outbox" USING btree ("processed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_documents_fts_idx" ON "knowledge_documents" USING gin (to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("content", '')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "knowledge_chunks_fts_idx" ON "knowledge_chunks" USING gin (to_tsvector('simple', coalesce("content", '')));
