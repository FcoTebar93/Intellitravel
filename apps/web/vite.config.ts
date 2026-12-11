import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import createCesiumPlugin from "vite-plugin-cesium";

const workspaceRoot = fileURLToPath(new URL("../..", import.meta.url));
const cesiumPlugin = (
  createCesiumPlugin as unknown as (options?: {
    rebuildCesium?: boolean;
  }) => import("vite").Plugin
)();

export default defineConfig({
  envDir: workspaceRoot,
  envPrefix: "VITE_",
  plugins: [react(), tailwindcss(), cesiumPlugin],
  // Same-origin /api in dev (and via a public tunnel) avoids CORS and dual tunnels.
  // host true: listen on IPv4 too (Windows often binds Vite to ::1 only).
  // allowedHosts: Cloudflare quick tunnels send a *.trycloudflare.com Host header.
  server: {
    host: true,
    allowedHosts: [".trycloudflare.com", ".loca.lt"],
    proxy: {
      "/api": {
        // Override when 3000 is taken (e.g. Grafana): VITE_API_PROXY_TARGET=http://127.0.0.1:3010
        target: process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
  // MapLibre v6 ships a module worker; prebundling it breaks the worker URL in dev.
  optimizeDeps: {
    exclude: ["maplibre-gl"],
  },
});
