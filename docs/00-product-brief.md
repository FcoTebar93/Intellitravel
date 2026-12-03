# 00 — Product brief

## Visión

TravelMind es un guía turístico digital que combina conversación contextual, descubrimiento de lugares, planificación de itinerarios y visualización de recorridos.

No pretende competir con Google Maps como motor cartográfico. Su valor diferencial es traducir intereses personales en una experiencia de viaje contextualizada y organizada.

## Usuarios objetivo

- Personas que preparan una escapada o viaje cultural.
- Viajeros que desean comprender la historia, cultura o contexto de un lugar.
- Personas que quieren adaptar el plan cuando cambian sus preferencias.

## Problema

Planificar un viaje obliga a alternar entre buscadores, blogs, mapas, horarios, notas y aplicaciones de rutas. La información suele estar fragmentada y no siempre se adapta a los intereses concretos del viajero.

## Propuesta de valor

Un único espacio donde el usuario puede:

1. Preguntar por un destino o lugar.
2. Explicar cuánto tiempo tiene y qué le interesa.
3. Recibir preguntas para completar la información que falta.
4. Obtener una propuesta de itinerario con lugares identificables.
5. Ver los lugares y tramos en un mapa.
6. Entender por qué se recomienda cada lugar.
7. Modificar la propuesta conversando con el asistente.

## Principios de producto

- **Utilidad antes que autonomía:** el agente propone; el usuario conserva el control.
- **Datos antes que prosa:** los lugares y las rutas deben proceder de proveedores o cálculos verificables.
- **Transparencia:** diferenciar datos confirmados, estimaciones e información desconocida.
- **Coste cero por defecto:** la aplicación debe poder ejecutarse en modo mock sin claves ni facturación.
- **Proveedor sustituible:** evitar dependencia estructural de un solo LLM o API cartográfica.
- **Privacidad por diseño:** pedir la mínima información y no activar geolocalización sin consentimiento.

## Métrica de éxito del portfolio

Una persona que no conoce el repositorio debe poder levantarlo localmente siguiendo el README, crear un viaje de demostración, generar un itinerario, visualizar rutas, consultar un lugar y ejecutar los tests sin contratar servicios.

## No objetivos

TravelMind no será inicialmente una OTA ni una agencia de viajes. No reservará hoteles, vuelos, restaurantes o entradas; no gestionará pagos; no prometerá información oficial de apertura; no sustituirá una aplicación de navegación giro a giro.
