import { Inject, Injectable } from "@nestjs/common";
import type {
  AssistantSource,
  IntentClassification,
  Itinerary,
  Place,
  PlaceCategory,
  PostTripMessageRequest,
  PostTripMessageResponse,
  Trip,
} from "@travelmind/contracts";
import {
  LanguageModelRequestError,
  maxRecentConversationMessages,
  type ConversationTurn,
  type LanguageModel,
} from "../../assistant/language-model.js";
import {
  classifyIntentByRules,
  isPluralReferentialFollowUp,
  isReferentialFollowUp,
  recentPlaceHints,
} from "../../assistant/intent-rules.js";
import {
  buildPlaceFacts,
  sanitizeFactText,
  summarizePlaceFacts,
  type PlaceFactsSource,
} from "../../assistant/place-facts.js";
import { LANGUAGE_MODEL } from "../../assistant/reply-to-traveler.js";
import { GetCurrentItinerary } from "../../itineraries/application/get-current-itinerary.js";
import { ItineraryNotFoundError } from "../../itineraries/application/itinerary-errors.js";
import { ModifyItinerary } from "../../itineraries/application/modify-itinerary.js";
import { GetPlace } from "../../places/application/get-place.js";
import { GetPlaceDetails } from "../../places/application/get-place-details.js";
import { PlaceNotFoundError } from "../../places/application/place-not-found.error.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import { PlacesRequestError } from "../../places/places-provider.js";
import { GetTrip } from "../../trips/application/get-trip.js";
import {
  CONVERSATION_REPOSITORY,
  type ConversationRepository,
} from "./conversation.repository.js";

const searchRadiusMeters = 2500;
const searchLimit = 40;
const searchCategories: PlaceCategory[] = [
  "museum",
  "restaurant",
  "nightlife",
  "park",
  "temple",
  "viewpoint",
];
const maxReplyLength = 3500;
const maxKnownPlaceNames = 30;
const modelFailedNote = "El modelo de lenguaje no ha respondido.";

interface KnownPlace {
  id: string;
  facts: PlaceFactsSource;
}

interface ResolvedPlace {
  facts: PlaceFactsSource;
  sources: AssistantSource[];
}

type PlaceResolution =
  | { kind: "found"; place: ResolvedPlace }
  | { kind: "missing" }
  | { kind: "provider-unavailable" };

interface Outcome {
  reply: string;
  sources: AssistantSource[];
  clarification: boolean;
  /** True when a language-model call contributed to the answer. */
  modelUsed: boolean;
  /** True when this turn stored a new itinerary revision. */
  itineraryUpdated?: boolean;
}

