import {
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { DEMO_TRIP_ID } from "@travelmind/contracts";
import { HealthStatus } from "../health/HealthStatus.js";
import { toHealthView } from "../health/health-view.js";
import { useHealth } from "../health/use-health.js";
import { useAppConfig } from "../app-config/use-app-config.js";

type LandingTab = "explicar" | "features" | "probar";

const TABS: ReadonlyArray<{
  id: LandingTab;
  label: string;
  icon: ReactNode;
}> = [
  { id: "explicar", label: "Explicar", icon: <IconExplain /> },
  { id: "features", label: "Features", icon: <IconFeatures /> },
  { id: "probar", label: "Probar", icon: <IconTry /> },
];

const FEATURES: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "Lugares verificables",
    body: "Coordenadas y nombres de proveedores o mock; nada inventado.",
  },
  {
    title: "Itinerario por días",
    body: "Orden según duración, ritmo e intereses, con tramos estimados.",
  },
  {
    title: "Mapa y recorrido",
    body: "Visualiza la secuencia del día y las distancias entre paradas.",
  },
  {
    title: "Asistente contextual",
    body: "Pregunta o pide cambios sobre el viaje que estás viendo.",
  },
  {
    title: "Edición con control",
    body: "Añade, quita o reordena; el agente propone, tú decides.",
  },
  {
    title: "Mock sin claves",
    body: "Demo local completa sin APIs de pago ni secretos externos.",
  },
];

