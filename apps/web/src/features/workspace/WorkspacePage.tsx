import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  tripIdSchema,
  type Itinerary,
  type Place,
  type TravelMode,
  type Trip,
} from "@travelmind/contracts";
import { useAppConfig } from "../app-config/use-app-config.js";
import {
  generateFailureMessage,
  generateProgressLabel,
} from "../itinerary/generate-progress.js";
import {
  formatDurationMinutes,
  formatModeTravel,
  routeColorForDay,
  segmentBeforeStop,
  sumDayModeTravelSeconds,
  TRAVEL_MODE_OPTIONS,
  travelModeLabel,
} from "../itinerary/itinerary-view.js";
import {
  useCurrentItinerary,
  currentItineraryKey,
} from "../itinerary/use-current-itinerary.js";
import { useGenerateItinerary } from "../itinerary/use-generate-itinerary.js";
import { HealthStatus } from "../health/HealthStatus.js";
import { toHealthView } from "../health/health-view.js";
import { useHealth } from "../health/use-health.js";
import { TripApiError } from "../trips/trip-api.js";
import { useCreateTrip } from "../trips/use-create-trip.js";
import { useTrip } from "../trips/use-trip.js";
import { TripMap } from "../map/TripMap.js";
import { useMapConfig } from "../map/use-map-config.js";
import { PlaceDetailPanel } from "../places/PlaceDetailPanel.js";
import { askAboutPlaceText } from "../places/place-selection.js";
import { useTripPlaces } from "../places/use-trip-places.js";
import { emptyDraft, type TripDraft } from "./travel-conversation.js";
import { toTripLoadView, type TripLoadView } from "./workspace-view.js";
import { askAssistant } from "./assistant-api.js";
import { postTripMessage } from "./trip-message-api.js";
import type { AssistantSource } from "@travelmind/contracts";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources?: AssistantSource[];
}

type Panel = "chat" | "search";

const welcome =
  "Dime la ciudad o la dirección y los días. Puedo guardar el viaje. No invento lugares ni rutas.";

