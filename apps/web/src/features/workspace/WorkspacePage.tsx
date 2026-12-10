import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  tripIdSchema,
  type EditItineraryRequest,
  type ListTripMessagesResponse,
  type MessageFeedbackRating,
  type Place,
  type TravelMode,
  type TripMessageAction,
} from "@travelmind/contracts";
import { useAppConfig } from "../app-config/use-app-config.js";
import {
  useCurrentItinerary,
  currentItineraryKey,
} from "../itinerary/use-current-itinerary.js";
import { useEditItinerary } from "../itinerary/use-edit-itinerary.js";
import { useGenerateItinerary } from "../itinerary/use-generate-itinerary.js";
import { TripApiError } from "../trips/trip-api.js";
import { useCreateTrip } from "../trips/use-create-trip.js";
import { useTrip } from "../trips/use-trip.js";
import { askAboutPlaceText } from "../places/place-selection.js";
import { useTripPlaces } from "../places/use-trip-places.js";
import { emptyDraft, type TripDraft } from "./travel-conversation.js";
import { toTripLoadView } from "./workspace-view.js";
import { askAssistant } from "./assistant-api.js";
import {
  postMessageFeedback,
  postTripMessage,
} from "./trip-message-api.js";
import { tripMessagesKey, useTripMessages } from "./use-trip-messages.js";
import type { AssistantSource } from "@travelmind/contracts";
import { MapRouteToolbar } from "./MapRouteToolbar.js";
import { ChatPanel, SearchPanel, type ChatMessage } from "./WorkspaceChat.js";
import { ItineraryPanel } from "./WorkspaceItinerary.js";
import { MapPanel } from "./WorkspaceMap.js";

type WorkspaceTab = "map" | "assistant";
type AssistantTool = "chat" | "search";

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

const welcome =
  "Dime la ciudad o la dirección y los días. Puedo guardar el viaje. No invento lugares ni rutas.";

function messagesFromHistory(
  history:
    | {
        role: string;
        id: string;
        content: string;
        metadata: {
          sources?: AssistantSource[];
          intent?: string;
          feedback?: MessageFeedbackRating;
          trace?: { proposalPending?: boolean };
        };
      }[]
    | undefined,
): ChatMessage[] {
  if (!history) {
    return [{ id: "welcome", role: "assistant", text: welcome }];
  }
  const hydrated: ChatMessage[] = history.flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") {
      return [];
    }
    const entry: ChatMessage = {
      id: message.id,
      role: message.role,
      text: message.content,
      ...(message.metadata.sources && message.metadata.sources.length > 0
        ? { sources: message.metadata.sources }
        : {}),
      ...(message.role === "assistant"
        ? {
            rateable: true,
            ...(message.metadata.feedback
              ? { feedback: message.metadata.feedback }
              : {}),
          }
        : {}),
    };
    return [entry];
  });
  if (hydrated.length === 0) {
    return [{ id: "welcome", role: "assistant", text: welcome }];
  }

  // Restore Apply/Dismiss on the last assistant turn if a proposal is still
  // pending (survives refresh when the API rehydrated it from Postgres).
  const lastAssistantIndex = [...hydrated]
    .map((message, index) => ({ message, index }))
    .reverse()
    .find(({ message }) => message.role === "assistant")?.index;
  if (lastAssistantIndex !== undefined) {
    const source = history.find(
      (entry) => entry.id === hydrated[lastAssistantIndex]?.id,
    );
    if (source?.metadata.trace?.proposalPending === true) {
      const current = hydrated[lastAssistantIndex]!;
      hydrated[lastAssistantIndex] = {
        ...current,
        actions: ["apply_proposal", "dismiss_proposal"],
      };
    } else if (source?.metadata.intent === "plan_trip") {
      const current = hydrated[lastAssistantIndex]!;
      hydrated[lastAssistantIndex] = {
        ...current,
        actions: ["generate_itinerary"],
      };
    }
  }

  return hydrated;
}