export function LandingPage() {
  const [tab, setTab] = useState<LandingTab>("explicar");
  const baseId = useId();
  const health = useHealth();
  const appConfig = useAppConfig();
  const healthView = toHealthView(
    health.isPending ? "pending" : health.isError ? "error" : "success",
    health.data,
  );
  const demoReadOnly = appConfig.data?.demoReadOnly === true;
  const demoTripId = appConfig.data?.demoTripId ?? DEMO_TRIP_ID;

  return (
    <div className="landing-shell">
      <RouteRails />
      <div className="landing-status">
        <HealthStatus
          view={healthView}
          className={
            healthView.kind === "network-error"
              ? "text-xs text-rose-300"
              : "text-xs text-zinc-500"
          }
        />
      </div>

      <main className="landing-stage">
        <div
          role="tabpanel"
          id={`${baseId}-explicar-panel`}
          aria-labelledby={`${baseId}-explicar-tab`}
          hidden={tab !== "explicar"}
          className="landing-panel"
        >
          <ExplainPanel />
        </div>

        <div
          role="tabpanel"
          id={`${baseId}-features-panel`}
          aria-labelledby={`${baseId}-features-tab`}
          hidden={tab !== "features"}
          className="landing-panel"
        >
          <FeaturesPanel />
        </div>

        <div
          role="tabpanel"
          id={`${baseId}-probar-panel`}
          aria-labelledby={`${baseId}-probar-tab`}
          hidden={tab !== "probar"}
          className="landing-panel"
        >
          <TryPanel demoTripId={demoTripId} demoReadOnly={demoReadOnly} />
        </div>
      </main>

      <nav
        className="landing-dock"
        role="tablist"
        aria-label="Secciones de TravelMind"
      >
        {TABS.map((item) => {
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${baseId}-${item.id}-tab`}
              aria-label={item.label}
              aria-selected={selected}
              aria-controls={`${baseId}-${item.id}-panel`}
              title={item.label}
              tabIndex={selected ? 0 : -1}
              className={`landing-dock-item${selected ? " landing-dock-item-active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

const LEFT_RAIL_STOPS = [
  [50, 40],
  [88, 130],
  [12, 220],
  [88, 310],
  [12, 400],
  [88, 490],
  [12, 580],
  [88, 670],
  [12, 760],
  [50, 850],
] as const;

const RIGHT_RAIL_STOPS = [
  [50, 40],
  [12, 130],
  [88, 220],
  [12, 310],
  [88, 400],
  [12, 490],
  [88, 580],
  [12, 670],
  [88, 760],
  [50, 850],
] as const;

function railPath(stops: ReadonlyArray<readonly [number, number]>): string {
  return stops
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`)
    .join(" ");
}

function RouteRail({
  side,
  stops,
}: {
  side: "left" | "right";
  stops: ReadonlyArray<readonly [number, number]>;
}) {
  return (
    <svg
      className={`landing-rail landing-rail-${side}`}
      viewBox="0 0 100 900"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        className="landing-rail-path"
        d={railPath(stops)}
        pathLength={1}
      />
      {stops.map(([x, y], index) => (
        <circle
          key={`${side}-${index}`}
          className="landing-rail-stop"
          cx={x}
          cy={y}
          r={7}
          style={{ "--stop-index": index } as CSSProperties}
        />
      ))}
    </svg>
  );
}

function RouteRails() {
  return (
    <div className="landing-rails" aria-hidden="true">
      <RouteRail side="left" stops={LEFT_RAIL_STOPS} />
      <RouteRail side="right" stops={RIGHT_RAIL_STOPS} />
    </div>
  );
}

function ExplainPanel() {
  return (
    <section className="landing-hero">
      <p className="landing-brand">TravelMind</p>
      <h1 className="landing-title">
        Un guía digital que convierte intereses en un viaje organizado
      </h1>
      <p className="landing-subtitle">
        Destino, días e intereses · itinerario viable · mapa y asistente
      </p>
      <figure className="landing-shot landing-shot-hero">
        <img
          src="/demo/03-itinerario-y-mapa.png"
          alt="Workspace de TravelMind con itinerario de Kioto y mapa"
          width={1440}
          height={900}
          loading="eager"
          decoding="async"
        />
      </figure>
    </section>
  );
}

function FeaturesPanel() {
  return (
    <section className="landing-features">
      <h2 className="landing-section-title">Qué incluye</h2>
      <p className="landing-section-copy">
        Capas para planificar con datos útiles, sin ser una agencia ni un
        navegador giro a giro.
      </p>
      <div className="landing-shot-pair">
        <figure className="landing-shot">
          <img
            src="/demo/03-itinerario-y-mapa.png"
            alt="Itinerario de Kioto con paradas y mapa"
            width={1440}
            height={900}
            loading="lazy"
            decoding="async"
          />
          <figcaption>Itinerario y mapa</figcaption>
        </figure>
        <figure className="landing-shot">
          <img
            src="/demo/04-pregunta-sobre-lugar.png"
            alt="Asistente respondiendo sobre Kiyomizu-dera"
            width={1440}
            height={900}
            loading="lazy"
            decoding="async"
          />
          <figcaption>Asistente contextual</figcaption>
        </figure>
      </div>
      <ul className="landing-feature-grid">
        {FEATURES.map((feature) => (
          <li key={feature.title} className="landing-feature-item">
            <h3>{feature.title}</h3>
            <p>{feature.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TryPanel({
  demoTripId,
  demoReadOnly,
}: {
  demoTripId: string;
  demoReadOnly: boolean;
}) {
  return (
    <section className="landing-try">
      <div className="landing-try-copy">
        <h2 className="landing-section-title">
          Planifica un viaje con lugares reales y un mapa claro
        </h2>
        <p className="landing-section-copy">
          Crea un viaje, genera un itinerario viable, recórrelo en el mapa y
          pregunta al asistente por cada lugar.
        </p>
        <div className="landing-actions">
          <Link to={`/trips/${demoTripId}`} className="landing-btn-primary">
            Ver demo de Kioto
          </Link>
          {demoReadOnly ? (
            <span className="landing-badge-warn">
              Demo pública en solo lectura
            </span>
          ) : (
            <Link to="/trips/new" className="landing-btn-secondary">
              Crear tu viaje
            </Link>
          )}
          <Link to="/trips" className="landing-btn-ghost">
            Ver viajes
          </Link>
        </div>
      </div>

      <figure className="landing-shot landing-shot-try">
        <img
          src="/demo/02-viaje.png"
          alt="Vista del viaje demo de Kioto en TravelMind"
          width={1440}
          height={900}
          loading="lazy"
          decoding="async"
        />
      </figure>
    </section>
  );
}

function IconExplain() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="landing-dock-icon">
      <path
        d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconFeatures() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="landing-dock-icon">
      <rect
        x="4"
        y="4"
        width="7"
        height="7"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="13"
        y="4"
        width="7"
        height="7"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="4"
        y="13"
        width="7"
        height="7"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="13"
        y="13"
        width="7"
        height="7"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
    </svg>
  );
}

function IconTry() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="landing-dock-icon">
      <path
        d="M8.5 6.8v10.4L18 12 8.5 6.8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}