const paceLabel = {
  relaxed: "Relajado",
  balanced: "Equilibrado",
  intensive: "Intenso",
} as const;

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
  const generateItinerary = useGenerateItinerary();
  const queryClient = useQueryClient();
  const health = useHealth();
  const appConfig = useAppConfig();
  const demoReadOnly = appConfig.data?.demoReadOnly === true;
  const healthView = toHealthView(
    health.isPending ? "pending" : health.isError ? "error" : "success",
    health.data,
  );
  const [panel, setPanel] = useState<Panel>("chat");
  const [draft, setDraft] = useState<TripDraft>(emptyDraft);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "welcome", role: "assistant", text: welcome },
  ]);
  const [chatText, setChatText] = useState("");
  const [searchText, setSearchText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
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
  ): void {
    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role,
        text,
        ...(sources && sources.length > 0 ? { sources } : {}),
      },
    ]);
  }

  function resetConversation(): void {
    setSelectedPlace(null);
    setDraft(emptyDraft);
    setNotice(null);
    setPanel("chat");
    setMessages([
      { id: crypto.randomUUID(), role: "assistant", text: welcome },
    ]);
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
    setPanel("chat");
    setNotice(null);
    setReplying(true);

    try {
      if (trip.data) {
        if (
          placeId === undefined &&
          /^(nuevo viaje|otro viaje|empezar de nuevo)\b/i.test(trimmed)
        ) {
          resetConversation();
          return;
        }
        const turn = await postTripMessage(trip.data.id, {
          text: trimmed,
          ...(placeId === undefined ? {} : { placeId }),
        });
        push("assistant", turn.reply, turn.sources);
        if (turn.itineraryUpdated) {
          setItineraryChange({ tripId: trip.data.id });
          await queryClient.invalidateQueries({
            queryKey: currentItineraryKey(trip.data.id),
          });
        }
        return;
      }

      const turn = await askAssistant({
        text: trimmed,
        draft,
        trip: null,
      });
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
    } catch {
      push("assistant", "No se ha podido contactar con el asistente.");
      setNotice("No se ha podido contactar con el asistente.");
    } finally {
      setReplying(false);
    }
  }

  return (
    <div className="relative min-h-screen">
      <div className="map-stage absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto flex min-h-screen max-w-[1440px] flex-col px-3 py-3 sm:px-4">
        <header className="mb-3 flex items-center justify-between gap-3 px-2">
          <div className="flex items-center gap-4">
            <Link to="/" className="text-lg font-semibold text-stone-900">
              TravelMind
            </Link>
            <nav className="flex gap-2 text-sm">
              <button
                type="button"
                className="rounded-full bg-white px-3 py-1 shadow-sm"
                onClick={() => {
                  setPanel("chat");
                }}
              >
                Explorar
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-1 text-stone-600"
                onClick={() => {
                  setPanel("search");
                }}
              >
                Buscar
              </button>
            </nav>
          </div>
          <HealthStatus view={healthView} />
        </header>
        {demoReadOnly ? (
          <p
            className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950"
            role="status"
          >
            Modo demo de solo lectura: puedes explorar el viaje sembrado, pero
            no crear viajes, generar itinerarios ni enviar mensajes.
          </p>
        ) : null}
        <div className="grid flex-1 gap-3 lg:grid-cols-[64px_340px_minmax(280px,380px)_minmax(280px,1fr)]">
          <aside className="flex gap-2 rounded-3xl bg-white/90 p-2 shadow-lg lg:flex-col">
            <RailButton
              label="Chatear con el asistente"
              pressed={panel === "chat"}
              onClick={() => {
                setPanel("chat");
              }}
            >
              <ChatIcon />
            </RailButton>
            <RailButton
              label="Buscar una dirección"
              pressed={panel === "search"}
              onClick={() => {
                setPanel("search");
              }}
            >
              <SearchIcon />
            </RailButton>
            {!demoReadOnly ? (
              <RailButton
                label="Nuevo viaje"
                pressed={false}
                onClick={resetConversation}
              >
                <PlusIcon />
              </RailButton>
            ) : null}
          </aside>
          <section className="flex min-h-[520px] flex-col rounded-3xl bg-white p-4 shadow-xl">
            {panel === "search" ? (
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
              />
            )}
            {notice ? (
              <p className="mt-2 text-sm text-red-700" role="alert">
                {notice}
              </p>
            ) : null}
          </section>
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
            onGenerate={() => {
              if (trip.data && !demoReadOnly) {
                generateItinerary.mutate({ tripId: trip.data.id });
              }
            }}
          />
          <MapPanel
            trip={trip.data}
            itinerary={currentItinerary}
            selectedDayNumber={selectedDayNumber}
            travelMode={travelMode}
            draftDestination={draft.destinationQuery}
            selectedPlace={selectedPlace}
            asking={createTrip.isPending || replying}
            onSelectPlace={setSelectedPlace}
            onAskAboutPlace={(place) => {
              void send(askAboutPlaceText(place.name), place.id);
            }}
          />
        </div>
      </div>
    </div>
  );
}

function RailButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`flex h-11 w-11 items-center justify-center rounded-2xl ${pressed ? "bg-teal-700 text-white" : "text-stone-600 hover:bg-stone-100"}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ChatPanel({
  messages,
  value,
  pending,
  tripLoad,
  readOnly,
  onChange,
  onSubmit,
}: {
  messages: ChatMessage[];
  value: string;
  pending: boolean;
  tripLoad: TripLoadView;
  readOnly: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <>
      <h1 className="text-sm font-medium text-stone-500">Asistente</h1>
      <ol
        className="mt-3 flex flex-1 flex-col gap-3 overflow-auto pr-1"
        aria-live="polite"
      >
        {messages.map((message) => (
          <li
            key={message.id}
            className={`max-w-[95%] rounded-2xl px-3 py-2 text-sm leading-6 ${message.role === "user" ? "ml-auto bg-stone-900 text-white" : "bg-stone-100 text-stone-800"}`}
          >
            <p>{message.text}</p>
            {message.sources && message.sources.length > 0 ? (
              <ul className="mt-2 space-y-1 border-t border-stone-200/80 pt-2 text-xs text-stone-600">
                {message.sources.map((source) => (
                  <li key={`${source.label}-${source.url ?? "none"}`}>
                    {source.url ? (
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2"
                      >
                        {source.label}
                      </a>
                    ) : (
                      source.label
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
      {tripLoad.kind === "loading" ? (
        <p className="mt-2 text-sm text-stone-600" role="status">
          {tripLoad.message}
        </p>
      ) : null}
      {tripLoad.kind === "invalid-id" || tripLoad.kind === "not-found" ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {tripLoad.message}
        </p>
      ) : null}
      {pending ? (
        <p className="mt-2 text-sm text-stone-600" role="status">
          El asistente está respondiendo…
        </p>
      ) : null}
      {readOnly ? (
        <p className="mt-3 text-sm text-stone-600" role="status">
          El chat está deshabilitado en la demo de solo lectura.
        </p>
      ) : (
        <form
          className="mt-3 flex items-end gap-2 rounded-2xl border border-stone-200 p-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <label className="sr-only" htmlFor="chat-message">
            Mensaje para el asistente
          </label>
          <textarea
            id="chat-message"
            className="min-h-16 flex-1 resize-none bg-transparent px-2 py-1 outline-none"
            placeholder="Escribe el destino, los días o los intereses"
            value={value}
            maxLength={500}
            onChange={(event) => {
              onChange(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onSubmit();
              }
            }}
          />
          <button
            type="submit"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-stone-900 text-white disabled:opacity-50"
            aria-label="Enviar mensaje"
            disabled={pending || value.trim().length === 0}
          >
            <SendIcon />
          </button>
        </form>
      )}
    </>
  );
}

function SearchPanel({
  value,
  onChange,
  onSubmit,
  readOnly,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  readOnly: boolean;
}) {
  if (readOnly) {
    return (
      <>
        <h1 className="text-sm font-medium text-stone-500">Buscar dirección</h1>
        <p className="mt-3 text-sm text-stone-600" role="status">
          La búsqueda está deshabilitada en la demo de solo lectura.
        </p>
      </>
    );
  }

  return (
    <form
      className="flex flex-1 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h1 className="text-sm font-medium text-stone-500">Buscar dirección</h1>
      <p className="text-sm leading-6 text-stone-600">
        Escribe una ciudad o una dirección. El asistente la usará como destino y
        seguirá preguntando lo que falte.
      </p>
      <label
        className="flex items-center gap-2 rounded-2xl border border-stone-200 px-3 py-2"
        htmlFor="address-search"
      >
        <SearchIcon />
        <input
          id="address-search"
          className="w-full bg-transparent py-2 outline-none"
          placeholder="Kioto, Japón"
          value={value}
          maxLength={200}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      </label>
      <button
        type="submit"
        className="rounded-full bg-teal-700 px-4 py-2 text-white disabled:opacity-50"
        disabled={value.trim().length === 0}
      >
        Usar esta dirección
      </button>
    </form>
  );
}

function ItineraryPanel({
  trip,
  tripLoad,
  itinerary,
  itineraryPending,
  itineraryFailed,
  itineraryChanged,
  selectedDayNumber,
  onSelectedDayNumberChange,
  travelMode,
  onTravelModeChange,
  generating,
  generateFailed,
  generateErrorCode,
  readOnly,
  onGenerate,
}: {
  trip: Trip | undefined;
  tripLoad: TripLoadView;
  itinerary: Itinerary | null | undefined;
  itineraryPending: boolean;
  itineraryFailed: boolean;
  itineraryChanged: boolean;
  selectedDayNumber: number | null;
  onSelectedDayNumberChange: (dayNumber: number) => void;
  travelMode: TravelMode;
  onTravelModeChange: (mode: TravelMode) => void;
  generating: boolean;
  generateFailed: boolean;
  generateErrorCode: string | undefined;
  readOnly: boolean;
  onGenerate: () => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!generating) {
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 1_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [generating]);

  const progressLabel = generating
    ? generateProgressLabel(elapsedMs)
    : "Generar itinerario";

  return (
    <section className="flex min-h-80 flex-col rounded-3xl bg-white p-4 shadow-xl">
      <h2 className="text-sm font-medium text-stone-500">Itinerario</h2>
      {tripLoad.kind === "loading" ? (
        <p className="mt-3 text-sm text-stone-600" role="status">
          {tripLoad.message}
        </p>
      ) : null}
      {tripLoad.kind === "invalid-id" || tripLoad.kind === "not-found" ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {tripLoad.message}
        </p>
      ) : null}
      {!trip && tripLoad.kind === "none" ? (
        <p className="mt-6 text-sm leading-6 text-stone-600">
          Todavía no hay un itinerario. Búscalo con la lupa o pídeselo al
          asistente.
        </p>
      ) : null}
      {trip ? (
        <div className="mt-3 flex flex-col gap-4 overflow-auto">
          <div>
            <p className="text-xl font-semibold">
              {trip.destinationName ?? trip.destinationQuery}
            </p>
            <p className="text-sm text-stone-600">
              {trip.durationDays} días · {paceLabel[trip.pace]} · A pie
            </p>
            <p className="mt-2 text-sm text-stone-700">
              {trip.interests.join(", ")}
            </p>
          </div>
          {!readOnly ? (
            <button
              type="button"
              className="self-start rounded-full bg-teal-700 px-4 py-2 text-sm text-white disabled:opacity-50"
              disabled={generating}
              onClick={onGenerate}
            >
              {progressLabel}
            </button>
          ) : null}
          {generating ? (
            <p className="text-sm text-stone-600" role="status">
              {progressLabel} Puede tardar si Overpass o Gemini van lentos.
            </p>
          ) : null}
          {generateFailed && !generating ? (
            <p className="text-sm text-red-700" role="alert">
              {generateFailureMessage(generateErrorCode)}
            </p>
          ) : null}
          {itineraryPending ? (
            <p className="text-sm text-stone-600" role="status">
              Cargando el itinerario…
            </p>
          ) : null}
          {itineraryFailed ? (
            <p className="text-sm text-red-700" role="alert">
              No se ha podido cargar el itinerario.
            </p>
          ) : null}
          {!itineraryPending &&
          !itineraryFailed &&
          !generating &&
          itinerary === null ? (
            <p className="text-sm leading-6 text-stone-600">
              {readOnly
                ? "Este viaje de demo no tiene itinerario cargado. Siembra el seed de Kioto para ver paradas."
                : "Todavía no hay itinerario para este viaje. Pulsa «Generar itinerario» para proponer paradas y rutas."}
            </p>
          ) : null}
          {itinerary ? (
            <ItineraryDays
              itinerary={itinerary}
              changed={itineraryChanged}
              selectedDayNumber={selectedDayNumber}
              onSelectedDayNumberChange={onSelectedDayNumberChange}
              travelMode={travelMode}
              onTravelModeChange={onTravelModeChange}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ItineraryDays({
  itinerary,
  changed,
  selectedDayNumber,
  onSelectedDayNumberChange,
  travelMode,
  onTravelModeChange,
}: {
  itinerary: Itinerary;
  changed: boolean;
  selectedDayNumber: number | null;
  onSelectedDayNumberChange: (dayNumber: number) => void;
  travelMode: TravelMode;
  onTravelModeChange: (mode: TravelMode) => void;
}) {
  const dayCount = itinerary.days.length;

  const selectedIndex = itinerary.days.findIndex(
    (entry) => entry.dayNumber === selectedDayNumber,
  );
  const safeIndex = dayCount === 0 ? 0 : selectedIndex >= 0 ? selectedIndex : 0;
  const day = dayCount > 0 ? itinerary.days[safeIndex] : undefined;
  const dayColor = day ? routeColorForDay(day.dayNumber) : undefined;
  const dayTravelSeconds = day
    ? sumDayModeTravelSeconds(day, travelMode)
    : null;

  function goToIndex(nextIndex: number): void {
    const nextDay = itinerary.days[nextIndex];
    if (nextDay) {
      onSelectedDayNumberChange(nextDay.dayNumber);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-stone-600">
        Revisión {itinerary.revisionNumber}
      </p>
      {changed ? (
        <p className="text-sm text-teal-800" role="status">
          El itinerario ha cambiado. La revisión anterior se conserva.
        </p>
      ) : null}
      <p className="text-sm leading-6 text-stone-700">
        {itinerary.planningSummary}
      </p>
      {itinerary.warnings.length > 0 ? (
        <ul
          className="rounded-2xl bg-amber-50 p-3 text-sm leading-6 text-amber-900"
          aria-label="Avisos del itinerario"
        >
          {itinerary.warnings.map((warning, index) => (
            <li key={`${index}-${warning}`}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {dayCount === 0 || !day ? (
        <p className="text-sm text-stone-500">Sin días en el itinerario.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="rounded-full border border-stone-200 px-3 py-1.5 text-sm text-stone-700 disabled:opacity-40"
              disabled={safeIndex === 0}
              aria-label="Día anterior"
              onClick={() => goToIndex(Math.max(0, safeIndex - 1))}
            >
              Anterior
            </button>
            <p
              className="flex items-center gap-2 text-sm font-medium text-stone-700"
              aria-live="polite"
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: dayColor }}
                aria-hidden
              />
              Día {day.dayNumber} de {dayCount}
            </p>
            <button
              type="button"
              className="rounded-full border border-stone-200 px-3 py-1.5 text-sm text-stone-700 disabled:opacity-40"
              disabled={safeIndex >= dayCount - 1}
              aria-label="Día siguiente"
              onClick={() => goToIndex(Math.min(dayCount - 1, safeIndex + 1))}
            >
              Siguiente
            </button>
          </div>
          <div
            className="grid grid-cols-4 gap-2"
            role="radiogroup"
            aria-label="Modo de trayecto"
          >
            {TRAVEL_MODE_OPTIONS.map(({ mode, label }) => {
              const selected = travelMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={label}
                  title={label}
                  className={
                    selected
                      ? "flex flex-col items-center gap-1 rounded-2xl border border-stone-900 bg-stone-900 px-2 py-2 text-white"
                      : "flex flex-col items-center gap-1 rounded-2xl border border-stone-200 bg-white px-2 py-2 text-stone-700"
                  }
                  onClick={() => onTravelModeChange(mode)}
                >
                  <TravelModeIcon mode={mode} />
                  <span className="text-[11px] leading-tight">{label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-stone-600" aria-live="polite">
            Trayecto del día ({travelModeLabel(travelMode)}):{" "}
            {dayTravelSeconds === null
              ? "N/D"
              : formatDurationMinutes(dayTravelSeconds)}
          </p>
          <article
            className="rounded-2xl bg-stone-50 p-3"
            style={{ borderLeft: `4px solid ${dayColor}` }}
            aria-label={`Día ${day.dayNumber}: ${day.title}`}
          >
            <p className="font-medium">
              Día {day.dayNumber} · {day.title}
            </p>
            {day.notes.length > 0 ? (
              <p className="text-sm text-stone-500">{day.notes}</p>
            ) : null}
            {day.stops.length === 0 ? (
              <p className="mt-2 text-sm text-stone-500">Sin paradas.</p>
            ) : (
              <ol className="mt-2 flex flex-col gap-2">
                {day.stops.map((stop) => {
                  const segment = segmentBeforeStop(day, stop);
                  return (
                    <li key={stop.id} className="flex flex-col gap-2">
                      {segment ? (
                        <div className="flex flex-col gap-0.5 text-xs">
                          <p style={{ color: dayColor }}>
                            {travelModeLabel(travelMode)} ·{" "}
                            {formatModeTravel(segment.estimates, travelMode)}
                            {segment.isEstimate ? " (estimado)" : ""}
                          </p>
                          {travelMode === "transit" &&
                          segment.transitSummary ? (
                            <p className="text-stone-500">
                              {segment.transitSummary}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="rounded-xl bg-white p-2 shadow-sm">
                        <p className="text-sm font-medium">
                          {stop.position}. {stop.place.name}
                        </p>
                        <p className="text-xs text-stone-500">
                          Visita: {stop.estimatedVisitMinutes} min
                        </p>
                        <p className="mt-1 text-sm text-stone-700">
                          {stop.reason}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </article>
        </div>
      )}
    </div>
  );
}

function TravelModeIcon({ mode }: { mode: TravelMode }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (mode) {
    case "walking":
      return (
        <svg {...common}>
          <circle cx="12" cy="4.5" r="1.6" fill="currentColor" stroke="none" />
          <path d="M12 7.2v4.2l-2.6 3.4M12 11.4l2.8 2.2M9.4 20.2l1.4-5.2M14.8 20.2l-1.2-4.2" />
        </svg>
      );
    case "cycling":
      return (
        <svg {...common}>
          <circle cx="6.5" cy="16.5" r="2.7" />
          <circle cx="17.5" cy="16.5" r="2.7" />
          <path d="M6.5 16.5h4.2l2.2-5.2h3.4M12.9 11.3l-2.1 5.2M10.7 11.3H8.4" />
        </svg>
      );
    case "driving":
      return (
        <svg {...common}>
          <path d="M4.5 15.5v2.2h2.2M17.3 17.7h2.2v-2.2M6.2 15.5l1.4-4.2h8.8l1.4 4.2z" />
          <path d="M7.6 11.3l1-2.1h6.8l1 2.1" />
          <circle
            cx="8.2"
            cy="15.7"
            r="0.9"
            fill="currentColor"
            stroke="none"
          />
          <circle
            cx="15.8"
            cy="15.7"
            r="0.9"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "transit":
      return (
        <svg {...common}>
          <rect x="6" y="4.5" width="12" height="13" rx="2.2" />
          <path d="M6 11.2h12M9 17.5v2M15 17.5v2M8.4 8.2h2.4M13.2 8.2h2.4" />
        </svg>
      );
  }
}

function MapPanel({
  trip,
  itinerary,
  selectedDayNumber,
  travelMode,
  draftDestination,
  selectedPlace,
  asking,
  onSelectPlace,
  onAskAboutPlace,
}: {
  trip: Trip | undefined;
  itinerary: Itinerary | null;
  selectedDayNumber: number | null;
  travelMode: TravelMode;
  draftDestination: string | null;
  selectedPlace: Place | null;
  asking: boolean;
  onSelectPlace: (place: Place | null) => void;
  onAskAboutPlace: (place: Place) => void;
}) {
  const mapConfig = useMapConfig();
  const places = useTripPlaces(trip);
  const title =
    trip?.destinationName ??
    trip?.destinationQuery ??
    draftDestination ??
    "Sin destino";
  const lat = trip?.destinationLat ?? null;
  const lon = trip?.destinationLon ?? null;
  const geocoded = lat !== null && lon !== null;
  const styleUrl = mapConfig.data?.styleUrl ?? null;

  return (
    <section
      className="relative min-h-80 overflow-hidden rounded-3xl border border-white/70 shadow-xl"
      aria-label="Mapa"
    >
      <div className="absolute inset-0 map-stage" />
      {geocoded && styleUrl && trip ? (
        <TripMap
          styleUrl={styleUrl}
          trip={trip}
          places={places.data?.places ?? []}
          itinerary={itinerary}
          selectedDayNumber={selectedDayNumber}
          travelMode={travelMode}
          selectedPlaceId={selectedPlace?.id ?? null}
          onSelectPlace={onSelectPlace}
        />
      ) : null}
      <div className="absolute top-4 right-4 left-4 z-20 flex max-w-sm flex-col gap-3 sm:left-auto">
        <article className="rounded-2xl bg-white/95 p-4 shadow-lg">
          <p className="text-xs font-medium tracking-wide text-teal-800 uppercase">
            Destino
          </p>
          <h2 className="mt-1 text-lg font-semibold">{title}</h2>
          {mapConfig.isError ? (
            <p className="mt-2 text-sm leading-6 text-red-700" role="alert">
              No se ha podido cargar la configuración del mapa.
            </p>
          ) : null}
          {!mapConfig.isError && geocoded && !styleUrl ? (
            <p className="mt-2 text-sm leading-6 text-stone-600">
              Falta `MAP_STYLE_URL` en el servidor para mostrar las teselas.
            </p>
          ) : null}
          {mapConfig.isPending ? (
            <p className="mt-2 text-sm leading-6 text-stone-600" role="status">
              Cargando la configuración del mapa…
            </p>
          ) : null}
          {!mapConfig.isError && geocoded && styleUrl ? (
            <p className="mt-2 text-sm leading-6 text-stone-600">
              Punto geocodificado: {lat.toFixed(5)}, {lon.toFixed(5)}.{" "}
              {mapConfig.data?.attribution}
            </p>
          ) : null}
          {!mapConfig.isError && geocoded && styleUrl ? (
            <PlacesNote
              loading={places.isLoading}
              failed={places.isError}
              count={places.data?.places.length ?? null}
            />
          ) : null}
          {!mapConfig.isError && !mapConfig.isPending && !geocoded ? (
            <p className="mt-2 text-sm leading-6 text-stone-600">
              {trip
                ? "Este viaje no tiene un destino geocodificado, así que no hay punto que mostrar en el mapa."
                : "El mapa mostrará el punto cuando el destino esté geocodificado."}
            </p>
          ) : null}
        </article>
        {selectedPlace ? (
          <PlaceDetailPanel
            key={selectedPlace.id}
            place={selectedPlace}
            asking={asking}
            onAsk={() => {
              onAskAboutPlace(selectedPlace);
            }}
            onClose={() => {
              onSelectPlace(null);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}

function PlacesNote({
  loading,
  failed,
  count,
}: {
  loading: boolean;
  failed: boolean;
  count: number | null;
}) {
  if (loading) {
    return (
      <p className="mt-1 text-sm leading-6 text-stone-600" role="status">
        Buscando lugares cercanos…
      </p>
    );
  }
  if (failed) {
    return (
      <p className="mt-1 text-sm leading-6 text-red-700" role="alert">
        No se han podido cargar los lugares cercanos.
      </p>
    );
  }
  if (count === null) {
    return null;
  }
  return (
    <p className="mt-1 text-sm leading-6 text-stone-600">
      {count === 0
        ? "No hay lugares cercanos para los intereses de este viaje."
        : `${count} lugares cercanos.`}
    </p>
  );
}

function ChatIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 6.5h14v9H8l-3 2.5V6.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="6" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M16 16.5 20 20.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 5v14M5 12h14"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 12h13M13 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
