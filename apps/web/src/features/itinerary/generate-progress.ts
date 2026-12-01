/** Mensajes de progreso en cliente mientras POST generate sigue abierto. */
const stages = [
  { afterMs: 0, label: "Buscando lugares cercanos…" },
  { afterMs: 8_000, label: "El asistente elige las paradas…" },
  { afterMs: 25_000, label: "Calculando trayectos a pie, bici y coche…" },
  {
    afterMs: 55_000,
    label: "Todavía trabajando: lugares o rutas pueden ir lentos…",
  },
] as const;

export function generateProgressLabel(elapsedMs: number): string {
  let label: string = stages[0]!.label;
  for (const stage of stages) {
    if (elapsedMs >= stage.afterMs) {
      label = stage.label;
    }
  }
  return label;
}

export function generateFailureMessage(code: string | undefined): string {
  switch (code) {
    case "PROVIDER_UNAVAILABLE":
      return "El servicio de lugares o rutas no responde. Espera un momento e inténtalo de nuevo.";
    case "PROVIDER_RATE_LIMITED":
      return "El proveedor externo ha limitado las peticiones. Espera un poco e inténtalo de nuevo.";
    case "ITINERARY_VALIDATION_FAILED":
      return "No se ha podido armar un itinerario con los datos del viaje (destino o lugares).";
    default:
      return "No se ha podido generar el itinerario. Inténtalo de nuevo.";
  }
}
