# ADR-0001: Monolito modular

- Estado: Aceptada
- Fecha: 2026-11-30

## Contexto

TravelMind es un proyecto individual de portfolio y el MVP tiene un único flujo principal. Los microservicios añadirían despliegue, observabilidad y comunicación distribuida sin resolver una necesidad actual.

## Decisión

Construir `apps/api` como monolito modular NestJS. Mantener fronteras de módulo, puertos y adaptadores para permitir extraer componentes más adelante si existe necesidad real.

## Consecuencias

Positivas:
- Menos coste de desarrollo y despliegue.
- Debugging local sencillo.
- Transacciones y consistencia más simples.
- Se puede demostrar diseño modular sin complejidad operativa.

Negativas:
- El despliegue escala como una unidad.
- Las fronteras de módulo requieren disciplina.

## Revisión

Revisar solo si un módulo requiere despliegue, escalado o ciclo de vida independiente por motivos medibles.