@Injectable()
export class HandleTripMessage {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces,
    @Inject(GetCurrentItinerary)
    private readonly getCurrentItinerary: GetCurrentItinerary,
    @Inject(CONVERSATION_REPOSITORY)
    private readonly conversation: ConversationRepository,
    @Inject(LANGUAGE_MODEL) private readonly model: LanguageModel,
    @Inject(GetPlaceDetails)
    private readonly getPlaceDetails: GetPlaceDetails,
    @Inject(ModifyItinerary)
    private readonly modifyItinerary: ModifyItinerary,
  ) {}

  async execute(
    tripId: string,
    request: PostTripMessageRequest,
  ): Promise<PostTripMessageResponse> {
    const trip = await this.getTrip.execute(tripId);
    // Resolved before persisting anything: an unknown placeId is a 404.
    const selected = request.placeId
      ? this.getPlace.execute(request.placeId)
      : null;

    // Load prior turns before appending so the model sees continuity.
    const prior = await this.conversation.listByTrip(
      trip.id,
      maxRecentConversationMessages,
    );
    const recentMessages = toConversationTurns(prior);

    const userMessage = await this.conversation.append({
      tripId: trip.id,
      role: "user",
      content: request.text,
    });

    const itinerary = await this.currentItinerary(trip.id);
    const known = knownPlaces(itinerary, selected);

    const classified = await this.classify({
      text: request.text,
      hasTrip: true,
      placeIdSelected: selected !== null,
      placeNames: known
        .map((place) => place.facts.name)
        .slice(0, maxKnownPlaceNames),
      recentMessages,
    });

    const outcome = await this.dispatch(
      trip,
      request,
      classified.classification,
      itinerary,
      known,
      selected,
      recentMessages,
    );

    const intent = classified.classification.intent;
    const reply = outcome.reply.slice(0, maxReplyLength);
    const sources = outcome.sources.slice(0, 8);
    const message = await this.conversation.append({
      tripId: trip.id,
      role: "assistant",
      content: reply,
      metadata: { intent, sources },
    });

    return {
      reply,
      intent,
      sources,
      message,
      userMessage,
      provider: this.model.provider,
      modelUsed: classified.modelUsed || outcome.modelUsed,
      clarification: outcome.clarification,
      itineraryUpdated: outcome.itineraryUpdated === true,
    };
  }

  private async currentItinerary(tripId: string): Promise<Itinerary | null> {
    try {
      return await this.getCurrentItinerary.execute(tripId);
    } catch (error) {
      if (error instanceof ItineraryNotFoundError) {
        return null;
      }
      throw error;
    }
  }

  /** Model output is untrusted; on any failure fall back to the rules. */
  private async classify(
    input: Parameters<LanguageModel["classifyIntent"]>[0],
  ): Promise<{ classification: IntentClassification; modelUsed: boolean }> {
    const normalized = {
      ...input,
      recentMessages: input.recentMessages ?? [],
    };
    if (this.model.provider === "mock") {
      return {
        classification: await this.model.classifyIntent(normalized),
        modelUsed: false,
      };
    }

    try {
      const classification = await this.model.classifyIntent(normalized);
      const ruled = classifyIntentByRules(normalized);
      // An explicit add/remove/move wins over a model that calls it a question.
      if (
        ruled.intent === "modify_itinerary" &&
        classification.intent !== "modify_itinerary"
      ) {
        return {
          classification: {
            intent: "modify_itinerary",
            placeNameHint: classification.placeNameHint ?? ruled.placeNameHint,
          },
          modelUsed: false,
        };
      }
      // Deixis («ahí», «ellos», …): rules beat a model that drops the place.
      if (
        isReferentialFollowUp(normalized.text) &&
        ruled.intent === "ask_about_place" &&
        ruled.placeNameHint !== null &&
        (classification.intent !== "ask_about_place" ||
          classification.placeNameHint === null)
      ) {
        return {
          classification: {
            intent: "ask_about_place",
            placeNameHint:
              classification.placeNameHint ?? ruled.placeNameHint,
          },
          modelUsed: false,
        };
      }
      return { classification, modelUsed: true };
    } catch (error) {
      logModelFailure("classification", error);
      return {
        classification: classifyIntentByRules(normalized),
        modelUsed: false,
      };
    }
  }

  private async dispatch(
    trip: Trip,
    request: PostTripMessageRequest,
    classification: IntentClassification,
    itinerary: Itinerary | null,
    known: KnownPlace[],
    selectedPlace: Place | null,
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const selected = selectedPlace ? toResolved(selectedPlace) : null;
    switch (classification.intent) {
      case "ask_about_place":
        return this.askAboutPlace(
          trip,
          request,
          classification.placeNameHint,
          known,
          selected,
          recentMessages,
        );
      case "plan_trip":
        return planTrip(trip, itinerary);
      case "modify_itinerary":
        return this.modifyItineraryTurn(
          trip,
          request.text,
          classification.placeNameHint,
          itinerary,
          selectedPlace,
        );
      case "general_travel_question":
        return this.generalQuestion(trip, request.text, recentMessages);
      case "unknown":
        return {
          reply:
            "No he entendido bien tu mensaje. ¿Quieres saber algo de un lugar concreto (dime su nombre o selecciónalo en el mapa), planificar el itinerario o consultar los datos de tu viaje?",
          sources: [],
          clarification: true,
          modelUsed: false,
        };
    }
  }

  private async modifyItineraryTurn(
    trip: Trip,
    text: string,
    placeNameHint: string | null,
    itinerary: Itinerary | null,
    selectedPlace: Place | null,
  ): Promise<Outcome> {
    const result = await this.modifyItinerary.execute({
      trip,
      itinerary,
      text,
      placeNameHint,
      selectedPlace,
    });
    if (result.kind === "updated") {
      return {
        reply: result.reply,
        sources: [],
        clarification: false,
        modelUsed: false,
        itineraryUpdated: true,
      };
    }
    return {
      reply: result.reply,
      sources: [],
      clarification: result.clarification,
      modelUsed: false,
    };
  }

  private async askAboutPlace(
    trip: Trip,
    request: PostTripMessageRequest,
    hint: string | null,
    known: KnownPlace[],
    selected: ResolvedPlace | null,
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const knownNames = known.map((place) => place.facts.name);
    const pluralHints =
      !selected && isPluralReferentialFollowUp(request.text)
        ? recentPlaceHints(recentMessages, knownNames, 2)
        : [];

    if (pluralHints.length >= 2) {
      return this.askAboutPlaces(
        trip,
        request,
        pluralHints,
        known,
        recentMessages,
      );
    }

    const resolution: PlaceResolution = selected
      ? { kind: "found", place: selected }
      : await this.resolvePlace(trip, hint, known);

    if (resolution.kind === "provider-unavailable") {
      return {
        reply:
          "Ahora mismo no puedo consultar lugares cerca del destino. ¿Puedes seleccionar el lugar en el mapa o intentarlo de nuevo en un rato?",
        sources: [],
        clarification: true,
        modelUsed: false,
      };
    }

    if (resolution.kind === "missing") {
      return {
        reply:
          "¿Sobre qué lugar quieres que te cuente? Dime su nombre exacto o selecciónalo en el mapa. No tengo información de lugares que no conozca.",
        sources: [],
        clarification: true,
        modelUsed: false,
      };
    }

    return this.explainResolvedPlaces(
      trip,
      request,
      [resolution.place],
      recentMessages,
    );
  }

  /** Compare / summarize several places just named in the thread («ellos»). */
  private async askAboutPlaces(
    trip: Trip,
    request: PostTripMessageRequest,
    hints: readonly string[],
    known: KnownPlace[],
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const resolved: ResolvedPlace[] = [];
    for (const name of hints) {
      const resolution = await this.resolvePlace(trip, name, known);
      if (resolution.kind === "found") {
        resolved.push(resolution.place);
      }
    }
    if (resolved.length === 0) {
      return {
        reply:
          "¿Sobre qué lugares quieres que te cuente? Nómbralos o selecciónalos en el mapa.",
        sources: [],
        clarification: true,
        modelUsed: false,
      };
    }
    return this.explainResolvedPlaces(
      trip,
      request,
      resolved,
      recentMessages,
    );
  }

  private async explainResolvedPlaces(
    trip: Trip,
    request: PostTripMessageRequest,
    places: readonly ResolvedPlace[],
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const localityHint = trip.destinationName ?? trip.destinationQuery;
    const sources: AssistantSource[] = [];
    const factBlocks: string[] = [];

    for (const place of places) {
      for (const source of place.sources) {
        if (
          source.url === null ||
          !sources.some((entry) => entry.url === source.url)
        ) {
          sources.push(source);
        }
      }
      const [enrichment, officialSite, websitePage] = await Promise.all([
        this.getPlaceDetails.enrich(place.facts, {
          localityHint: localityHint ?? place.facts.address,
        }),
        this.getPlaceDetails.enrichOfficialSite({
          name: place.facts.name,
          category: place.facts.category,
        }),
        this.getPlaceDetails.enrichWebsite({
          name: place.facts.name,
          website: place.facts.website ?? null,
        }),
      ]);
      if (
        enrichment?.sourceUrl &&
        !sources.some((source) => source.url === enrichment.sourceUrl)
      ) {
        sources.push({
          label: enrichment.sourceLabel,
          url: enrichment.sourceUrl,
        });
      }
      if (officialSite?.sourceUrl) {
        sources.push({
          label: officialSite.sourceLabel,
          url: officialSite.sourceUrl,
        });
      }
      if (websitePage?.sourceUrl) {
        sources.push({
          label: websitePage.sourceLabel,
          url: websitePage.sourceUrl,
        });
      }
      factBlocks.push(
        buildPlaceFacts({
          ...place.facts,
          wikipediaUrl: enrichment?.sourceUrl ?? place.facts.wikipediaUrl,
          wikipediaExtract: enrichment?.extract ?? null,
          officialSiteExtract: officialSite?.extract ?? null,
          officialSiteUrl: officialSite?.sourceUrl ?? null,
          officialSiteLabel: officialSite?.sourceLabel ?? null,
          websitePageExtract: websitePage?.extract ?? null,
          websitePageUrl: websitePage?.sourceUrl ?? null,
          websitePageLabel: websitePage?.sourceLabel ?? null,
        }),
      );
    }

    const placeFacts = factBlocks.join("\n---\n");
    const explainInput = {
      question: request.text,
      placeFacts,
      sources: sources.slice(0, 8),
      recentMessages,
    };
    if (this.model.provider === "mock") {
      return {
        reply: await this.model.explainPlace(explainInput),
        sources: explainInput.sources,
        clarification: false,
        modelUsed: false,
      };
    }

    try {
      const reply = await this.model.explainPlace(explainInput);
      return {
        reply,
        sources: explainInput.sources,
        clarification: false,
        modelUsed: true,
      };
    } catch (error) {
      logModelFailure("place explanation", error);
      return {
        reply: `${summarizePlaceFacts(placeFacts)} ${modelFailedNote}`,
        sources: explainInput.sources,
        clarification: false,
        modelUsed: false,
      };
    }
  }

  private async resolvePlace(
    trip: Trip,
    hint: string | null,
    known: KnownPlace[],
  ): Promise<PlaceResolution> {
    const wanted = hint === null ? "" : normalizeName(hint);
    if (wanted.length < 3) {
      return { kind: "missing" };
    }

    const inItinerary = known.find((place) =>
      namesMatch(normalizeName(place.facts.name), wanted),
    );
    if (inItinerary) {
      try {
        return {
          kind: "found",
          place: toResolved(this.getPlace.execute(inItinerary.id)),
        };
      } catch (error) {
        // The in-memory catalog may have been reset: use the stored snapshot.
        if (!(error instanceof PlaceNotFoundError)) {
          throw error;
        }
        return { kind: "found", place: toResolved(inItinerary.facts) };
      }
    }

    if (trip.destinationLat === null || trip.destinationLon === null) {
      return { kind: "missing" };
    }

    try {
      const found = await this.searchPlaces.execute({
        lat: trip.destinationLat,
        lon: trip.destinationLon,
        radiusMeters: searchRadiusMeters,
        categories: searchCategories,
        limit: searchLimit,
      });
      const match = found.places.find((place) =>
        namesMatch(normalizeName(place.name), wanted),
      );
      return match
        ? { kind: "found", place: toResolved(match) }
        : { kind: "missing" };
    } catch (error) {
      if (error instanceof PlacesRequestError) {
        return { kind: "provider-unavailable" };
      }
      throw error;
    }
  }

  private async generalQuestion(
    trip: Trip,
    travelerText: string,
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const facts = tripFacts(trip);
    if (this.model.provider === "mock") {
      return {
        reply: await this.model.generateReply(
          facts,
          travelerText,
          recentMessages,
        ),
        sources: [],
        clarification: false,
        modelUsed: false,
      };
    }

    try {
      const reply = await this.model.generateReply(
        facts,
        travelerText,
        recentMessages,
      );
      return { reply, sources: [], clarification: false, modelUsed: true };
    } catch (error) {
      logModelFailure("reply", error);
      return {
        reply: `${facts} ${modelFailedNote}`,
        sources: [],
        clarification: false,
        modelUsed: false,
      };
    }
  }
}

