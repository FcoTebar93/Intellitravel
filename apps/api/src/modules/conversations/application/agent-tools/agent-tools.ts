import {
  assistantSourceSchema,
  placeCategorySchema,
  type AssistantSource,
  type PlaceCategory,
} from "@intellitravel/contracts";
import { z } from "zod";
import { compactTopicQuery } from "../../../assistant/mock-tool-planner.js";
import {
  buildPlaceFacts,
  categoryLabel,
  containsInjection,
  sanitizeFactText,
  summarizePlaceFacts,
} from "../../../assistant/place-facts.js";
import { isRelevantToTopic } from "../../../assistant/topic-relevance.js";
import type { GetTripContext } from "../../../itineraries/application/get-trip-context.js";
import {
  tripContextFieldSchema,
  tripContextSchema,
} from "../../../itineraries/application/trip-context.js";
import type { GetPlace } from "../../../places/application/get-place.js";
import type { GetPlaceDetails } from "../../../places/application/get-place-details.js";
import type { SearchPlaces } from "../../../places/application/search-places.js";
import { defaultDestinationTopicPack } from "../../../places/destination-topic-pack.js";
import type { WikipediaProvider } from "../../../places/wikipedia-provider.js";
import type { DefaultTravelKnowledgeRetrieval } from "../../../knowledge/application/default-travel-knowledge-retrieval.js";
import { AgentToolRegistry, defineAgentTool } from "./agent-tool.js";
import {
  createItineraryTools,
  itineraryToolNames,
  type ItineraryToolDependencies,
} from "./itinerary-tools.js";
import { filterAndRankSearchPlaces } from "../../../itineraries/domain/place-relevance.js";
import { resolveSearchOrigin } from "./search-anchor.js";

export interface AgentToolDependencies extends ItineraryToolDependencies {
  getTripContext: GetTripContext;
  searchPlaces: SearchPlaces;
  getPlace: GetPlace;
  getPlaceDetails: GetPlaceDetails;
  wikipedia: WikipediaProvider;
  knowledgeRetrieval?: DefaultTravelKnowledgeRetrieval | null;
  /** `fixture` enables Kyoto topic pack (tests/demo only). */
  topicPackProvider?: "none" | "fixture";
}

