# Starlighters App

Dashboard local de Starlighters Studios. Hecho: 1A (servidor, base de datos, interfaz base), 1B (agentes, chat, motor Claude con tope), 1C (conectores), 1D (mensajería entre agentes y Bandeja), 1E (flujo, aprobaciones y salidas) y el rediseño del frontend. Sigue: manual de marca de «Susurros de lo invisible», Piper y la fase 1F (primer video real).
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

## Conectores (1C)
FFmpeg (montaje y render, NVENC si funciona), Piper (voz local) y Whisper (subtítulos) se detectan solos; la pantalla Conectores muestra cómo instalar lo que falte. Todos nacen desactivados. Las tareas pesadas pasan por una cola de una en una, con límite de tiempo y botón Cancelar. Los conectores solo escriben en la carpeta de salidas (`%APPDATA%\StarlightersApp\salidas`, se cambia en Ajustes).

## Mensajería y Bandeja (1D)
En el chat, el modo Orden envía la orden a Andrés, que la reparte con mensajes (orden, pregunta, resultado, observación); solo Andrés da órdenes. Cada orden es un hilo con tareas (pendiente, en curso, entregada, devuelta, bloqueada) que se ve en Conversaciones (solo lectura). La Bandeja reúne resultados, preguntas de los agentes y avisos. Frenos: máximo de mensajes por hilo y de pasos encadenados (en Ajustes), 2 devoluciones por tarea, tope mensual antes de cada llamada, detección de bucles y el botón Parar todo, que corta al instante hasta pulsar Reanudar.

## Flujo y aprobaciones (1E)
En Producción, **Nuevo video** (tema y canal) arranca la etapa 1. Cada etapa (plan, guion, muestra de voz, video final, publicación) termina en una aprobación del dueño y la siguiente no arranca sin ella; ningún agente puede aprobar. En Bandeja → Aprobaciones (o desde Inicio y Producción) se ve qué se aprueba, quién lo pide, el costo hasta ahora y la vista previa: **Aprobar**, **Pedir cambios** con comentario (vuelve al agente; máximo 2 por etapa) o **Pausar**. El registro de aprobaciones no se edita ni se borra. Si un permiso tiene «Exige aprobación», el uso de ese conector espera tu decisión. Aprobar la publicación no sube nada: YouTube sigue desactivado. Parar todo cancela también lo pendiente; **Retomar** en Producción lo vuelve a pedir sin gastar. En Bandeja → Salidas, **Descargar** guarda el archivo en `<carpeta de salidas>\descargas` y **Descartar** no borra nada salvo que lo confirmes.

## Interfaz
Tema oscuro con menú plegable, chat de ancho ajustable y panel de detalle. Ctrl+K abre el buscador rápido y «/» lleva al buscador de cada lista. Se pueden decidir varias aprobaciones a la vez; antes de gastar, borrar o cambiar permisos se pide confirmación. Solo las preferencias visuales (menú, chat) se guardan en el navegador. Lo que aún no tiene servidor aparece como «Pronto» (lista en `CLAUDE.md`).

## Datos
La base de datos se crea en `%APPDATA%\StarlightersApp\starlighters.db` (se cambia con `STARLIGHTERS_DATA_DIR`). Nada se guarda en este repositorio.

## Gestión de datos
En Producción, Conversaciones y Bandeja → Salidas: selección múltiple, **Archivar** (se deshace; filtro «Archivados» para ver y restaurar) y **Borrar…** definitivo (dice cuántos elementos caen y pide confirmar). El chat tiene «Borrar conversación». En Ajustes → Datos: chats por agente, **Reiniciar datos de prueba** (escribiendo BORRAR) y el registro de lo borrado (tabla `borrados`). Nada en curso se archiva ni se borra: primero se cancela. `gastos` y `aprobaciones` no se tocan nunca: si algo borrado sigue referenciado por ellas, su fila queda vacía y oculta («eliminado»). Los archivos solo se borran si se marca la casilla, y solo dentro de la carpeta de salidas.

## Pruebas
`pnpm test` y `pnpm typecheck`.
