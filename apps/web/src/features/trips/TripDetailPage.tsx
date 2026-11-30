import { Link, useParams } from "react-router";
import { TripApiError } from "./trip-api.js";
import { useTrip } from "./use-trip.js";

const paceLabel = {
  relaxed: "Relajado",
  balanced: "Equilibrado",
  intensive: "Intenso",
} as const;

export function TripDetailPage() {
  const { tripId } = useParams();
  const trip = useTrip(tripId);

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-4 px-6 py-10">
      <Link className="underline" to="/trips/new">
        Crear otro viaje
      </Link>
      <h1 className="text-3xl font-semibold">Viaje</h1>
      {trip.isPending ? <p role="status">Cargando el viaje…</p> : null}
      {trip.isError ? (
        <p role="alert">
          {trip.error instanceof TripApiError
            ? "No se ha encontrado el viaje."
            : "No se ha podido cargar el viaje."}
        </p>
      ) : null}
      {trip.data ? (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
          <dt>Destino</dt>
          <dd>{trip.data.destinationQuery}</dd>
          <dt>Días</dt>
          <dd>{trip.data.durationDays}</dd>
          <dt>Intereses</dt>
          <dd>{trip.data.interests.join(", ")}</dd>
          <dt>Ritmo</dt>
          <dd>{paceLabel[trip.data.pace]}</dd>
          <dt>Preferencias</dt>
          <dd>
            {trip.data.freeTextPreferences.length > 0
              ? trip.data.freeTextPreferences
              : "Sin preferencias adicionales."}
          </dd>
          <dt>Desplazamiento</dt>
          <dd>A pie</dd>
        </dl>
      ) : null}
    </main>
  );
}