function toConversationTurns(
  messages: ReadonlyArray<{ role: string; content: string }>,
): ConversationTurn[] {
  return messages.flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") {
      return [];
    }
    return [{ role: message.role, content: message.content }];
  });
}

function planTrip(trip: Trip, itinerary: Itinerary | null): Outcome {
  const destination = sanitizeFactText(
    trip.destinationName ?? trip.destinationQuery,
    200,
  );
  if (trip.destinationLat === null || trip.destinationLon === null) {
    return {
      reply: `Todavía no he podido localizar «${destination}» en el mapa, así que no puedo planificar. ¿Puedes revisar el destino del viaje (ciudad o dirección más concreta) y crearlo de nuevo?`,
      sources: [],
      clarification: true,
      modelUsed: false,
    };
  }

  if (itinerary) {
    return {
      reply: `Ya tienes un itinerario para ${destination} (revisión ${itinerary.revisionNumber}). ¿Quieres uno nuevo? Pulsa «Generar itinerario»: se crea una revisión nueva y la anterior se conserva. Todavía no lo genero desde el chat.`,
      sources: [],
      clarification: true,
      modelUsed: false,
    };
  }

  return {
    reply: `Para planificar ${destination} pulsa «Generar itinerario»: usaré los ${trip.durationDays} día(s), el ritmo y los intereses del viaje. Todavía no lo genero desde el chat.`,
    sources: [],
    clarification: false,
    modelUsed: false,
  };
}

