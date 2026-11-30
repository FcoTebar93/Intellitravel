import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { TripApiError } from "./trip-api.js";
import { firstTripFormError, type TripFormValues } from "./trip-form.js";
import { useCreateTrip } from "./use-create-trip.js";

const fieldMessage: Record<string, string> = {
  destinationQuery: "El destino es obligatorio.",
  durationDays: "La duración tiene que ser un número entero entre 1 y 7.",
  interests: "Indica entre 1 y 12 intereses.",
  freeTextPreferences: "Las preferencias no pueden superar 500 caracteres.",
  pace: "El ritmo tiene que ser relajado, equilibrado o intenso.",
};

const initialValues: TripFormValues = {
  destinationQuery: "",
  durationDays: "3",
  interests: "",
  freeTextPreferences: "",
  pace: "balanced",
};

export function CreateTripPage() {
  const navigate = useNavigate();
  const createTrip = useCreateTrip();
  const [values, setValues] = useState(initialValues);
  const [formError, setFormError] = useState<string | null>(null);

  function update(field: keyof TripFormValues, value: string): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsed = firstTripFormError(values);
    if (!parsed.success) {
      setFormError(fieldMessage[parsed.field] ?? parsed.message);
      return;
    }

    setFormError(null);
    createTrip.mutate(parsed.data, {
      onSuccess: (trip) => {
        void navigate(`/trips/${trip.id}`);
      },
    });
  }

  const requestError =
    createTrip.error instanceof TripApiError
      ? createTrip.error.body.error.message
      : createTrip.isError
        ? "No se ha podido crear el viaje."
        : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-6 px-6 py-10">
      <Link className="underline" to="/">
        Inicio
      </Link>
      <h1 className="text-3xl font-semibold">Crear un viaje</h1>
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <label className="flex flex-col gap-1" htmlFor="destination">
          Destino
          <input
            id="destination"
            className="rounded border border-stone-400 bg-white px-3 py-2"
            value={values.destinationQuery}
            maxLength={200}
            onChange={(event) => {
              update("destinationQuery", event.target.value);
            }}
          />
        </label>
        <label className="flex flex-col gap-1" htmlFor="duration">
          Días
          <select
            id="duration"
            className="rounded border border-stone-400 bg-white px-3 py-2"
            value={values.durationDays}
            onChange={(event) => {
              update("durationDays", event.target.value);
            }}
          >
            {["1", "2", "3", "4", "5", "6", "7"].map((day) => (
              <option key={day} value={day}>
                {day}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1" htmlFor="interests">
          Intereses
          <input
            id="interests"
            className="rounded border border-stone-400 bg-white px-3 py-2"
            value={values.interests}
            onChange={(event) => {
              update("interests", event.target.value);
            }}
          />
          <span className="text-sm text-stone-600">
            Sepáralos con comas. Máximo 12.
          </span>
        </label>
        <label className="flex flex-col gap-1" htmlFor="preferences">
          Preferencias
          <textarea
            id="preferences"
            className="rounded border border-stone-400 bg-white px-3 py-2"
            value={values.freeTextPreferences}
            maxLength={500}
            onChange={(event) => {
              update("freeTextPreferences", event.target.value);
            }}
          />
        </label>
        <label className="flex flex-col gap-1" htmlFor="pace">
          Ritmo
          <select
            id="pace"
            className="rounded border border-stone-400 bg-white px-3 py-2"
            value={values.pace}
            onChange={(event) => {
              update("pace", event.target.value);
            }}
          >
            <option value="relaxed">Relajado</option>
            <option value="balanced">Equilibrado</option>
            <option value="intensive">Intenso</option>
          </select>
        </label>
        <p>El desplazamiento de esta versión es a pie.</p>
        {formError ? <p role="alert">{formError}</p> : null}
        {requestError ? <p role="alert">{requestError}</p> : null}
        <button
          className="rounded bg-stone-900 px-4 py-2 text-white disabled:opacity-60"
          type="submit"
          disabled={createTrip.isPending}
        >
          {createTrip.isPending ? "Guardando…" : "Guardar viaje"}
        </button>
      </form>
    </main>
  );
}
