import {
  assistantSourceSchema,
  placeCategorySchema,
  type AssistantSource,
  type PlaceCategory,
} from "@travelmind/contracts";
import { z } from "zod";
import { compactTopicQuery } from "../../../assistant/mock-tool-planner.js";
import {
  buildPlaceFacts,
  categoryLabel,
  containsInjection,
  sanitizeFactText,
  summarizePlaceFacts,
} from "../../../assistant/place-facts.js";
import type { GetTripContext } from "../../../itineraries/application/get-trip-context.js";
import {
  tripContextFieldSchema,
  tripContextSchema,
} from "../../../itineraries/application/trip-context.js";
import type { GetPlace } from "../../../places/application/get-place.js";
import type { GetPlaceDetails } from "../../../places/application/get-place-details.js";
import type { SearchPlaces } from "../../../places/application/search-places.js";
import type { WikipediaProvider } from "../../../places/wikipedia-provider.js";
import { AgentToolRegistry, defineAgentTool } from "./agent-tool.js";
import {
  createItineraryTools,
  itineraryToolNames,
  type ItineraryToolDependencies,
} from "./itinerary-tools.js";
import { resolveSearchOrigin } from "./search-anchor.js";

export interface AgentToolDependencies extends ItineraryToolDependencies {
  getTripContext: GetTripContext;
  searchPlaces: SearchPlaces;
  getPlace: GetPlace;
  getPlaceDetails: GetPlaceDetails;
  wikipedia: WikipediaProvider;
}

export const agentToolNames = {
  getTripContext: "get_trip_context",
  searchPlaces: "search_places",
  getPlaceDetails: "get_place_details",
  searchTopic: "search_topic",
  ...itineraryToolNames,
} as const;

const searchRadiusMeters = 2500;
const providerSearchLimit = 20;
const defaultSearchLimit = 5;
const maxSearchLimit = 8;
const defaultSearchCategories: PlaceCategory[] = [
  "museum",
  "restaurant",
  "park",
  "temple",
  "viewpoint",
];
const searchableCategorySchema = placeCategorySchema.exclude(["other"]);

const searchedPlaceSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(120),
  category: placeCategorySchema,
  address: z.string().max(160).nullable(),
  sourceUrl: z.url().nullable(),
});

/**
 * Builds the closed tool set. The tools are thin wrappers over existing use
 * cases: trip id and search location always come from the bound trip, never
 * from model-chosen arguments.
 */
