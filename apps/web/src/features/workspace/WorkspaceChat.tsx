import type {
  AssistantSource,
  TripMessageAction,
} from "@travelmind/contracts";
import type { TripLoadView } from "./workspace-view.js";
import { SearchIcon, SendIcon } from "./WorkspaceIcons.js";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources?: AssistantSource[];
  /** Suggested actions for this assistant turn (from the API). */
  actions?: TripMessageAction[];
}

export function ChatPanel({
  messages,
  value,
  pending,
  tripLoad,
  readOnly,
  onChange,
  onSubmit,
  onAction,
  actionBusy,
}: {
  messages: ChatMessage[];
  value: string;
  pending: boolean;
  tripLoad: TripLoadView;
  readOnly: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onAction?: (action: TripMessageAction, messageId: string) => void;
  actionBusy?: boolean;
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
            <p className="whitespace-pre-wrap">{message.text}</p>
            {message.role === "assistant" &&
            message.actions &&
            message.actions.length > 0 &&
            onAction &&
            !readOnly ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {message.actions.includes("apply_proposal") ? (
                  <button
                    type="button"
                    className="rounded-full bg-teal-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    disabled={pending || actionBusy}
                    onClick={() => {
                      onAction("apply_proposal", message.id);
                    }}
                  >
                    Aplicar cambios
                  </button>
                ) : null}
                {message.actions.includes("dismiss_proposal") ? (
                  <button
                    type="button"
                    className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 disabled:opacity-50"
                    disabled={pending || actionBusy}
                    onClick={() => {
                      onAction("dismiss_proposal", message.id);
                    }}
                  >
                    Descartar
                  </button>
                ) : null}
                {message.actions.includes("generate_itinerary") ? (
                  <button
                    type="button"
                    className="rounded-full bg-stone-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    disabled={pending || actionBusy}
                    onClick={() => {
                      onAction("generate_itinerary", message.id);
                    }}
                  >
                    Generar itinerario
                  </button>
                ) : null}
              </div>
            ) : null}
            {message.sources && message.sources.length > 0 ? (
              <div className="mt-2 border-t border-stone-200/80 pt-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">
                  Según fuentes
                </p>
                <p className="mt-0.5 text-[11px] leading-4 text-stone-500">
                  Hechos recuperados; el resto del mensaje es explicación del
                  asistente.
                </p>
                <ul className="mt-1.5 space-y-1 text-xs text-stone-600">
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
              </div>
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

export function SearchPanel({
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
