# ADR-0021: SERP acotado para Travel Knowledge Base

- Estado: Aceptada
- Fecha: 2026-12-09
- Relacionado: [ADR-0018](./0018-serp-hybrid-deferred.md), [ADR-0020](./0020-travel-knowledge-base.md)
- Efecto sobre ADR-0018: **supersede parcial** — SERP deja de estar diferido para el builder KB y la recuperación ante insuficiencia; packs curatoriales dejan de ser la fuente de producción.

## Contexto

ADR-0018 aplazó SERP y cubrió huecos demo con packs Kioto. La Travel KB exige fuentes externas reales y la capacidad de investigar cuando el corpus no basta. Los packs no escalan a destinos arbitrarios y enmascaran fallos de proveedor.

## Opciones consideradas

1. **Mantener packs como fuente de producción** — Auditable offline; no cumple el requisito de investigación real.
2. **Crawl abierto / scraping indiscriminado** — Alto riesgo ToS, spam SEO y coste.
3. **Puerto `WebSearchProvider` acotado** (Tavily/Brave + mock) con límites por build/turno, saneado y persistencia selectiva.

## Decisión

Adoptar la opción 3.

- Env: `WEB_SEARCH_PROVIDER=mock|tavily|brave` (default `mock`).
- Claves solo en `.env` (`TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`).
- Uso permitido:
  1. Knowledge Builder (descubrimiento de páginas oficiales / contexto de destino).
  2. Tool del agente cuando el retrieval persistido es insuficiente.
- Límites configurables: máximo de búsquedas por build y por turno de agente.
- Resultados saneados como dato no confiable; sin ejecutar instrucciones del contenido.
- Persistencia opcional solo si el resultado es útil y ligado al viaje.
- Prioridad de fuentes: oficial/institucional > proveedor estructurado > Wikipedia/Wikidata > otros resultados contrastables.
- Topic packs: `TOPIC_PACK_PROVIDER=none|fixture`; `fixture` solo para tests/demo controlada.

## Consecuencias

### Positivas

- Cobertura multi-destino sin hardcode Kioto.
- Intercambiable vía puerto; tests sin red.

### Negativas / trade-offs

- Coste y cuota de SERP en entornos live.
- Riesgo de ruido SEO; hace falta ranking/validación de dominio.

## Revisión

Revisar proveedor concreto, topes y política de persistencia si la tasa de insuficiencia o el coste por viaje son inaceptables.
