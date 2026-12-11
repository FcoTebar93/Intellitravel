import { expect, test } from "@playwright/test";
import { API_BASE_URL } from "./constants.js";

// Flujo feliz con proveedores mock: salud → crear viaje → abrir → generar
// itinerario → ver panel y mapa → preguntar por un lugar. Los datos entran por
// la API y la UI se comprueba con aserciones; del mapa solo se comprueba que
// existe su contenedor tras abrir la sección «Mapa», no que carguen teselas.
test("crear, planificar, ver el itinerario y preguntar", async ({
  page,
  request,
}) => {
  const health = await request.get(`${API_BASE_URL}/health`);
  expect(health.ok()).toBe(true);

  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Un guía digital que convierte intereses en un viaje organizado",
    }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Probar" }).click();
  await page.getByRole("link", { name: "Crear tu viaje" }).click();
  await expect(page.getByRole("link", { name: "Intellitravel" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Asistente" })).toBeVisible();

  // Crear un viaje por la API. El geocoding mock no devuelve coordenadas, por
  // lo que este viaje solo sirve para comprobar que se crea y se abre.
  const created = await request.post(`${API_BASE_URL}/trips`, {
    data: {
      destinationQuery: "Valencia",
      durationDays: 2,
      interests: ["museos"],
      pace: "balanced",
      transportMode: "walking",
    },
  });
  expect(created.status()).toBe(201);
  const createdTrip = (await created.json()) as { id: string };
  await page.goto(`/trips/${createdTrip.id}`);
  await expect(page.getByText("2 días · Equilibrado · A pie")).toBeVisible();
  // El mapa vive en su propia sección del workspace (no montada en Asistente).
  await page.getByRole("button", { name: "Mapa" }).click();
  await expect(page.getByRole("region", { name: "Mapa" })).toBeVisible();

  // Viaje con coordenadas, sembrado por el global setup.
  const tripId = process.env.E2E_TRIP_ID;
  expect(tripId).toBeTruthy();
  await page.goto(`/trips/${tripId}`);
  // El destino se muestra como texto en el panel Trayecto (no como heading).
  await expect(page.getByText("Kyoto, Japan", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Todavía no hay itinerario para este viaje."),
  ).toBeVisible();

  const generated = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/trips/${tripId}/itineraries/generate`) &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Generar itinerario" }).click();
  expect((await generated).ok()).toBe(true);

  await expect(page.getByText("Día 1 · Day 1")).toBeVisible();
  await expect(page.getByText("Kiyomizu-dera").first()).toBeVisible();
  await expect(page.getByText(/Revisión 1/)).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Avisos del itinerario" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mapa" }).click();
  await expect(page.getByRole("region", { name: "Mapa" })).toBeVisible();

  // Preguntar por un lugar del plan; responde el LLM mock con datos del lugar.
  await page.getByRole("button", { name: "Asistente" }).click();
  await page
    .getByLabel("Mensaje para el asistente")
    .fill("Cuéntame sobre Kiyomizu-dera");
  const answered = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/trips/${tripId}/messages`) &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Enviar mensaje" }).click();
  const reply = await answered;
  expect(reply.ok()).toBe(true);
  const body = (await reply.json()) as { provider: string; reply: string };
  expect(body.provider).toBe("mock");
  expect(body.reply.length).toBeGreaterThan(0);

  await expect(
    page.locator("ol[aria-live='polite'] > li").last(),
  ).toContainText("Kiyomizu-dera");
});
