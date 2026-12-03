# ADR-0008: Groq como modelo de lenguaje opcional

- Estado: Aceptada
- Fecha: 2026-12-01

## Contexto

Gemini en el nivel gratuito se agota con facilidad en la demo. Hace falta otro adaptador de API gratuita detrás del mismo puerto `LanguageModel`, sin tocar mapas ni lugares.

## Decisión

Añadir `LLM_PROVIDER=groq` (y `PROVIDER_MODE=groq`) con `GROQ_API_KEY` y `GROQ_MODEL` (por defecto `openai/gpt-oss-20b`). El adaptador usa Chat Completions de Groq y JSON Schema estricto para clasificación y propuesta de itinerario. `mock` y `gemini` siguen disponibles.

## Consecuencias

- Los contratos de proveedor de LLM incluyen `groq`.
- El cupo gratuito es por organización y por modelo; un 429 cae al camino determinista.
- No se usa el SDK de Cursor ni la API de Grok de xAI para este puerto.
