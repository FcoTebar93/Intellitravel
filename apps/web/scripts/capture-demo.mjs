import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const outDir = resolve(import.meta.dirname, "../../../docs/demo");
await mkdir(outDir, { recursive: true });

const tripUrl =
  "http://localhost:5173/trips/5d0e7a1c-3b2f-4c68-9a41-6e7f8d9c0b1a";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto("http://localhost:5173/", {
  waitUntil: "domcontentloaded",
  timeout: 60_000,
});
await page.waitForTimeout(2_000);
await page.screenshot({ path: resolve(outDir, "01-inicio.png") });

await page.goto(tripUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
await page.waitForTimeout(3_000);
await page.screenshot({ path: resolve(outDir, "02-viaje.png") });
await page.screenshot({ path: resolve(outDir, "03-itinerario-y-mapa.png") });

const input = page.locator("#chat-message");
await input.fill("Cuentame sobre Kiyomizu-dera");
await page.getByRole("button", { name: "Enviar mensaje" }).click();
await page.waitForTimeout(5_000);
await page.screenshot({ path: resolve(outDir, "04-pregunta-sobre-lugar.png") });

await browser.close();
console.log(`Capturas en ${outDir}`);