const paceLabels: Record<Trip["pace"], string> = {
  relaxed: "relajado",
  balanced: "equilibrado",
  intensive: "intenso",
};

function tripFacts(trip: Trip): string {
  const destination = sanitizeFactText(
    trip.destinationName ?? trip.destinationQuery,
    200,
  );
  const interests = trip.interests
    .map((interest) => sanitizeFactText(interest, 80))
    .join(", ");

  return `Tu viaje es a ${destination} durante ${trip.durationDays} día(s), con ritmo ${paceLabels[trip.pace]} e intereses: ${interests}. Con estos datos no puedo recomendar lugares concretos; para eso usa «Generar itinerario».`;
}

function knownPlaces(
  itinerary: Itinerary | null,
  selected: Place | null,
): KnownPlace[] {
  const byId = new Map<string, KnownPlace>();
  if (selected) {
    byId.set(selected.id, { id: selected.id, facts: selected });
  }
  for (const day of itinerary?.days ?? []) {
    for (const stop of day.stops) {
      if (!byId.has(stop.placeId)) {
        byId.set(stop.placeId, {
          id: stop.placeId,
          facts: {
            name: stop.place.name,
            category: stop.place.category,
            address: null,
            tags: [],
            attribution: null,
            sourceUrl: stop.place.sourceUrl,
            website: null,
            wikipediaUrl: null,
          },
        });
      }
    }
  }

  return [...byId.values()];
}

function toResolved(place: PlaceFactsSource): ResolvedPlace {
  return { facts: place, sources: sourcesOf(place) };
}

function sourcesOf(place: PlaceFactsSource): AssistantSource[] {
  const sources: AssistantSource[] = [];
  const attribution = place.attribution
    ? sanitizeFactText(place.attribution, 120)
    : "";
  if (place.sourceUrl) {
    sources.push({
      label: attribution.length > 0 ? attribution : "Fuente del lugar",
      url: place.sourceUrl,
    });
  } else if (attribution.length > 0) {
    sources.push({ label: attribution, url: null });
  }
  if (place.wikipediaUrl) {
    sources.push({ label: "Wikipedia", url: place.wikipediaUrl });
  }

  return sources;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function namesMatch(candidate: string, wanted: string): boolean {
  return (
    candidate === wanted ||
    candidate.includes(wanted) ||
    (candidate.length >= 3 && wanted.includes(candidate))
  );
}

function logModelFailure(stage: string, error: unknown): void {
  const reason =
    error instanceof LanguageModelRequestError ? error.reason : "unavailable";
  console.error(`Language model ${stage} failed: ${reason}`);
}
