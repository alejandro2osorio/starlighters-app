# Starlighters App

Dashboard local de Starlighters Studios. Fase 1A: servidor, base de datos e interfaz vacía.
Especificación: `starlighters_studios/Starlighters Studios – Especificación Fase 1 y arquitectura del Dashboard.md`.

## Requisitos
Node 24 o superior y pnpm.

## Arrancar
```
pnpm install
pnpm start      # compila la interfaz y abre http://127.0.0.1:3000
```
Desarrollo con recarga: `pnpm dev` (interfaz en http://127.0.0.1:5173).

## Datos
La base de datos se crea en `%APPDATA%\StarlightersApp\starlighters.db` (se cambia con `STARLIGHTERS_DATA_DIR`). Nada se guarda en este repositorio.

## Pruebas
`pnpm test` y `pnpm typecheck`.
