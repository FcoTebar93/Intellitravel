import { useEffect, useState, type ReactNode } from "react";
import { Link, Outlet, useNavigate, useParams } from "react-router";
import { tripIdSchema, type Itinerary, type Trip } from "@travelmind/contracts";
import {
  generateFailureMessage,
  generateProgressLabel,
} from "../itinerary/generate-progress.js";
import {
  formatModeEstimates,
  segmentBeforeStop,
} from "../itinerary/itinerary-view.js";
import { useCurrentItinerary } from "../itinerary/use-current-itinerary.js";
import { useGenerateItinerary } from "../itinerary/use-generate-itinerary.js";
import { HealthStatus } from "../health/HealthStatus.js";
import { toHealthView } from "../health/health-view.js";
import { useHealth } from "../health/use-health.js";
import { TripApiError } from "../trips/trip-api.js";
import { useCreateTrip } from "../trips/use-create-trip.js";
import { useTrip } from "../trips/use-trip.js";
import { TripMap } from "../map/TripMap.js";
import { useMapConfig } from "../map/use-map-config.js";
import { useTripPlaces } from "../places/use-trip-places.js";
import { emptyDraft, type TripDraft } from "./travel-conversation.js";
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
  const createTrip = useCreateTrip();
  const itinerary = useCurrentItinerary(trip.data ? tripId : undefined);
  const generateItinerary = useGenerateItinerary();
  const health = useHealth();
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
    setDraft(emptyDraft);
    setNotice(null);
    setPanel("chat");
    setMessages([
      { id: crypto.randomUUID(), role: "assistant", text: welcome },
    ]);
    void navigate("/");
  }

  async function send(text: string): Promise<void> {
    const trimmed = text.trim();
    if (trimmed.length === 0 || createTrip.isPending || replying) {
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
        if (/^(nuevo viaje|otro viaje|empezar de nuevo)\b/i.test(trimmed)) {
          resetConversation();
          return;
        }
        const turn = await postTripMessage(trip.data.id, { text: trimmed });
        push("assistant", turn.reply, turn.sources);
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
            <RailButton
              label="Nuevo viaje"
              pressed={false}
              onClick={resetConversation}
            >
              <PlusIcon />
            </RailButton>
          </aside>
          <section className="flex min-h-[520px] flex-col rounded-3xl bg-white p-4 shadow-xl">
            {panel === "search" ? (
              <SearchPanel
                value={searchText}
                onChange={setSearchText}
                onSubmit={() => {
                  void send(searchText);
                }}
              />
            ) : (
              <ChatPanel
                messages={messages}
                value={chatText}
                pending={createTrip.isPending || replying}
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
            pending={trip.isLoading}
            failed={trip.isError || (tripId !== undefined && !tripIdIsValid)}
            itinerary={itinerary.data}
            itineraryPending={itinerary.isLoading}
            itineraryFailed={itinerary.isError}
            generating={generateItinerary.isPending}
            generateFailed={generateItinerary.isError}
            generateErrorCode={
              generateItinerary.error instanceof TripApiError
                ? generateItinerary.error.body.error.code
                : undefined
            }
            onGenerate={() => {
              if (trip.data) {
                generateItinerary.mutate({ tripId: trip.data.id });
              }
            }}
          />
          <MapPanel
            trip={trip.data}
            itinerary={itinerary.data ?? null}
            draftDestination={draft.destinationQuery}
          />
        </div>
      </div>
      <Outlet />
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
  onChange,
  onSubmit,
}: {
  messages: ChatMessage[];
  value: string;
  pending: boolean;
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
    </>
  );
}

function SearchPanel({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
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
  pending,
  failed,
  itinerary,
  itineraryPending,
  itineraryFailed,
  generating,
  generateFailed,
  generateErrorCode,
  onGenerate,
}: {
  trip: Trip | undefined;
  pending: boolean;
  failed: boolean;
  itinerary: Itinerary | null | undefined;
  itineraryPending: boolean;
  itineraryFailed: boolean;
  generating: boolean;
  generateFailed: boolean;
  generateErrorCode: string | undefined;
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
      {pending ? <p role="status">Cargando el viaje…</p> : null}
      {failed ? <p role="alert">No se ha encontrado el viaje.</p> : null}
      {!trip && !pending && !failed ? (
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
          <button
            type="button"
            className="self-start rounded-full bg-teal-700 px-4 py-2 text-sm text-white disabled:opacity-50"
            disabled={generating}
            onClick={onGenerate}
          >
            {progressLabel}
          </button>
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
          {!itineraryPending && !itineraryFailed && itinerary === null ? (
            <p className="text-sm leading-6 text-stone-600">
              Todavía no hay itinerario para este viaje. Pulsa «Generar
              itinerario» para proponer paradas y rutas.
            </p>
          ) : null}
          {itinerary ? <ItineraryDays itinerary={itinerary} /> : null}
        </div>
      ) : null}
    </section>
  );
}

function ItineraryDays({ itinerary }: { itinerary: Itinerary }) {
  return (
    <div className="flex flex-col gap-3">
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
      <ol className="flex flex-col gap-3">
        {itinerary.days.map((day) => (
          <li key={day.id} className="rounded-2xl bg-stone-50 p-3">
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
                        <p className="text-xs text-teal-800">
                          {formatModeEstimates(segment.estimates)}
                          {segment.isEstimate ? " (estimado)" : ""}
                        </p>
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
          </li>
        ))}
      </ol>
    </div>
  );
}

function MapPanel({
  trip,
  itinerary,
  draftDestination,
}: {
  trip: Trip | undefined;
  itinerary: Itinerary | null;
  draftDestination: string | null;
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
        />
      ) : null}
      <article className="absolute top-4 right-4 left-4 z-20 max-w-sm rounded-2xl bg-white/95 p-4 shadow-lg sm:left-auto">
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
        {!mapConfig.isError && geocoded && styleUrl ? (
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Punto geocodificado: {lat.toFixed(5)}, {lon.toFixed(5)}.{" "}
            {places.isPending
              ? "Buscando lugares…"
              : places.isError
                ? "No se han podido cargar lugares."
                : `${places.data?.places.length ?? 0} lugares cercanos.`}{" "}
            {mapConfig.data?.attribution}
          </p>
        ) : null}
        {!mapConfig.isError && !geocoded ? (
          <p className="mt-2 text-sm leading-6 text-stone-600">
            El mapa mostrará el punto cuando el destino esté geocodificado.
          </p>
        ) : null}
      </article>
    </section>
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
