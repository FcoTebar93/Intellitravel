# 08 — Cómo dirigir Cursor Agent / Composer

## Principio operativo

Cursor debe trabajar como un desarrollador que conoce el repositorio, no como un generador de código que intenta terminar el producto en una única respuesta.

## Reglas

- `AGENTS.md`: instrucciones generales de colaboración.
- `.cursor/rules/*.mdc`: restricciones persistentes y especializadas por ámbito.
- `.cursor/agents/*.md`: subagentes de backend, frontend y verificación.
- `.cursor/skills/*/SKILL.md`: flujos de trabajo bajo demanda.
- `docs/`: especificación y decisiones del producto.

No copies toda la documentación en las reglas globales. Las reglas deben ser cortas; los detalles viven en `docs/` y las skills se cargan cuando son relevantes.

## Uso recomendado de subagentes

- El agente principal planifica y coordina.
- `backend-engineer` trabaja en slices de API claramente delimitados.
- `frontend-engineer` trabaja en slices de UI claramente delimitados.
- `verifier` revisa de forma independiente, sin escribir.

No ejecutar dos subagentes que editen el mismo archivo o módulo en paralelo. Evitar delegación si el cambio es pequeño.

## Flujo para cada tarea

1. Escribe/elige una historia de `docs/01-mvp-scope.md` o crea una especificación con `docs/templates/feature-spec-template.md`.
2. Pide a Agent que lea los documentos relacionados y proponga un plan de pocos pasos.
3. Revisa el plan; corrige supuestos antes de que edite.
4. Implementa un slice vertical pequeño, no una capa completa desconectada.
5. Ejecuta tests y typecheck.
6. Pide al `verifier` que inspeccione el diff y pruebe los criterios de aceptación.
7. Actualiza documentación y ADR si es necesario.

## Prompts que funcionan mejor

Sé explícito con:
- Historia y resultado esperado.
- Archivos/módulos permitidos o afectados.
- Restricciones arquitectónicas.
- Criterios de aceptación.
- Tests esperados.
- Lo que queda fuera de alcance.

Evita instrucciones vagas como "haz todo el backend" o "mejora el proyecto".

## Cuando Composer quiera hacer demasiado

Pídele que pare y devuelva:
1. cambios imprescindibles para el objetivo actual;
2. cambios opcionales que está proponiendo;
3. riesgos;
4. plan mínimo.

No aceptar dependencias o infraestructura por comodidad del modelo.
