# ADR-0009: Extractos de sitios oficiales de museos (allowlist)

- Estado: Aceptada
- Fecha: 2026-12-01

## Contexto

Preguntas sobre exposiciones actuales no caben en Wikipedia ni en el conocimiento del LLM sin alucinar. Hace falta evidencia fresca y enlazable, sin abrir una búsqueda web libre.

## Decisión

Añadir un puerto `OfficialSiteProvider` (`mock` | `http`) que solo descarga páginas de exposiciones de museos en una allowlist curada. El extracto se sanea, se trata como dato no confiable y se pasa a `explainPlace` junto con la URL. Si no hay extracto, el modelo debe declarar insuficiencia; no inventa la muestra en curso.

## Consecuencias

- Ampliar la lista implica revisar dominio y URL a mano.
- El scrape es frágil ante cambios de HTML; un fallo deja `officialSite` vacío.
- Fuera de alcance: restaurantes, menús y sitios no listados.
- Relacionado: [ADR-0010](./0010-bounded-place-web-enrichment.md) añade scrape genérico del `website` del POI además de esta allowlist.
