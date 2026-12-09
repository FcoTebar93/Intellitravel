ALTER TABLE "route_segments" DROP CONSTRAINT "route_segments_provider";--> statement-breakpoint
ALTER TABLE "route_segments" ADD COLUMN "transit_summary" text;--> statement-breakpoint
ALTER TABLE "route_segments" ADD CONSTRAINT "route_segments_provider" CHECK ("route_segments"."provider" in ('mock', 'osrm', 'valhalla'));