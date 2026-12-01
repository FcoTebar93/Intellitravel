/**
 * Puertos propios del E2E: no chocan con `pnpm dev` (3000/5173), así que el
 * test nunca reutiliza un servidor de desarrollo con proveedores reales.
 */
export const API_PORT = 3210;
export const WEB_PORT = 5210;
export const API_BASE_URL = `http://localhost:${API_PORT}/api/v1`;
export const WEB_BASE_URL = `http://localhost:${WEB_PORT}`;

/** Todo local: sin red, sin claves y sin tiles. */
export const mockProviderEnv: Record<string, string> = {
  PROVIDER_MODE: "mock",
  LLM_PROVIDER: "mock",
  GEOCODING_PROVIDER: "mock",
  PLACES_PROVIDER: "mock",
  ROUTING_PROVIDER: "mock",
  GEMINI_API_KEY: "",
  GEMINI_MODEL: "",
  GROQ_API_KEY: "",
  GROQ_MODEL: "openai/gpt-oss-20b",
  MAP_STYLE_URL: "",
  OVERPASS_ENDPOINTS: "",
};