export function WorkspacePage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const trip = useTrip(tripId);
  const tripIdIsValid = tripIdSchema.safeParse(tripId).success;
  const tripLoad = toTripLoadView({
    tripId,
    tripIdIsValid,
    isLoading: trip.isLoading,
    isError: trip.isError,
  });
  const createTrip = useCreateTrip();
  const itinerary = useCurrentItinerary(trip.data ? tripId : undefined);
  const tripPlaces = useTripPlaces(trip.data);
  const generateItinerary = useGenerateItinerary();
  const editItinerary = useEditItinerary();
  const tripMessages = useTripMessages(trip.data?.id);
  const queryClient = useQueryClient();
  const appConfig = useAppConfig();
  const demoReadOnly = appConfig.data?.demoReadOnly === true;
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("assistant");
  const [assistantTool, setAssistantTool] = useState<AssistantTool>("chat");
  const [draft, setDraft] = useState<TripDraft>(emptyDraft);
  const [liveChat, setLiveChat] = useState<{
    historyRevision: number;
    extras: ChatMessage[];
  }>({ historyRevision: 0, extras: [] });
  const [chatText, setChatText] = useState("");
  const [searchText, setSearchText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  const [feedbackBusyId, setFeedbackBusyId] = useState<string | null>(null);
  const pendingAbort = useRef<AbortController | null>(null);
  const historyRevision = tripMessages.dataUpdatedAt;
  const baseMessages = useMemo(
    () => messagesFromHistory(tripMessages.data?.messages),
    [tripMessages.data?.messages],
  );
  const messages =
    liveChat.historyRevision === historyRevision
      ? [...baseMessages, ...liveChat.extras]
      : baseMessages;
  const [itineraryChange, setItineraryChange] = useState<{
    tripId: string;
  } | null>(null);
  // La selección pertenece a un viaje: al cambiar de viaje deja de mostrarse.
  const [selection, setSelection] = useState<{
    tripId: string;
    place: Place;
  } | null>(null);
  const [dayModeSelection, setDayModeSelection] = useState<{
    itineraryKey: string;
    dayNumber: number | null;
    travelMode: TravelMode;
  }>({ itineraryKey: "none", dayNumber: null, travelMode: "walking" });
  const currentTripId = trip.data?.id;
  const itineraryChanged =
    itineraryChange !== null && itineraryChange.tripId === currentTripId;
  const selectedPlace =
    selection !== null && selection.tripId === currentTripId
      ? selection.place
      : null;
  const currentItinerary = itinerary.data ?? null;
  const itineraryKey = currentItinerary
    ? `${currentItinerary.id}:${currentItinerary.revisionNumber}`
    : "none";
  const selectionForItinerary =
    dayModeSelection.itineraryKey === itineraryKey
      ? dayModeSelection
      : {
          itineraryKey,
          dayNumber: currentItinerary?.days[0]?.dayNumber ?? null,
          travelMode: "walking" as const,
        };
  const selectedDayNumber = selectionForItinerary.dayNumber;
  const travelMode = selectionForItinerary.travelMode;

  function setSelectedDayNumber(dayNumber: number): void {
    setDayModeSelection({
      itineraryKey,
      dayNumber,
      travelMode: selectionForItinerary.travelMode,
    });
  }

  function setTravelMode(mode: TravelMode): void {
    setDayModeSelection({
      itineraryKey,
      dayNumber: selectionForItinerary.dayNumber,
      travelMode: mode,
    });
  }

  function cancelPending(): void {
    pendingAbort.current?.abort();
    pendingAbort.current = null;
    setReplying(false);
    if (generateItinerary.isPending) {
      generateItinerary.reset();
    }
  }

  function beginAbortSignal(): AbortSignal {
    pendingAbort.current?.abort();
    const controller = new AbortController();
    pendingAbort.current = controller;
    return controller.signal;
  }

  function setSelectedPlace(place: Place | null): void {
    setSelection(
      place !== null && currentTripId !== undefined
        ? { tripId: currentTripId, place }
        : null,
    );
  }

  function push(
    role: ChatMessage["role"],
    text: string,
    sources?: AssistantSource[],
    actions?: TripMessageAction[],
    id?: string,
    rateable?: boolean,
  ): void {
    const next: ChatMessage = {
      id: id ?? crypto.randomUUID(),
      role,
      text,
      ...(sources && sources.length > 0 ? { sources } : {}),
      ...(actions && actions.length > 0 ? { actions } : {}),
      ...(role === "assistant" && rateable ? { rateable: true } : {}),
    };
    setLiveChat((current) => {
      const prior =
        current.historyRevision === historyRevision ? current.extras : [];
      // Proposal buttons only make sense on the latest pending turn.
      const cleared =
        role === "assistant"
          ? prior.map((message) => {
              if (!message.actions?.length) {
                return message;
              }
              const kept = message.actions.filter(
                (action) => action === "generate_itinerary",
              );
              if (kept.length === message.actions.length) {
                return message;
              }
              const { actions: _removed, ...rest } = message;
              return kept.length > 0 ? { ...rest, actions: kept } : rest;
            })
          : prior;
      return {
        historyRevision,
        extras: [...cleared, next],
      };
    });
  }

  function runGenerateFromChat(): void {
    if (!trip.data || demoReadOnly || generateItinerary.isPending) {
      return;
    }
    setWorkspaceTab("assistant");
    setAssistantTool("chat");
    const signal = beginAbortSignal();
    generateItinerary.mutate({
      tripId: trip.data.id,
      signal,
    });
  }

  function handleChatAction(
    action: TripMessageAction,
    messageId: string,
  ): void {
    if (demoReadOnly || replying) {
      return;
    }
    if (action === "generate_itinerary") {
      // Drop the CTA on this message once used.
      setLiveChat((current) => ({
        historyRevision:
          current.historyRevision === historyRevision
            ? current.historyRevision
            : historyRevision,
        extras: (
          current.historyRevision === historyRevision ? current.extras : []
        ).map((message) => {
          if (message.id !== messageId || !message.actions?.length) {
            return message;
          }
          const kept = message.actions.filter(
            (entry) => entry !== "generate_itinerary",
          );
          const { actions: _removed, ...rest } = message;
          return kept.length > 0 ? { ...rest, actions: kept } : rest;
        }),
      }));
      runGenerateFromChat();
      return;
    }
    if (action === "apply_proposal") {
      void send("aplica los cambios");
      return;
    }
    if (action === "dismiss_proposal") {
      void send("descarta la propuesta");
    }
  }

  async function handleFeedback(
    messageId: string,
    rating: MessageFeedbackRating,
  ): Promise<void> {
    if (!trip.data || demoReadOnly || feedbackBusyId !== null) {
      return;
    }
    setFeedbackBusyId(messageId);
    setNotice(null);
    try {
      await postMessageFeedback(trip.data.id, messageId, rating);
      setLiveChat((current) => ({
        historyRevision:
          current.historyRevision === historyRevision
            ? current.historyRevision
            : historyRevision,
        extras: (
          current.historyRevision === historyRevision ? current.extras : []
        ).map((message) =>
          message.id === messageId ? { ...message, feedback: rating } : message,
        ),
      }));
      queryClient.setQueryData(
        tripMessagesKey(trip.data.id),
        (current: ListTripMessagesResponse | undefined) => {
          if (!current) {
            return current;
          }
          return {
            ...current,
            messages: current.messages.map((message) =>
              message.id === messageId
                ? {
                    ...message,
                    metadata: { ...message.metadata, feedback: rating },
                  }
                : message,
            ),
          };
        },
      );
      await queryClient.invalidateQueries({
        queryKey: tripMessagesKey(trip.data.id),
      });
    } catch (error) {
      const message =
        error instanceof TripApiError
          ? "No se ha podido guardar la valoración."
          : "No se ha podido contactar con la API.";
      setNotice(message);
    } finally {
      setFeedbackBusyId(null);
    }
  }

  function resetConversation(): void {
    setSelectedPlace(null);
    setDraft(emptyDraft);
    setNotice(null);
    setWorkspaceTab("assistant");
    setAssistantTool("chat");
    setLiveChat({ historyRevision, extras: [] });
    void navigate("/trips/new");
  }

  async function send(text: string, placeId?: string): Promise<void> {
    const trimmed = text.trim();
    if (
      trimmed.length === 0 ||
      createTrip.isPending ||
      replying ||
      demoReadOnly
    ) {
      return;
    }

    push("user", trimmed);
    setChatText("");
    setSearchText("");
    setWorkspaceTab("assistant");
    setAssistantTool("chat");
    setNotice(null);
    setReplying(true);
    const signal = beginAbortSignal();

    try {
      if (trip.data) {
        if (
          placeId === undefined &&
          /^(nuevo viaje|otro viaje|empezar de nuevo)\b/i.test(trimmed)
        ) {
          resetConversation();
          return;
        }
        const turn = await postTripMessage(
          trip.data.id,
          {
            text: trimmed,
            ...(placeId === undefined ? {} : { placeId }),
          },
          { signal },
        );
        push(
          "assistant",
          turn.reply,
          turn.sources,
          turn.actions,
          turn.message.id,
          true,
        );
        await queryClient.invalidateQueries({
          queryKey: tripMessagesKey(trip.data.id),
        });
        if (turn.itineraryUpdated) {
          setItineraryChange({ tripId: trip.data.id });
          await queryClient.invalidateQueries({
            queryKey: currentItineraryKey(trip.data.id),
          });
        }
        return;
      }

      const turn = await askAssistant(
        { text: trimmed, draft, trip: null },
        { signal },
      );
      if (turn.reset) {
        resetConversation();
        return;
      }

      setDraft(turn.draft);
      push("assistant", turn.reply);
      if (!turn.createTrip) {
        return;
      }

      createTrip.mutate(turn.createTrip, {
        onSuccess: (created) => {
          push(
            "assistant",
            "Viaje guardado. Ya puedes generar el itinerario o preguntarme por un lugar del plan.",
          );
          setDraft(emptyDraft);
          void navigate(`/trips/${created.id}`);
        },
        onError: (error: unknown) => {
          const message =
            error instanceof TripApiError
              ? "No se ha podido guardar el viaje."
              : "No se ha podido contactar con la API.";
          push("assistant", message);
          setNotice(message);
        },
      });
    } catch (error) {
      if (isAbortError(error)) {
        push("assistant", "Petición cancelada.");
        return;
      }
      push("assistant", "No se ha podido contactar con el asistente.");
      setNotice("No se ha podido contactar con el asistente.");
    } finally {
      setReplying(false);
      if (pendingAbort.current?.signal === signal) {
        pendingAbort.current = null;
      }
    }
  }

  async function applyEdit(body: EditItineraryRequest): Promise<void> {
    if (!trip.data || demoReadOnly || editItinerary.isPending) {
      return;
    }
    const signal = beginAbortSignal();
    try {
      const result = await editItinerary.mutateAsync({
        tripId: trip.data.id,
        body,
        signal,
      });
      setNotice(result.reply);
      push("assistant", result.reply);
      if (result.itineraryUpdated) {
        setItineraryChange({ tripId: trip.data.id });
      }
    } catch (error) {
      if (isAbortError(error)) {
        setNotice("Edición cancelada.");
        return;
      }
      setNotice(
        error instanceof TripApiError
          ? error.body.error.message
          : "No se ha podido editar el itinerario.",
      );
    } finally {
      if (pendingAbort.current?.signal === signal) {
        pendingAbort.current = null;
      }
    }
  }

  return (
    <div className="workspace-shell flex h-dvh min-h-0 flex-col overflow-hidden bg-[#e8eef1] text-[var(--ink)]">
      <header className="z-30 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] bg-white/85 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="truncate font-[family-name:var(--font-display)] text-lg font-semibold tracking-tight text-stone-900"
          >
            TravelMind
          </Link>
          <nav
            className="flex rounded-full bg-stone-100/90 p-1"
            aria-label="Secciones del viaje"
          >
            {(
              [
                ["assistant", "Asistente"],
                ["map", "Mapa"],
              ] as const
            ).map(([id, label]) => {
              const active = workspaceTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  className={
                    active
                      ? "rounded-full bg-stone-900 px-4 py-1.5 text-sm font-medium text-white shadow-sm"
                      : "rounded-full px-4 py-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
                  }
                  onClick={() => {
                    setWorkspaceTab(id);
                  }}
                >
                  {label}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/trips"
            className="rounded-full px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-100"
          >
            Viajes
          </Link>
          {!demoReadOnly ? (
            <button
              type="button"
              className="hidden rounded-full border border-stone-200 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 sm:inline-flex"
              onClick={resetConversation}
            >
              Nuevo viaje
            </button>
          ) : null}
          {replying ||
          generateItinerary.isPending ||
          editItinerary.isPending ? (
            <button
              type="button"
              className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-700"
              onClick={cancelPending}
            >
              Cancelar
            </button>
          ) : null}
        </div>
      </header>

      {demoReadOnly ? (
        <p
          className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950"
          role="status"
        >
          Modo demo de solo lectura: puedes explorar, pero no crear viajes ni
          enviar mensajes.
        </p>
      ) : null}

      <main className="relative min-h-0 flex-1">
        {workspaceTab === "map" ? (
          <div className="absolute inset-0">
            <MapPanel
              variant="fullscreen"
              trip={trip.data}
              itinerary={currentItinerary}
              selectedDayNumber={selectedDayNumber}
              travelMode={travelMode}
              draftDestination={draft.destinationQuery}
              selectedPlace={selectedPlace}
              asking={createTrip.isPending || replying}
              onSelectPlace={setSelectedPlace}
              onAskAboutPlace={(place) => {
                setWorkspaceTab("assistant");
                void send(askAboutPlaceText(place.name), place.id);
              }}
              footer={
                <>
                  <MapRouteToolbar
                    itinerary={currentItinerary}
                    selectedDayNumber={selectedDayNumber}
                    onSelectedDayNumberChange={setSelectedDayNumber}
                    travelMode={travelMode}
                    onTravelModeChange={setTravelMode}
                    places={tripPlaces.data?.places ?? []}
                    selectedPlace={selectedPlace}
                    selectedPlaceId={selectedPlace?.id ?? null}
                    onSelectPlace={setSelectedPlace}
                    readOnly={demoReadOnly}
                    editing={editItinerary.isPending}
                    onRemoveStop={(placeId, dayNumber) => {
                      void applyEdit({ action: "remove", placeId, dayNumber });
                    }}
                    onMoveStop={(placeId, dayNumber) => {
                      void applyEdit({ action: "move", placeId, dayNumber });
                    }}
                    onAddSelectedPlace={(dayNumber) => {
                      if (selectedPlace) {
                        void applyEdit({
                          action: "add",
                          placeId: selectedPlace.id,
                          dayNumber,
                        });
                      }
                    }}
                  />
                  <div className="w-full max-w-sm rounded-2xl border border-white/60 bg-white/92 p-3 shadow-lg backdrop-blur-md sm:w-80">
                    <div className="mb-2 flex gap-1 rounded-full bg-stone-100 p-1">
                      <button
                        type="button"
                        className={
                          assistantTool === "search"
                            ? "flex-1 rounded-full bg-stone-900 px-2 py-1 text-xs font-medium text-white"
                            : "flex-1 rounded-full px-2 py-1 text-xs font-medium text-stone-600"
                        }
                        onClick={() => {
                          setAssistantTool("search");
                        }}
                      >
                        Buscar
                      </button>
                      <button
                        type="button"
                        className="flex-1 rounded-full px-2 py-1 text-xs font-medium text-stone-600 hover:bg-white"
                        onClick={() => {
                          setWorkspaceTab("assistant");
                          setAssistantTool("chat");
                        }}
                      >
                        Hablar
                      </button>
                    </div>
                    <SearchPanel
                      value={searchText}
                      onChange={setSearchText}
                      onSubmit={() => {
                        void send(searchText);
                      }}
                      readOnly={demoReadOnly}
                    />
                  </div>
                </>
              }
            />
          </div>
        ) : (
          <div className="absolute inset-0 grid min-h-0 gap-0 lg:grid-cols-[minmax(320px,1.1fr)_minmax(300px,0.9fr)]">
            <section className="flex min-h-0 flex-col border-r border-[var(--line)] bg-white/95 p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h1 className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-tight">
                  Asistente
                </h1>
                <div className="flex rounded-full bg-stone-100 p-1 text-xs">
                  <button
                    type="button"
                    className={
                      assistantTool === "chat"
                        ? "rounded-full bg-stone-900 px-3 py-1 font-medium text-white"
                        : "rounded-full px-3 py-1 text-stone-600"
                    }
                    onClick={() => {
                      setAssistantTool("chat");
                    }}
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    className={
                      assistantTool === "search"
                        ? "rounded-full bg-stone-900 px-3 py-1 font-medium text-white"
                        : "rounded-full px-3 py-1 text-stone-600"
                    }
                    onClick={() => {
                      setAssistantTool("search");
                    }}
                  >
                    Buscar
                  </button>
                </div>
              </div>
              {tripMessages.isPending && trip.data ? (
                <p className="mb-2 text-sm text-stone-600" role="status">
                  Cargando historial del chat…
                </p>
              ) : null}
              <div className="min-h-0 flex-1">
                {assistantTool === "search" ? (
                  <SearchPanel
                    value={searchText}
                    onChange={setSearchText}
                    onSubmit={() => {
                      void send(searchText);
                    }}
                    readOnly={demoReadOnly}
                  />
                ) : (
                  <ChatPanel
                    messages={messages}
                    value={chatText}
                    pending={createTrip.isPending || replying}
                    tripLoad={tripLoad}
                    readOnly={demoReadOnly}
                    onChange={setChatText}
                    onSubmit={() => {
                      void send(chatText);
                    }}
                    onAction={handleChatAction}
                    onFeedback={(messageId, rating) => {
                      void handleFeedback(messageId, rating);
                    }}
                    actionBusy={generateItinerary.isPending}
                    feedbackBusyId={feedbackBusyId}
                  />
                )}
              </div>
              {notice ? (
                <p className="mt-2 text-sm text-red-700" role="alert">
                  {notice}
                </p>
              ) : null}
            </section>
            <section className="min-h-0 overflow-y-auto bg-[#f3f6f8] p-3 sm:p-4">
              <ItineraryPanel
                trip={trip.data}
                tripLoad={tripLoad}
                itinerary={itinerary.data}
                itineraryPending={itinerary.isLoading}
                itineraryFailed={itinerary.isError}
                itineraryChanged={itineraryChanged}
                selectedDayNumber={selectedDayNumber}
                onSelectedDayNumberChange={setSelectedDayNumber}
                travelMode={travelMode}
                onTravelModeChange={setTravelMode}
                generating={generateItinerary.isPending}
                generateFailed={generateItinerary.isError}
                generateErrorCode={
                  generateItinerary.error instanceof TripApiError
                    ? generateItinerary.error.body.error.code
                    : undefined
                }
                readOnly={demoReadOnly}
                editing={editItinerary.isPending}
                selectedPlace={selectedPlace}
                onGenerate={runGenerateFromChat}
                onRemoveStop={(placeId, dayNumber) => {
                  void applyEdit({ action: "remove", placeId, dayNumber });
                }}
                onMoveStop={(placeId, dayNumber) => {
                  void applyEdit({ action: "move", placeId, dayNumber });
                }}
                onAddSelectedPlace={(dayNumber) => {
                  if (selectedPlace) {
                    void applyEdit({
                      action: "add",
                      placeId: selectedPlace.id,
                      dayNumber,
                    });
                  }
                }}
              />
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
