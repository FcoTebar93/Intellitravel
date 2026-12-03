import { Link } from "react-router";
import { DEMO_TRIP_ID } from "@travelmind/contracts";
import { HealthStatus } from "../health/HealthStatus.js";
import { toHealthView } from "../health/health-view.js";
import { useHealth } from "../health/use-health.js";
import { useAppConfig } from "../app-config/use-app-config.js";

export function LandingPage() {
  const health = useHealth();
  const appConfig = useAppConfig();
  const healthView = toHealthView(
    health.isPending ? "pending" : health.isError ? "error" : "success",
    health.data,
  );
  const demoReadOnly = appConfig.data?.demoReadOnly === true;
  const demoTripId = appConfig.data?.demoTripId ?? DEMO_TRIP_ID;

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#e8f0f2_0%,_#d7e2e8_45%,_#c9d5dc_100%)] text-stone-900">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <p className="text-lg font-semibold tracking-tight">TravelMind</p>
        <HealthStatus view={healthView} />
      </header>

      <main className="mx-auto grid max-w-5xl gap-10 px-6 pb-16 pt-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
        <section className="space-y-6">
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-stone-900 sm:text-5xl">
            Planifica un viaje con lugares reales y un mapa claro
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-stone-700">
            Crea un viaje, genera un itinerario viable, recórrelo en el mapa y
            pregunta al asistente por cada lugar. Sin inventar coordenadas ni
            rutas.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to={`/trips/${demoTripId}`}
              className="rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-stone-800"
            >
              Ver demo de Kioto
            </Link>
            {demoReadOnly ? (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                Demo pública en solo lectura
              </span>
            ) : (
              <Link
                to="/trips/new"
                className="rounded-full border border-stone-400 bg-white/80 px-5 py-2.5 text-sm font-medium text-stone-800 hover:bg-white"
              >
                Crear tu viaje
              </Link>
            )}
            <Link
              to="/trips"
              className="rounded-full border border-stone-300 bg-transparent px-5 py-2.5 text-sm font-medium text-stone-700 hover:bg-white/60"
            >
              Ver viajes
            </Link>
          </div>
          <ol className="grid gap-2 text-sm text-stone-600 sm:grid-cols-3">
            <li className="rounded-2xl bg-white/70 px-4 py-3 shadow-sm">
              1. Destino, días e intereses
            </li>
            <li className="rounded-2xl bg-white/70 px-4 py-3 shadow-sm">
              2. Itinerario y tramos estimados
            </li>
            <li className="rounded-2xl bg-white/70 px-4 py-3 shadow-sm">
              3. Mapa y preguntas con fuentes
            </li>
          </ol>
        </section>

        <section className="rounded-3xl bg-stone-950 p-4 text-stone-100 shadow-xl">
          <p className="mb-3 text-sm text-stone-300">Vista rápida del flujo</p>
          <video
            className="aspect-video w-full rounded-2xl bg-stone-900 object-cover"
            controls
            preload="metadata"
            playsInline
          >
            <source src="/demo/travelmind-demo.webm" type="video/webm" />
          </video>
          <p className="mt-3 text-xs text-stone-400">
            Vídeo local de demo. También en{" "}
            <code className="text-stone-300">
              docs/demo/travelmind-demo.webm
            </code>
            .
          </p>
        </section>
      </main>
    </div>
  );
}
