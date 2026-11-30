import { Link } from "react-router";
import { HealthStatus } from "../features/health/HealthStatus.js";
import { toHealthView } from "../features/health/health-view.js";
import { useHealth } from "../features/health/use-health.js";

export function HomePage() {
  const health = useHealth();
  const state = health.isPending
    ? "pending"
    : health.isError
      ? "error"
      : "success";
  const view = toHealthView(state, health.data);

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-semibold">TravelMind</h1>
      <HealthStatus view={view} />
      <Link className="underline" to="/trips/new">
        Crear un viaje
      </Link>
    </main>
  );
}
