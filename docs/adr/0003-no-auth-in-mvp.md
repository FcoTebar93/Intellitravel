# ADR-0003: Sin autenticación en el MVP local

- Estado: Aceptada
- Fecha: 2026-11-30

## Contexto

El objetivo inicial es una demo reproducible para portfolio, no un servicio multiusuario en producción.

## Decisión

No implementar autenticación ni autorización multiusuario en el MVP local. La demo es un workspace de desarrollo. No exponer endpoints de escritura públicamente sin incorporar autenticación y autorización.

## Consecuencias

- Menor superficie de trabajo inicial.
- Los datos no están aislados por usuario.
- El despliegue público debe ser de solo lectura/demo o incorporar auth antes de permitir escrituras.
- La vía ligera para demo pública sin auth completa está en [ADR-0011](./0011-demo-read-only-mode.md) (modo solo lectura). Auth multiusuario sigue fuera de alcance hasta un ADR que extienda o sustituya esta decisión.
