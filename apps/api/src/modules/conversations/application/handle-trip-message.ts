import { Inject, Injectable, Optional } from "@nestjs/common";
import type {
  AgentTrace,
  AgentTraceRoute,
  AssistantIntent,
  AssistantSource,
  IntentClassification,
  Itinerary,
  Place,
  PlaceCategory,
  PostTripMessageRequest,
  PostTripMessageResponse,
  Trip,
  TripMessageAction,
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
  prefersGeneralTravelQuestion,
  recentPlaceHints,
} from "../../assistant/intent-rules.js";
import {
  asksClosedHypothetical,
  buildPlaceFacts,
  declaresInsufficiency,
  sanitizeFactText,
  summarizePlaceFacts,
  type PlaceFactsSource,
} from "../../assistant/place-facts.js";
import { LANGUAGE_MODEL } from "../../assistant/reply-to-traveler.js";
import {
  asksHowToChange,
  classifyEditCommitment,
  isApplyConfirmation,
  isDismissConfirmation,
} from "../../assistant/edit-commitment.js";
import { synthesizeFallbackReply } from "../../assistant/synthesize-fallback-reply.js";
import { CompareRouteOrder } from "../../itineraries/application/compare-route-order.js";
import { GetCurrentItinerary } from "../../itineraries/application/get-current-itinerary.js";
import { GetTripContext } from "../../itineraries/application/get-trip-context.js";
import { SearchAlternatives } from "../../itineraries/application/search-alternatives.js";
import { ItineraryNotFoundError } from "../../itineraries/application/itinerary-errors.js";
import { ModifyItinerary } from "../../itineraries/application/modify-itinerary.js";
import { itineraryStopsDigest } from "../../itineraries/application/trip-context.js";
import { GetPlace } from "../../places/application/get-place.js";
import { GetPlaceDetails } from "../../places/application/get-place-details.js";
import { PlaceNotFoundError } from "../../places/application/place-not-found.error.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import { PlacesRequestError } from "../../places/places-provider.js";
import { DefaultTravelKnowledgeRetrieval } from "../../knowledge/application/default-travel-knowledge-retrieval.js";
import { TOPIC_PACK_PROVIDER } from "../../knowledge/knowledge.tokens.js";
import { WIKIPEDIA_PROVIDER } from "../../places/places.tokens.js";
import type { WikipediaProvider } from "../../places/wikipedia-provider.js";
import { GetTrip } from "../../trips/application/get-trip.js";
import type {
  AgentToolContext,
  AgentToolRegistry,
} from "./agent-tools/agent-tool.js";
import {
  agentToolNames,
  createAgentToolRegistry,
} from "./agent-tools/agent-tools.js";
import {
  InMemoryPendingProposalStore,
  type PendingProposalStore,
} from "./agent-tools/pending-proposals.js";

export const PENDING_PROPOSAL_STORE = Symbol("PENDING_PROPOSAL_STORE");
import {
  composeFacts,
  runToolLoop,
  type ModelFailureReason,
  type ToolLoopCall,
  type ToolLoopResult,
} from "./agent-tools/run-tool-loop.js";
import { buildAgentTrace } from "./agent-trace.js";
import {
  CONVERSATION_REPOSITORY,
  type ConversationRepository,
} from "./conversation.repository.js";
import { itineraryPlaceExclusions } from "../../itineraries/domain/place-relevance.js";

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
const analysisTools: ReadonlySet<string> = new Set([
  agentToolNames.evaluateItinerary,
  agentToolNames.calculateDaySchedule,
  agentToolNames.getRoute,
  agentToolNames.proposeChanges,
]);
const maxKnownPlaceNames = 30;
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
  /** True only when the language model wrote the final reply text. */
  modelUsed: boolean;
  /** True when this turn stored a new itinerary revision. */
  itineraryUpdated?: boolean;
  /** Public intent when it differs from the classification (e.g. `unknown` answered with tools). */
  intent?: AssistantIntent;
  /** Why a model call failed during the turn; internal, never sent to the client. */
  modelFailureReason?: ModelFailureReason;
  /** Tool attempts of this turn, for the trace. */
  toolCalls?: ToolLoopCall[];
  /** Trip context fields included in the facts, for the trace. */
  contextFields?: readonly string[];
}

