export type TripLoadView =
  | { kind: "none" }
  | { kind: "loading"; message: string }
  | { kind: "invalid-id"; message: string }
  | { kind: "not-found"; message: string };

export interface TripLoadInput {
  tripId: string | undefined;
  tripIdIsValid: boolean;
  isLoading: boolean;
  isError: boolean;
}

export const tripNotFoundMessage = "No se ha encontrado el viaje.";

/** Estado del viaje de la URL, compartido por chat e itinerario. */
export function toTripLoadView(input: TripLoadInput): TripLoadView {
  if (input.tripId === undefined) {
    return { kind: "none" };
  }
  if (!input.tripIdIsValid) {
    return {
      kind: "invalid-id",
      message:
        "El enlace del viaje no es válido. Revisa la dirección o empieza un viaje nuevo.",
    };
  }
  if (input.isLoading) {
    return { kind: "loading", message: "Cargando el viaje…" };
  }
  if (input.isError) {
    return {
      kind: "not-found",
      message: `${tripNotFoundMessage} Revisa el enlace o empieza un viaje nuevo.`,
    };
  }
  return { kind: "none" };
}
