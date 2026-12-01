import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const workspaceRoot = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  envDir: workspaceRoot,
  envPrefix: "VITE_",
  plugins: [react(), tailwindcss()],
  // MapLibre v6 ships a module worker; prebundling it breaks the worker URL in dev.
  optimizeDeps: {
    exclude: ["maplibre-gl"],
  },
});
