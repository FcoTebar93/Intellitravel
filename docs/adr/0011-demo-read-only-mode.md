# ADR-0011: Modo demo de solo lectura

- Estado: Aceptada
- Fecha: 2026-12-03

## Contexto

[ADR-0003](./0003-no-auth-in-mvp.md) deja el MVP local sin autenticación. La checklist de privacidad ([10-privacy-and-demo-checklist.md](../10-privacy-and-demo-checklist.md)) exige no exponer escritura a Internet. Hace falta una vía concreta para enseñar o desplegar una demo pública (portfolio) sin implementar multiusuario completo, que sigue fuera de alcance.

El seed de Kioto (`pnpm --filter @travelmind/api db:seed`) ya ofrece un viaje e itinerario deterministas para lectura.

## Opciones consideradas

1. **Solo capturas / vídeo** — Cero riesgo de escritura, pero no hay demo interactiva desplegada.
2. **Auth completa (sesión / OAuth)** — Correcto para producción multiusuario; coste y alcance altos; contradice el aplazamiento de ADR-0003.
3. **Flag de entorno de solo lectura** — La API rechaza métodos de escritura; la UI abre el seed de Kioto (y lecturas permitidas). Sin cuentas ni aislamiento por usuario.
4. **API pública con rate limit pero escritura abierta** — Mitiga abuso ligero; no evita basura en la base ni consumo de cuota de proveedores.

## Decisión

Adoptar la opción 3 como camino oficial para demo pública mientras no exista auth.

Contrato previsto (implementación en Epic 7.1 de [11-professionalization-backlog.md](../11-professionalization-backlog.md)):

- Variable de entorno booleana (p. ej. `DEMO_READ_ONLY=true`) validada en la config de la API.
- Con el flag activo, rechazar con error tipado coherente (p. ej. `403` / código de dominio claro) todo `POST`, `PATCH`, `PUT` y `DELETE` que mute estado de dominio (viajes, itinerarios, mensajes, regeneraciones). Excepciones solo si un endpoint de escritura es estrictamente necesario para salud o métricas (ninguno en el MVP).
- Los `GET` (health, trip seed, places, map config, itinerary) siguen permitidos.
- La UI, si detecta modo demo (header/config o convención documentada), oculta o deshabilita acciones de escritura y enlaza al viaje seed de Kioto.
- El desarrollo local por defecto sigue con escritura abierta (`DEMO_READ_ONLY` ausente o `false`).
- Rate limiting inbound y Helmet (Epic 7.2) complementan este modo; no lo sustituyen.

Esta decisión **no** sustituye ADR-0003: sigue sin haber usuarios ni ownership. Auth mínima + aislamiento por usuario requiere un ADR posterior (Epic 10.1).

## Consecuencias

### Positivas

- Permite demo pública interactiva de lectura sin auth.
- Alinea código con la checklist de privacidad.
- Cambio acotado (middleware/guard + UX), reversible.

### Negativas / trade-offs

- La audiencia no puede “probar a crear un viaje” en la demo desplegada; hay que grabar ese flujo en vídeo/capturas o en local.
- Sin auth, cualquiera puede leer los datos expuestos del seed (aceptado para portfolio).
- Hay que mantener el seed idempotente y estable como superficie de demo.

## Revisión

Revisar si:

- Se necesita que visitantes creen viajes en la demo pública → entonces auth (Epic 10.1) o un sandbox efímero con ADR propio.
- Aparece abuso de lectura (scraping masivo) → endurecer rate limit / WAF, no reabrir escritura.
- El producto pasa a multiusuario real → este modo queda como perfil de despliegue “marketing/read-only”, no como sustituto de autorización.
