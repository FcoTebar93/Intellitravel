import { Link, useNavigate } from "react-router";
import { HealthStatus } from "../health/HealthStatus.js";
import { toHealthView } from "../health/health-view.js";
import { useHealth } from "../health/use-health.js";
import { useAppConfig } from "../app-config/use-app-config.js";
import { useDeleteTrip, useTrips } from "./use-trips.js";

const paceLabel = {
  relaxed: "Relajado",
  balanced: "Equilibrado",
  intensive: "Intenso",
} as const;

export function TripsListPage() {
  const navigate = useNavigate();
  const trips = useTrips();
  const remove = useDeleteTrip();
  const health = useHealth();
  const appConfig = useAppConfig();
  const demoReadOnly = appConfig.data?.demoReadOnly === true;
  const healthView = toHealthView(
    health.isPending ? "pending" : health.isError ? "error" : "success",
    health.data,
  );

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#e8f0f2_0%,_#d7e2e8_45%,_#c9d5dc_100%)] text-stone-900">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-4">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            TravelMind
          </Link>
          <h1 className="text-sm font-medium text-stone-500">Tus viajes</h1>
        </div>
        <HealthStatus view={healthView} />
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-6 pb-16">
        <div className="flex flex-wrap gap-3">
          {!demoReadOnly ? (
            <Link
              to="/trips/new"
              className="rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-stone-800"
            >
              Crear viaje
            </Link>
          ) : null}
          <Link
            to="/"
            className="rounded-full border border-stone-400 bg-white/80 px-5 py-2.5 text-sm font-medium text-stone-800"
          >
            Inicio
          </Link>
        </div>

        {trips.isPending ? (
          <p className="text-sm text-stone-600" role="status">
            Cargando viajes…
          </p>
        ) : null}
        {trips.isError ? (
          <p className="text-sm text-red-700" role="alert">
            No se han podido cargar los viajes.
          </p>
        ) : null}
        {trips.data && trips.data.trips.length === 0 ? (
          <p className="rounded-3xl bg-white/80 p-6 text-sm leading-6 text-stone-700 shadow-sm">
            Todavía no hay viajes.{" "}
            {demoReadOnly
              ? "Abre la demo de Kioto desde el inicio."
              : "Crea uno para empezar a planificar."}
          </p>
        ) : null}

        <ul className="space-y-3">
          {trips.data?.trips.map((trip) => (
            <li
              key={trip.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-white/90 px-5 py-4 shadow-sm"
            >
              <div>
                <p className="font-medium">
                  {trip.destinationName ?? trip.destinationQuery}
                </p>
                <p className="text-sm text-stone-600">
                  {trip.durationDays} días · {paceLabel[trip.pace]} ·{" "}
                  {trip.interests.slice(0, 3).join(", ")}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-full bg-teal-700 px-4 py-2 text-sm text-white"
                  onClick={() => {
                    void navigate(`/trips/${trip.id}`);
                  }}
                >
                  Abrir
                </button>
                {!demoReadOnly ? (
                  <button
                    type="button"
                    className="rounded-full border border-stone-300 px-4 py-2 text-sm text-stone-700 disabled:opacity-50"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `¿Borrar el viaje a ${trip.destinationName ?? trip.destinationQuery}?`,
                        )
                      ) {
                        remove.mutate(trip.id, {
                          onSuccess: () => {
                            if (window.location.pathname.includes(trip.id)) {
                              void navigate("/trips");
                            }
                          },
                        });
                      }
                    }}
                  >
                    Borrar
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