/** Response plus internal diagnostics that are not part of the public contract. */
export interface TripMessageResult {
  response: PostTripMessageResponse;
  modelFailureReason?: ModelFailureReason;
  /** Same trace persisted in the assistant message metadata. */
  trace: AgentTrace;
}

@Injectable()
export class HandleTripMessage {
  private readonly tools: AgentToolRegistry;
  /** Last proposal shown per trip, so an explicit confirmation applies exactly it. */
  private readonly pendingProposals: PendingProposalStore;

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
    @Inject(GetTripContext)
    private readonly getTripContext: GetTripContext,
    @Inject(CompareRouteOrder) compareRouteOrder: CompareRouteOrder,
    @Inject(SearchAlternatives) searchAlternatives: SearchAlternatives,
    @Inject(WIKIPEDIA_PROVIDER) wikipedia: WikipediaProvider,
    @Optional()
    @Inject(DefaultTravelKnowledgeRetrieval)
    knowledgeRetrieval?: DefaultTravelKnowledgeRetrieval | null,
    @Optional()
    @Inject(TOPIC_PACK_PROVIDER)
    topicPackProvider?: "none" | "fixture",
    @Optional()
    @Inject(PENDING_PROPOSAL_STORE)
    pendingProposals?: PendingProposalStore,
  ) {
    this.pendingProposals =
      pendingProposals ?? new InMemoryPendingProposalStore();
    this.tools = createAgentToolRegistry({
      getTripContext,
      searchPlaces,
      getPlace,
      getPlaceDetails,
      wikipedia,
      knowledgeRetrieval: knowledgeRetrieval ?? null,
      topicPackProvider: topicPackProvider ?? "none",
      getCurrentItinerary,
      modifyItinerary,
      compareRouteOrder,
      searchAlternatives,
      pendingProposals: this.pendingProposals,
    });
  }

  async execute(
    tripId: string,
    request: PostTripMessageRequest,
  ): Promise<PostTripMessageResponse> {
    return (await this.executeWithDiagnostics(tripId, request)).response;
  }

  async executeWithDiagnostics(
    tripId: string,
    request: PostTripMessageRequest,
  ): Promise<TripMessageResult> {
    const trip = await this.getTrip.execute(tripId);
    // Load itinerary first so stop snapshots rehydrate the place catalog
    // (ADR-0017) before resolving a selected placeId.
    const itinerary = await this.currentItinerary(trip.id);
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

    const known = knownPlaces(itinerary, selected);

    const classified = await this.classify({
      text: request.text,
      hasTrip: true,
      placeIdSelected: selected !== null,
      placeNames: known
        .map((place) => place.facts.name)
        .slice(0, maxKnownPlaceNames),
      recentMessages,
      itinerarySummary: itineraryStopsDigest(trip, itinerary),
    });

    // Apply / dismiss of a pending proposal is decided from the traveler's
    // text (or UI buttons that send those phrases), never by the model.
    const hasPending = (await this.pendingProposals.get(trip.id)) !== null;
    const confirming = hasPending && isApplyConfirmation(request.text);
    const dismissing = hasPending && isDismissConfirmation(request.text);
    const outcome = confirming
      ? await this.applyPendingProposal(trip, request.text, known)
      : dismissing
        ? await this.dismissPendingProposal(trip.id)
        : await this.dispatch(
            trip,
            request,
            classified.classification,
            itinerary,
            known,
            selected,
            recentMessages,
          );

    // The public intent is the primary goal; tools may answer an `unknown`.
    const intent = outcome.intent ?? classified.classification.intent;
    const reply = outcome.reply.slice(0, maxReplyLength);
    const sources = sanitizeSources(outcome.sources);
    const modelFailureReason =
      outcome.modelFailureReason ?? classified.modelFailureReason;
    const proposalPending =
      (await this.pendingProposals.get(trip.id)) !== null;
    const actions = tripMessageActions({
      proposalPending,
      intent,
      route: routeOf(
        confirming || dismissing,
        classified.classification.intent,
        outcome,
      ),
    });
    const trace = buildAgentTrace({
      route: routeOf(
        confirming || dismissing,
        classified.classification.intent,
        outcome,
      ),
      messageText: request.text,
      classifiedIntent: classified.classification.intent,
      publicIntent: intent,
      placeSelected: selected !== null,
      hasPlaceHint: classified.classification.placeNameHint !== null,
      contextFields: outcome.contextFields ?? [],
      toolCalls: outcome.toolCalls ?? [],
      provider: this.model.provider,
      modelUsed: outcome.modelUsed,
      modelFailureReason,
      clarification: outcome.clarification,
      itineraryUpdated: outcome.itineraryUpdated === true,
      proposalPending,
      reply,
      sources,
    });
    const message = await this.conversation.append({
      tripId: trip.id,
      role: "assistant",
      content: reply,
      metadata: { intent, sources, trace },
    });

    return {
      response: {
        reply,
        intent,
        sources,
        message,
        userMessage,
        provider: this.model.provider,
        // Only the model writing the reply counts; classifying is not enough.
        modelUsed: outcome.modelUsed,
        clarification: outcome.clarification,
        itineraryUpdated: outcome.itineraryUpdated === true,
        proposalPending,
        actions,
      },
      ...(modelFailureReason ? { modelFailureReason } : {}),
      trace,
    };
  }

  /** Clears a pending proposal without touching the itinerary. */
  private async dismissPendingProposal(tripId: string): Promise<Outcome> {
    await this.pendingProposals.clear(tripId);
    return {
      reply:
        "He descartado la propuesta. El itinerario no ha cambiado. Si quieres otro ajuste, dímelo.",
      sources: [],
      clarification: false,
      modelUsed: false,
      intent: "modify_itinerary",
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
  ): Promise<{
    classification: IntentClassification;
    modelFailureReason?: ModelFailureReason;
  }> {
    const normalized = {
      ...input,
      recentMessages: input.recentMessages ?? [],
    };
    if (this.model.provider === "mock") {
      return { classification: await this.model.classifyIntent(normalized) };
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
        };
      }
      // Conditional advice («¿qué me recomendarías?») must not become a write.
      if (
        asksHowToChange(normalized.text) &&
        ruled.intent === "general_travel_question" &&
        classification.intent === "modify_itinerary"
      ) {
        return {
          classification: {
            intent: "general_travel_question",
            placeNameHint: null,
          },
        };
      }
      // Thematic / ranking / offbeat recommendations are trip questions, not a
      // single place guide (Q6/Q9/Q10/Q17) nor a plan_trip redirect (live Q6).
      if (
        prefersGeneralTravelQuestion(normalized.text) &&
        ruled.intent === "general_travel_question" &&
        (classification.intent === "ask_about_place" ||
          classification.intent === "plan_trip")
      ) {
        return {
          classification: {
            intent: "general_travel_question",
            placeNameHint: null,
          },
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
            placeNameHint: classification.placeNameHint ?? ruled.placeNameHint,
          },
        };
      }
      return { classification };
    } catch (error) {
      const modelFailureReason = logModelFailure("classification", error);
      return {
        classification: classifyIntentByRules(normalized),
        modelFailureReason,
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
        return this.generalQuestion(
          trip,
          itinerary,
          known,
          request.text,
          recentMessages,
        );
      case "unknown":
        return this.unknownTurn(
          trip,
          itinerary,
          known,
          request.text,
          recentMessages,
        );
    }
  }

  /**
   * `unknown` is no longer a dead end when there is a trip: informational
   * tools get a chance first. The fixed clarification remains only when the
   * planner chose no tool at all.
   */
  private async unknownTurn(
    trip: Trip,
    itinerary: Itinerary | null,
    known: KnownPlace[],
    travelerText: string,
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const loop = await this.runTools(
      trip,
      itinerary,
      known,
      travelerText,
      recentMessages,
      false,
    );
    if (loop.results.length === 0) {
      return {
        reply: unknownReply,
        sources: [],
        clarification: true,
        modelUsed: false,
        toolCalls: loop.calls,
        ...(loop.modelFailureReason
          ? { modelFailureReason: loop.modelFailureReason }
          : {}),
      };
    }

    if (!loop.results.some((result) => result.ok && !result.empty)) {
      return {
        reply: `No dispongo de información suficiente sobre eso con las fuentes disponibles para tu viaje a ${destinationLabel(trip)}. Puedo ayudarte con un lugar concreto (dime su nombre o selecciónalo en el mapa), con tu itinerario o con los datos del viaje.`,
        sources: [],
        clarification: true,
        modelUsed: false,
        intent: "general_travel_question",
        toolCalls: loop.calls,
        ...(loop.modelFailureReason
          ? { modelFailureReason: loop.modelFailureReason }
          : {}),
      };
    }

    const facts = composeFacts(null, loop.results, { skipTripContext: false });
    const answered = await this.replyFromFacts(
      facts,
      travelerText,
      recentMessages,
    );
    return {
      ...answered,
      sources: loop.sources,
      clarification: false,
      intent: "general_travel_question",
      toolCalls: loop.calls,
      modelFailureReason:
        answered.modelFailureReason ?? loop.modelFailureReason,
    };
  }

  /** Runs the bounded tool loop for this turn (empty for models without tools). */
  private async runTools(
    trip: Trip,
    itinerary: Itinerary | null,
    known: KnownPlace[],
    travelerText: string,
    recentMessages: readonly ConversationTurn[],
    contextProvided: boolean,
  ): Promise<ToolLoopResult> {
    const exclusions = itineraryPlaceExclusions(
      (itinerary?.days ?? []).flatMap((day) =>
        day.stops.map((stop) => ({
          placeId: stop.placeId,
          name: stop.place.name,
        })),
      ),
    );
    const context: AgentToolContext = {
      trip,
      question: travelerText,
      knownPlaceIds: new Set(known.map((place) => place.id)),
      itineraryStopIds: exclusions.ids,
      itineraryStopNames: exclusions.names,
      // Writes need an explicit confirmation, handled before the tool loop.
      writeAuthorized: false,
      effects: { itineraryUpdated: false },
    };
    const loop = await runToolLoop({
      model: this.model,
      registry: this.tools,
      context,
      recentMessages,
      contextProvided,
      hasItinerary:
        itinerary !== null &&
        itinerary.days.some((day) => day.stops.length > 0),
      knownPlaces: known.map((place) => ({
        id: place.id,
        name: place.facts.name,
      })),
    });
    if (loop.modelFailureReason && this.model.provider !== "mock") {
      console.error(
        `Language model tool planning failed: ${loop.modelFailureReason}`,
      );
    }
    return loop;
  }

  /** Writes the reply from facts; a failing remote model degrades to the facts. */
  private async replyFromFacts(
    facts: string,
    travelerText: string,
    recentMessages: readonly ConversationTurn[],
  ): Promise<{
    reply: string;
    modelUsed: boolean;
    modelFailureReason?: ModelFailureReason;
  }> {
    if (this.model.provider === "mock") {
      return {
        reply: await this.model.generateReply(
          facts,
          travelerText,
          recentMessages,
        ),
        modelUsed: false,
      };
    }

    try {
      const reply = await this.model.generateReply(
        facts,
        travelerText,
        recentMessages,
      );
      // If the model shrugs while tools already returned trip/search facts,
      // prefer the deterministic synthesis (Q6/Q9/Q17 recommendation lists).
      if (
        declaresInsufficiency(reply) &&
        /Lugares cercanos a |Tema «|Tu viaje es a |Extracto de Wikipedia:/.test(
          facts,
        )
      ) {
        return {
          reply: synthesizeFallbackReply(facts, travelerText),
          modelUsed: false,
        };
      }
      return { reply, modelUsed: true };
    } catch (error) {
      return {
        reply: synthesizeFallbackReply(facts, travelerText),
        modelUsed: false,
        modelFailureReason: logModelFailure("reply", error),
      };
    }
  }

  /**
   * Explicit instructions are applied; advice and hypotheses («¿cómo
   * modificarías…?») are only proposed and wait for a confirmation. A
   * replacement is a single atomic revision, never just its removal.
   */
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
      mode: classifyEditCommitment(text),
    });
    if (result.kind === "updated") {
      await this.pendingProposals.clear(trip.id);
      return {
        reply: result.reply,
        sources: [],
        clarification: false,
        modelUsed: false,
        itineraryUpdated: true,
      };
    }
    if (result.kind === "proposed") {
      await this.pendingProposals.set(trip.id, {
        change: result.proposal.prepared,
        baseRevision: result.proposal.baseRevision,
      });
      return {
        reply: result.reply,
        sources: [],
        clarification: false,
        modelUsed: false,
      };
    }
    return {
      reply: result.reply,
      sources: [],
      clarification: result.clarification,
      modelUsed: false,
    };
  }

  /**
   * Runs `apply_itinerary_changes` with write authorization granted because
   * the traveler's own message confirmed the pending proposal.
   */
  private async applyPendingProposal(
    trip: Trip,
    travelerText: string,
    known: KnownPlace[],
  ): Promise<Outcome> {
    const effects = { itineraryUpdated: false };
    const result = await this.tools.run(
      agentToolNames.applyChanges,
      { confirm: true },
      {
        trip,
        question: travelerText,
        knownPlaceIds: new Set(known.map((place) => place.id)),
        itineraryStopIds: new Set(),
        itineraryStopNames: new Set(),
        writeAuthorized: true,
        effects,
      },
    );
    return {
      reply: result.summary,
      sources: [],
      clarification: !effects.itineraryUpdated,
      modelUsed: false,
      intent: "modify_itinerary",
      itineraryUpdated: effects.itineraryUpdated,
      toolCalls: [
        {
          tool: agentToolNames.applyChanges,
          arguments: { confirm: true },
          result,
        },
      ],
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
    return this.explainResolvedPlaces(trip, request, resolved, recentMessages);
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
        pushSafeSource(sources, source.label, source.url);
      }
      let enrichment: Awaited<ReturnType<GetPlaceDetails["enrich"]>> = null;
      let officialSite: Awaited<
        ReturnType<GetPlaceDetails["enrichOfficialSite"]>
      > = null;
      let websitePage: Awaited<ReturnType<GetPlaceDetails["enrichWebsite"]>> =
        null;
      let wikidata: Awaited<ReturnType<GetPlaceDetails["enrichWikidata"]>> =
        null;
      let openingHours: Awaited<
        ReturnType<GetPlaceDetails["enrichOpeningHours"]>
      > = null;
      try {
        enrichment = await this.getPlaceDetails.enrich(place.facts, {
          localityHint: localityHint ?? place.facts.address,
          question: request.text,
        });
        [officialSite, websitePage, wikidata, openingHours] = await Promise.all([
          this.getPlaceDetails.enrichOfficialSite({
            name: place.facts.name,
            category: place.facts.category,
          }),
          this.getPlaceDetails.enrichWebsite({
            name: place.facts.name,
            website: place.facts.website ?? null,
          }),
          this.getPlaceDetails.enrichWikidata(place.facts, {
            localityHint: localityHint ?? place.facts.address,
            wikipediaUrl: enrichment?.sourceUrl ?? place.facts.wikipediaUrl,
          }),
          this.getPlaceDetails.enrichOpeningHours({
            name: place.facts.name,
            provider: place.facts.provider ?? "mock",
            providerPlaceId: place.facts.providerPlaceId ?? "",
          }),
        ]);
      } catch {
        // Enrichment is optional: OSM facts alone still answer the traveler.
      }
      if (enrichment?.sourceUrl && enrichment.extract) {
        pushSafeSource(sources, enrichment.sourceLabel, enrichment.sourceUrl);
      }
      if (officialSite?.sourceUrl && officialSite.extract) {
        pushSafeSource(
          sources,
          officialSite.sourceLabel,
          officialSite.sourceUrl,
        );
      }
      if (websitePage?.sourceUrl && websitePage.extract) {
        pushSafeSource(sources, websitePage.sourceLabel, websitePage.sourceUrl);
      }
      if (wikidata?.sourceUrl && wikidata.extract) {
        pushSafeSource(sources, wikidata.sourceLabel, wikidata.sourceUrl);
      }
      if (openingHours?.sourceUrl && openingHours.weekdayText.length > 0) {
        pushSafeSource(
          sources,
          openingHours.sourceLabel,
          openingHours.sourceUrl,
        );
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
          wikidataExtract: wikidata?.extract ?? null,
          wikidataUrl: wikidata?.sourceUrl ?? null,
          wikidataLabel: wikidata?.sourceLabel ?? null,
          openingHoursText:
            openingHours !== null && openingHours.weekdayText.length > 0
              ? openingHours.weekdayText.join("; ")
              : null,
          openingHoursSourceLabel: openingHours?.sourceLabel ?? null,
          openingHoursSourceUrl: openingHours?.sourceUrl ?? null,
          openingHoursOpenNow: openingHours?.openNow ?? null,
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
    const deterministic = summarizePlaceFacts(placeFacts, {
      question: request.text,
    });
    let outcome: Outcome;
    if (this.model.provider === "mock") {
      outcome = {
        reply: await this.model.explainPlace(explainInput),
        sources: explainInput.sources,
        clarification: false,
        modelUsed: false,
      };
    } else {
      try {
        const reply = await this.model.explainPlace(explainInput);
        if (declaresInsufficiency(reply)) {
          // Prefer the grounded place summary when Wikipedia/web extracts exist;
          // do not replace them with the encyclopedia "no source" refusal.
          outcome = {
            reply:
              /Extracto de (?:Wikipedia|la web del lugar|sitio oficial):/.test(
                placeFacts,
              )
                ? deterministic
                : synthesizeFallbackReply(placeFacts, request.text),
            sources: explainInput.sources,
            clarification: false,
            modelUsed: false,
          };
        } else {
          // A reply identical to the deterministic summary means the provider fell
          // back (ungrounded model text): the model did not write the answer.
          outcome = {
            reply,
            sources: explainInput.sources,
            clarification: false,
            modelUsed: reply !== deterministic,
          };
        }
      } catch (error) {
        const modelFailureReason = logModelFailure("place explanation", error);
        outcome = {
          reply: /Extracto de (?:Wikipedia|la web del lugar|sitio oficial):/.test(
            placeFacts,
          )
            ? deterministic
            : synthesizeFallbackReply(placeFacts, request.text),
          sources: explainInput.sources,
          clarification: false,
          modelUsed: false,
          modelFailureReason,
        };
      }
    }

    return this.attachClosedHypotheticalAlternatives(trip, request, outcome);
  }

  /**
   * Q20: after the place guide, run `search_alternatives` so the reply lists
   * real candidates (never applied). No-op when the ask is not a closed hypo.
   */
  private async attachClosedHypotheticalAlternatives(
    trip: Trip,
    request: PostTripMessageRequest,
    outcome: Outcome,
  ): Promise<Outcome> {
    if (!asksClosedHypothetical(request.text)) {
      return outcome;
    }

    const itinerary = await this.currentItinerary(trip.id);
    const exclusions = itineraryPlaceExclusions(
      (itinerary?.days ?? []).flatMap((day) =>
        day.stops.map((stop) => ({
          placeId: stop.placeId,
          name: stop.place.name,
        })),
      ),
    );
    const toolArguments = { indoor: true, limit: 5 } as const;
    const context: AgentToolContext = {
      trip,
      question: request.text,
      knownPlaceIds: new Set(exclusions.ids),
      itineraryStopIds: exclusions.ids,
      itineraryStopNames: exclusions.names,
      writeAuthorized: false,
      effects: { itineraryUpdated: false },
    };
    const result = await this.tools.run(
      agentToolNames.searchAlternatives,
      toolArguments,
      context,
    );
    const toolCalls: ToolLoopCall[] = [
      ...(outcome.toolCalls ?? []),
      {
        tool: agentToolNames.searchAlternatives,
        arguments: toolArguments,
        result,
      },
    ];
    if (!result.ok || result.empty) {
      return { ...outcome, toolCalls };
    }
    return {
      ...outcome,
      reply: `${outcome.reply} ${result.summary}`.trim(),
      toolCalls,
    };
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
      // Any other search failure is treated as unavailable: never 500 here.
      console.error(
        `Place search failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
      return { kind: "provider-unavailable" };
    }
  }

  /**
   * Trip questions start from the compact trip + itinerary projection (stops,
   * days, durations, walking segments) and may add informational tool results.
   */
  private async generalQuestion(
    trip: Trip,
    itinerary: Itinerary | null,
    known: KnownPlace[],
    travelerText: string,
    recentMessages: readonly ConversationTurn[],
  ): Promise<Outcome> {
    const context = this.getTripContext.project(trip, itinerary);
    const loop = await this.runTools(
      trip,
      itinerary,
      known,
      travelerText,
      recentMessages,
      true,
    );
    // Analysis tools (evaluation, schedule, route, proposal) and encyclopedia
    // topics carry their own answer; the generic context would only crowd them.
    const analysed = loop.results.some(
      (result) => result.ok && analysisTools.has(result.tool),
    );
    const topical = loop.results.some(
      (result) =>
        result.ok &&
        !result.empty &&
        result.tool === agentToolNames.searchTopic,
    );
    const topicAttempted = loop.calls.some(
      (call) => call.tool === agentToolNames.searchTopic,
    );
    // Q5/Q7: never answer an encyclopedia ask with a bare itinerary dump.
    const encyclopediaAsk = isEncyclopediaAsk(travelerText);
    if (encyclopediaAsk && !topical && !analysed) {
      const placeHits = loop.results.some(
        (result) =>
          result.ok &&
          !result.empty &&
          (result.tool === agentToolNames.searchPlaces ||
            result.tool === agentToolNames.getPlaceDetails),
      );
      if (!placeHits) {
        return {
          reply: topicAttempted
            ? "No he podido recuperar un extracto verificado sobre ese tema (Wikipedia u otra fuente enciclopédica) para tu destino. No invento el detalle histórico; dime un lugar concreto o pregunta por tu itinerario."
            : "Para ese tema necesito una fuente enciclopédica verificada y no la tengo disponible ahora. No invento el detalle; puedo hablar de un lugar de tu itinerario si lo nombras.",
          sources: [],
          clarification: false,
          modelUsed: false,
          toolCalls: loop.calls,
          modelFailureReason: loop.modelFailureReason,
        };
      }
    }
    // Never prepend the full trip dump when other tools already answered
    // (places, alternatives, schedule, …). Bare get_trip_context still uses
    // the projection via `context.text` when it is the only useful result.
    const hasOtherFacts = loop.results.some(
      (result) =>
        result.ok &&
        !result.empty &&
        result.tool !== agentToolNames.getTripContext,
    );
    const omitTripContext =
      analysed ||
      topical ||
      hasOtherFacts ||
      (encyclopediaAsk && !topical);
    const facts = composeFacts(
      omitTripContext ? null : context.text,
      loop.results,
      { skipTripContext: true },
    );
    const answered = await this.replyFromFacts(
      facts,
      travelerText,
      recentMessages,
    );
    return {
      ...answered,
      sources: sanitizeSources(loop.sources),
      clarification: false,
      toolCalls: loop.calls,
      ...(omitTripContext ? {} : { contextFields: context.fields }),
      modelFailureReason:
        answered.modelFailureReason ?? loop.modelFailureReason,
    };
  }
}

function isEncyclopediaAsk(text: string): boolean {
  return /acontecimiento|periodo|sengoku|historia de|diferencias? entre|budis|sinto|origen|caracter[ií]sticas?|platos? tradicionales|que es el/i.test(
    text,
  );
}

/** Drops invalid labels/URLs so metadata Zod never rejects the assistant turn. */
function pushSafeSource(
  sources: AssistantSource[],
  label: string | null | undefined,
  url: string | null | undefined,
): void {
  const safeLabel = sanitizeFactText(label ?? "", 120) || "Fuente";
  if (url !== null && url !== undefined && url.length > 0) {
    try {
      // Reject non-absolute URLs before they reach the contracts schema.
      new URL(url);
    } catch {
      return;
    }
    if (sources.some((entry) => entry.url === url)) {
      return;
    }
    sources.push({ label: safeLabel, url });
    return;
  }
  if (
    !sources.some((entry) => entry.label === safeLabel && entry.url === null)
  ) {
    sources.push({ label: safeLabel, url: null });
  }
}

function sanitizeSources(
  sources: readonly AssistantSource[],
): AssistantSource[] {
  const out: AssistantSource[] = [];
  for (const source of sources) {
    pushSafeSource(out, source.label, source.url);
  }
  return out.slice(0, 8);
}

/** Which orchestrator path answered; derived from the classification and outcome. */
function routeOf(
  confirming: boolean,
  classified: AssistantIntent,
  outcome: Outcome,
): AgentTraceRoute {
  if (confirming) {
    return "apply_confirmation";
  }
  switch (classified) {
    case "ask_about_place":
      return "place_guide";
    case "plan_trip":
      return "plan_redirect";
    case "modify_itinerary":
      return "itinerary_edit";
    case "general_travel_question":
      return "trip_question";
    case "unknown":
      return outcome.intent === "general_travel_question"
        ? "trip_question"
        : "clarification";
  }
}

const unknownReply =
  "No he entendido bien tu mensaje. ¿Quieres saber algo de un lugar concreto (dime su nombre o selecciónalo en el mapa), planificar el itinerario o consultar los datos de tu viaje?";

function destinationLabel(trip: Trip): string {
  return sanitizeFactText(trip.destinationName ?? trip.destinationQuery, 200);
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
      reply: `Ya tienes un itinerario para ${destination} (revisión ${itinerary.revisionNumber}). ¿Quieres uno nuevo? Usa el botón «Generar itinerario» debajo (o el del panel): se crea una revisión nueva y la anterior se conserva. Todavía no lo regenero solo con el chat.`,
      sources: [],
      clarification: true,
      modelUsed: false,
    };
  }

  return {
    reply: `Para planificar ${destination} usa el botón «Generar itinerario» debajo: usaré los ${trip.durationDays} día(s), el ritmo y los intereses del viaje. Todavía no lo genero solo con el chat.`,
    sources: [],
    clarification: false,
    modelUsed: false,
  };
}

function tripMessageActions(input: {
  proposalPending: boolean;
  intent: AssistantIntent;
  route: AgentTraceRoute;
}): TripMessageAction[] {
  const actions: TripMessageAction[] = [];
  if (input.proposalPending) {
    actions.push("apply_proposal", "dismiss_proposal");
  }
  if (input.route === "plan_redirect" || input.intent === "plan_trip") {
    actions.push("generate_itinerary");
  }
  return actions;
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
            address: stop.place.address,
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

function logModelFailure(stage: string, error: unknown): ModelFailureReason {
  const reason: ModelFailureReason =
    error instanceof LanguageModelRequestError ? error.reason : "unavailable";
  console.error(`Language model ${stage} failed: ${reason}`);
  return reason;
}
