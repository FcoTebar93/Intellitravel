ALTER TABLE "places" DROP CONSTRAINT "places_provider";--> statement-breakpoint
ALTER TABLE "route_segments" DROP CONSTRAINT "route_segments_provider";--> statement-breakpoint
ALTER TABLE "itinerary_stops" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_provider" CHECK ("places"."provider" in ('mock', 'osm', 'google'));--> statement-breakpoint
ALTER TABLE "route_segments" ADD CONSTRAINT "route_segments_provider" CHECK ("route_segments"."provider" in ('mock', 'osrm', 'valhalla', 'google'));