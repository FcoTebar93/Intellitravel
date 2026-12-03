import type { HealthView } from "./health-view.js";

const messages: Record<HealthView["kind"], string> = {
  loading: "Comprobando el servicio…",
  ok: "El servicio y la base de datos responden.",
  degraded: "La API está en marcha y la base de datos no responde.",
  "network-error": "No se ha podido contactar con la API.",
};

export function HealthStatus({
  view,
  className,
}: {
  view: HealthView;
  className?: string;
}) {
  const toneClass =
    view.kind === "network-error" ? "text-red-700" : "text-stone-600";
  return (
    <p
      role={view.kind === "network-error" ? "alert" : "status"}
      className={className ?? `text-sm ${toneClass}`}
    >
      {messages[view.kind]}
    </p>
  );
}