export const agentToolNames = {
  getTripContext: "get_trip_context",
  searchPlaces: "search_places",
  getPlaceDetails: "get_place_details",
  searchTopic: "search_topic",
  searchTripKnowledge: "search_trip_knowledge",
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

      const ranked = filterAndRankSearchPlaces(found.places, {
        question: context.question,
        excludeIds: context.itineraryStopIds,
        excludeNames: context.itineraryStopNames,
        anchorPlaceId: origin.anchor?.placeId ?? null,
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
        output.anchorName !== null ? `cerca de ${near}` : `cercanos a ${near}`;
      return `Lugares ${originNote} (datos del proveedor de lugares): ${list}.`;
    },
    isEmpty: (output) => output.places.length === 0,
    summarizeForPlanner: (output) =>
      output.places.length === 0
        ? "Sin resultados."
        : [
            output.anchorName !== null ? `ancla=${output.anchorName}` : null,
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
        question: context.question,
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
        wikidataExtract: details.wikidata?.extract ?? null,
        wikidataUrl: details.wikidata?.sourceUrl ?? null,
        wikidataLabel: details.wikidata?.sourceLabel ?? null,
        openingHoursText:
          details.openingHours !== null &&
          details.openingHours.weekdayText.length > 0
            ? details.openingHours.weekdayText.join("; ")
            : null,
        openingHoursSourceLabel: details.openingHours?.sourceLabel ?? null,
        openingHoursSourceUrl: details.openingHours?.sourceUrl ?? null,
        openingHoursOpenNow: details.openingHours?.openNow ?? null,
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
      addSource(
        details.wikidata?.sourceLabel ?? null,
        details.wikidata?.sourceUrl ?? null,
      );
      addSource(
        details.openingHours?.sourceLabel ?? null,
        details.openingHours?.sourceUrl ?? null,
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

  const useTopicPack = deps.topicPackProvider === "fixture";

  const searchTripKnowledge = defineAgentTool({
    name: agentToolNames.searchTripKnowledge,
    description:
      "Consulta la base de conocimiento persistida del viaje (documentos y fuentes ya investigados). Úsala antes de buscar en Internet o Wikipedia genérica.",
    inputSchema: z.strictObject({
      query: z.string().trim().min(1).max(160),
    }),
    outputSchema: z.object({
      hits: z
        .array(
          z.object({
            title: z.string().min(1).max(200),
            content: z.string().min(1).max(2000),
            sourceUrl: z.string().nullable(),
            sourceProvider: z.string().min(1).max(80),
            documentType: z.string().min(1).max(80),
            verifiedAt: z.string().min(1).max(40),
          }),
        )
        .max(8),
    }),
    async execute(input, context) {
      if (!deps.knowledgeRetrieval) {
        throw new Error("Knowledge retrieval unavailable.");
      }
      if (containsInjection(input.query)) {
        throw new Error("Invalid knowledge query.");
      }
      const query = sanitizeFactText(input.query, 160);
      const topic = sanitizeFactText(compactTopicQuery(query), 120);
      const results = await deps.knowledgeRetrieval.searchKnowledge({
        tripId: context.trip.id,
        query: topic || query,
        limit: 8,
      });
      const relevant = results.filter((hit) =>
        isRelevantToTopic(topic || query, hit.title, hit.content),
      );
      const chosen = relevant.length > 0 ? relevant : [];
      if (chosen.length === 0) {
        throw new Error("No stored knowledge for this query.");
      }
      return {
        hits: chosen.slice(0, 5).map((hit) => ({
          title: sanitizeFactText(hit.title, 200),
          content: sanitizeFactText(hit.content, 2000),
          sourceUrl: hit.sourceUrl,
          sourceProvider: hit.sourceProvider,
          documentType: hit.documentType,
          verifiedAt: hit.lastVerifiedAt,
        })),
      };
    },
    summarize: (output) =>
      output.hits
        .map((hit) => `«${hit.title}»: ${hit.content}`)
        .join("\n")
        .slice(0, 2000),
    isEmpty: (output) => output.hits.length === 0,
    sources: (output) =>
      output.hits.flatMap((hit) =>
        hit.sourceUrl
          ? [
              {
                label: `${hit.sourceProvider} (${hit.title})`,
                url: hit.sourceUrl,
              },
            ]
          : [],
      ),
    summarizeForPlanner: (output) =>
      `knowledge_hits=${output.hits.length}; ${output.hits
        .map((hit) => hit.title)
        .join(", ")
        .slice(0, 160)}`,
  });

  const searchTopic = defineAgentTool({
    name: agentToolNames.searchTopic,
    description:
      "Busca información sobre un tema del destino: primero conocimiento del viaje, luego Wikipedia; si falta, búsqueda web externa. No acepta URLs.",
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
      const topic = sanitizeFactText(compactTopicQuery(input.query), 120);
      // Prefer the compact topic for retrieval. Appending the full traveler
      // sentence pollutes FTS/SERP toward unrelated destination POIs.
      const packQuery = `${topic} ${input.query}`;

      if (deps.knowledgeRetrieval) {
        const stored = await deps.knowledgeRetrieval.getDestinationKnowledge({
          tripId: context.trip.id,
          topic,
        });
        const best = stored.find(
          (hit) =>
            hit.content.trim().length >= 20 &&
            isRelevantToTopic(topic, hit.title, hit.content),
        );
        if (best) {
          const url =
            best.sourceUrl && z.url().safeParse(best.sourceUrl).success
              ? best.sourceUrl
              : "https://example.invalid/knowledge";
          return {
            title: sanitizeFactText(best.title, 160) || topic,
            extract: sanitizeFactText(best.content, 2000),
            url,
          };
        }
      }

      if (useTopicPack) {
        const preferPack =
          /\b(?:platos?|gastronom|origen|caracter|budis|sinto|shinto|religi|diferencias?|sengoku|samur|nishiki|mercado)\b/i.test(
            packQuery,
          );
        if (preferPack) {
          const packed = defaultDestinationTopicPack.lookup(
            packQuery,
            destination || null,
          );
          if (
            packed !== null &&
            packed.url !== null &&
            !containsInjection(packed.extract) &&
            isRelevantToTopic(topic, packed.title, packed.extract)
          ) {
            const extract = sanitizeFactText(packed.extract, 2000);
            if (extract.length >= 20) {
              return {
                title: sanitizeFactText(packed.title, 160) || topic,
                extract,
                url: packed.url,
              };
            }
          }
        }
      }

      const wikiTitles = /\b(?:budis|sinto|shinto|religi)/i.test(topic)
        ? [topic, "Budismo en Japón", "Sintoísmo", "Shinbutsu-shūgō"]
        : [topic];
      for (const wikiTitle of wikiTitles) {
        const found = await deps.wikipedia.resolveAndFetch({
          name: wikiTitle,
          // Religion pages are national; locality bias pulls generic «templo».
          localityHint: /\b(?:budis|sinto|shinto|religi)/i.test(topic)
            ? null
            : destination || null,
        });
        if (found === null || containsInjection(found.extract)) {
          continue;
        }
        const extract = sanitizeFactText(found.extract, 2000);
        const title =
          sanitizeFactText(
            decodeURIComponent(
              found.canonicalUrl.split("/").pop()?.replace(/_/g, " ") ??
                wikiTitle,
            ),
            160,
          ) || wikiTitle;
        if (extract.length >= 20 && isRelevantToTopic(topic, title, extract)) {
          return { title, extract, url: found.canonicalUrl };
        }
      }

      if (deps.knowledgeRetrieval) {
        const external =
          await deps.knowledgeRetrieval.searchExternalInformation({
            tripId: context.trip.id,
            query: `${topic} ${destination}`.trim(),
          });
        const hit = external.find(
          (entry) =>
            entry.snippet.trim().length >= 20 &&
            isRelevantToTopic(topic, entry.title, entry.snippet),
        );
        if (hit) {
          return {
            title: sanitizeFactText(hit.title, 160) || topic,
            extract: sanitizeFactText(hit.snippet, 2000),
            url: hit.url,
          };
        }
      }

      if (useTopicPack) {
        const packed = defaultDestinationTopicPack.lookup(
          packQuery,
          destination || null,
        );
        if (
          packed !== null &&
          packed.url !== null &&
          !containsInjection(packed.extract) &&
          isRelevantToTopic(topic, packed.title, packed.extract)
        ) {
          const extract = sanitizeFactText(packed.extract, 2000);
          if (extract.length >= 20) {
            return {
              title: sanitizeFactText(packed.title, 160) || topic,
              extract,
              url: packed.url,
            };
          }
        }
      }

      throw new Error("No topic extract available.");
    },
    summarize: (output) => `Tema «${output.title}»: ${output.extract}`,
    isEmpty: () => false,
    sources: (output) => [
      { label: `Fuente (${output.title})`, url: output.url },
    ],
    summarizeForPlanner: (output) =>
      `topic=${output.title}; ${output.extract.slice(0, 180)}`,
  });

  return new AgentToolRegistry([
    getTripContext,
    searchPlaces,
    getPlaceDetails,
    searchTripKnowledge,
    searchTopic,
    ...createItineraryTools(deps),
  ]);
}
