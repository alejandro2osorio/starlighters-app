# Starlighters App

Dashboard local de Starlighters Studios. Hecho: 1A (servidor, base de datos, interfaz base) y 1B (agentes, chat, motor Claude con tope).
Especificación: `starlighters_studios/Starlighters Studios – Especificación Fase 1 y arquitectura del Dashboard.md`. Reglas de construcción: `CLAUDE.md`.

## Requisitos
Node 24 o superior y pnpm.

## Arrancar
```
pnpm install
pnpm start      # compila la interfaz y abre http://127.0.0.1:3000
```
Desarrollo con recarga: `pnpm dev` (interfaz en http://127.0.0.1:5173).

## Motor
En Ajustes se pega la clave de API de Anthropic; se guarda en el Administrador de credenciales de Windows (servicio `StarlightersApp`). Modelo por defecto: Claude Haiku 5.5. Tope mensual por defecto: 5 USD. Los precios usados para calcular el costo están en `src/server/llm/precios.ts`.

## Datos
La base de datos se crea en `%APPDATA%\StarlightersApp\starlighters.db` (se cambia con `STARLIGHTERS_DATA_DIR`). Nada se guarda en este repositorio.

## Pruebas
`pnpm test` y `pnpm typecheck`.