export function createAgentToolRegistry(
  deps: AgentToolDependencies,
): AgentToolRegistry {
  const getTripContext = defineAgentTool({
    name: agentToolNames.getTripContext,
    description:
      "Datos del viaje actual y de su itinerario: resumen, días, paradas con duraciones, trayectos e intereses. Úsalo para preguntas sobre el plan existente.",
    inputSchema: z.strictObject({
      fields: z.array(tripContextFieldSchema).min(1).max(5).optional(),
      dayNumber: z.number().int().min(1).max(7).optional(),
    }),
    outputSchema: tripContextSchema,
    execute: (input, context) =>
      deps.getTripContext.execute(context.trip.id, input),
    summarize: (output) => output.text,
  });

  const searchPlaces = defineAgentTool({
    name: agentToolNames.searchPlaces,
    description:
      "Busca lugares reales cerca del destino del viaje o, si la pregunta nombra una parada conocida («cerca de …»), cerca de esa parada. Categorías: museos, restaurantes, parques, templos, miradores, ocio nocturno. Devuelve ids para get_place_details.",
    inputSchema: z.strictObject({
      categories: z.array(searchableCategorySchema).min(1).max(4).optional(),
      limit: z.number().int().min(1).max(maxSearchLimit).optional(),
    }),
    outputSchema: z.object({
      places: z.array(searchedPlaceSchema).max(maxSearchLimit),
      /** Name of the itinerary/catalog stop used as search origin, if any. */
      anchorName: z.string().min(1).max(120).nullable(),
    }),
    async execute(input, context) {
      const origin = resolveSearchOrigin(
        context.question,
        context.knownPlaceIds,
        deps.getPlace,
        context.trip,
      );

      const found = await deps.searchPlaces.execute({
        lat: origin.lat,
        lon: origin.lon,
        radiusMeters: searchRadiusMeters,
        categories: input.categories ?? defaultSearchCategories,
        limit: providerSearchLimit,
      });

      const wantsTemple =
        /\b(?:templo|santuario)\b/i.test(context.question) &&
        !/\bmuseo\b/i.test(context.question);
      const nonTempleReligion =
        /church|iglesia|教会|christian|クリスチャン|islamic|mezquita|chabad|synagogue|sinagoga|mosque|mustard seed/i;
      const ranked = found.places
        // Provider text is untrusted: a name that gives orders is dropped.
        .filter((place) => !containsInjection(place.name))
        .filter((place) =>
          wantsTemple ? !nonTempleReligion.test(place.name) : true,
        )
        // Drop the anchor stop itself from «cerca de X» suggestions.
        .filter((place) =>
          origin.anchor === null ? true : place.id !== origin.anchor.placeId,
        )
        .sort((left, right) => {
          if (!wantsTemple) {
            return 0;
          }
          const score = (name: string) =>
            /dera|\bji\b|jinja|shrine|templo|santuario|寺|神社/i.test(name)
              ? 1
              : 0;
          return score(right.name) - score(left.name);
        });
      const places = ranked
        .slice(0, input.limit ?? defaultSearchLimit)
        .map((place) => ({
          id: place.id,
          name: sanitizeFactText(place.name, 120),
          category: place.category,
          address: place.address
            ? sanitizeFactText(place.address, 160) || null
            : null,
          sourceUrl: place.sourceUrl,
        }));
      for (const place of places) {
        context.knownPlaceIds.add(place.id);
      }
      return {
        places,
        anchorName: origin.anchor
          ? sanitizeFactText(origin.anchor.name, 120) || null
          : null,
      };
    },
    summarize(output, context) {
      const destination = sanitizeFactText(
        context.trip.destinationName ?? context.trip.destinationQuery,
        120,
      );
      const near =
        output.anchorName !== null
          ? sanitizeFactText(output.anchorName, 120)
          : destination;
      if (output.places.length === 0) {
        return `No se han encontrado lugares cercanos a ${near} para esa búsqueda.`;
      }
      const list = output.places
        .map(
          (place) =>
            `${place.name} (${categoryLabel(place.category)}${place.address ? `, ${place.address}` : ""})`,
        )
        .join("; ");
      const originNote =
        output.anchorName !== null
          ? `cerca de ${near}`
          : `cercanos a ${near}`;
      return `Lugares ${originNote} (datos del proveedor de lugares): ${list}.`;
    },
    isEmpty: (output) => output.places.length === 0,
    summarizeForPlanner: (output) =>
      output.places.length === 0
        ? "Sin resultados."
        : [
            output.anchorName !== null
              ? `ancla=${output.anchorName}`
              : null,
            ...output.places.map(
              (place) =>
                `placeId=${place.id} · ${place.name} (${categoryLabel(place.category)})`,
            ),
          ]
            .filter((line): line is string => line !== null)
            .join("\n"),
  });

  const getPlaceDetails = defineAgentTool({
    name: agentToolNames.getPlaceDetails,
    description:
      "Datos ampliados y fuentes (Wikipedia, sitio oficial) de un lugar encontrado con search_places o parte del itinerario. Requiere su placeId.",
    inputSchema: z.strictObject({ placeId: z.uuid() }),
    outputSchema: z.object({
      placeId: z.uuid(),
      name: z.string().min(1).max(200),
      /** `Clave: valor` fact block, same format as the place guide. */
      facts: z.string().min(1).max(6000),
      sources: z.array(assistantSourceSchema).max(4),
    }),
    async execute(input, context) {
      if (!context.knownPlaceIds.has(input.placeId)) {
        throw new Error("Unknown place id for this turn.");
      }
      // Validates the id against the catalog (`PlaceNotFoundError` otherwise).
      deps.getPlace.execute(input.placeId);

      const details = await deps.getPlaceDetails.execute(input.placeId, {
        localityHint:
          context.trip.destinationName ?? context.trip.destinationQuery,
      });
      const facts = buildPlaceFacts({
        ...details,
        wikipediaUrl: details.enrichment?.sourceUrl ?? details.wikipediaUrl,
        wikipediaExtract: details.enrichment?.extract ?? null,
        officialSiteExtract: details.officialSite?.extract ?? null,
        officialSiteUrl: details.officialSite?.sourceUrl ?? null,
        officialSiteLabel: details.officialSite?.sourceLabel ?? null,
        websitePageExtract: details.websitePage?.extract ?? null,
        websitePageUrl: details.websitePage?.sourceUrl ?? null,
        websitePageLabel: details.websitePage?.sourceLabel ?? null,
      });

      const sources: AssistantSource[] = [];
      const addSource = (label: string | null, url: string | null): void => {
        if (
          label !== null &&
          url !== null &&
          !sources.some((source) => source.url === url)
        ) {
          sources.push({
            label: sanitizeFactText(label, 120) || "Fuente",
            url,
          });
        }
      };
      addSource(details.attribution || "Fuente del lugar", details.sourceUrl);
      addSource(
        details.enrichment?.sourceLabel ?? null,
        details.enrichment?.sourceUrl ?? null,
      );
      addSource(
        details.officialSite?.sourceLabel ?? null,
        details.officialSite?.sourceUrl ?? null,
      );
      addSource(
        details.websitePage?.sourceLabel ?? null,
        details.websitePage?.sourceUrl ?? null,
      );

      return {
        placeId: details.id,
        name: sanitizeFactText(details.name, 200),
        facts,
        sources: sources.slice(0, 4),
      };
    },
    summarize: (output, context) =>
      summarizePlaceFacts(output.facts, { question: context.question }),
    sources: (output) => output.sources,
  });

  const searchTopic = defineAgentTool({
    name: agentToolNames.searchTopic,
    description:
      "Busca un extracto enciclopédico (Wikipedia) sobre un tema ligado al destino del viaje: historia, periodos, gastronomía, tradiciones. No acepta URLs.",
    inputSchema: z.strictObject({
      query: z.string().trim().min(1).max(120),
    }),
    outputSchema: z.object({
      title: z.string().min(1).max(160),
      extract: z.string().min(1).max(2000),
      url: z.url(),
    }),
    async execute(input, context) {
      if (/^https?:\/\//i.test(input.query) || containsInjection(input.query)) {
        throw new Error("Invalid topic query.");
      }
      const destination = sanitizeFactText(
        context.trip.destinationName ?? context.trip.destinationQuery,
        80,
      );
      // Compact even if the remote planner passed the full traveler sentence.
      const topic = sanitizeFactText(compactTopicQuery(input.query), 120);
      // Pass the topic alone; localityHint already drives the city cascade.
      // Appending the destination into `name` broke MediaWiki OpenSearch
      // (long noisy queries) and mocked short titles alike.
      const found = await deps.wikipedia.resolveAndFetch({
        name: topic,
        localityHint: destination || null,
      });
      if (found === null || containsInjection(found.extract)) {
        throw new Error("No topic extract available.");
      }
      const extract = sanitizeFactText(found.extract, 2000);
      if (extract.length < 20) {
        throw new Error("No topic extract available.");
      }
      const title =
        sanitizeFactText(
          decodeURIComponent(
            found.canonicalUrl.split("/").pop()?.replace(/_/g, " ") ?? topic,
          ),
          160,
        ) || topic;
      return { title, extract, url: found.canonicalUrl };
    },
    summarize: (output) =>
      `Tema «${output.title}» (Wikipedia): ${output.extract}`,
    isEmpty: () => false,
    sources: (output) => [{ label: `Wikipedia (${output.title})`, url: output.url }],
    summarizeForPlanner: (output) =>
      `topic=${output.title}; ${output.extract.slice(0, 180)}`,
  });

  return new AgentToolRegistry([
    getTripContext,
    searchPlaces,
    getPlaceDetails,
    searchTopic,
    ...createItineraryTools(deps),
  ]);
}
