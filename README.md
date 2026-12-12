# Faro · habla con tu cartera

Agente conversacional para que un cliente de banca privada (y su gestor) hable con su cartera de inversión.
Reto de incorporación de GPTadvisor · entrega el jueves 17 de diciembre de 2026 a las 23:59.

> Nombre provisional. Repo privado.

## Idea en una frase

Claude orquesta y explica; un motor determinista calcula. Cada cifra que ve el cliente lleva su fuente
(fila del Excel, página del PDF, precio con fecha y proveedor) y un auditor bloquea cualquier número sin evidencia.

## Estado

| Paso | Qué | Estado |
|---|---|---|
| 1 | Arquitectura y repo | ✅ |
| 2 | Motor determinista (FIFO, traspasos, rentabilidad, fiscalidad ES) | ✅ |
| 3 | Datos e ingesta (Supabase por capas, Excel/PDF nuevos) | ✅ esquema, material del reto e importador (`pnpm importar`) · 36 tests |
| 4 | Agente (herramientas, bucle con streaming, guardián, auditor de cifras) | ✅ `pnpm chat` · 73 tests con Claude simulado · falta la prueba con Claude real |
| 5 | Servidor MCP (stdio y HTTP) con las mismas herramientas y el mismo guardián | ✅ `pnpm mcp` · se prueba con una suscripción de Claude, ver [`docs/mcp.md`](docs/mcp.md) |
| 5 | Web: chat del cliente con fuentes, consola del gestor y `/api/mcp` | ✅ `pnpm web` · 88 tests · probada con Claude simulado (`FARO_CLAUDE=simulado`) |
| 6 | Evals, despliegue, vídeo y entrega | ⏳ |

## Documentos

- [`docs/arquitectura.html`](docs/arquitectura.html): arquitectura, hallazgos del material, herramientas, datos, ideas y plan.
- [`docs/decisiones.md`](docs/decisiones.md): registro de decisiones.
- [`docs/datos.md`](docs/datos.md): cómo entran los datos (bronze → silver → motor → gold).
- [`docs/mcp.md`](docs/mcp.md): el servidor MCP y cómo probar Faro desde Claude Desktop o Claude Code.
- [`AGENTS.md`](AGENTS.md): reglas para agentes de código que trabajen en el repo.
- [`CONTEXTO.md`](CONTEXTO.md): estado, cifras de referencia y siguiente paso, para retomar el trabajo con cualquier modelo.

## Stack previsto

Next.js (TypeScript) en Vercel · Supabase (Postgres + pgvector + Storage) · API de Claude con bucle propio
(Claude Opus 5.5 para razonar, Claude Haiku 5.5 para tareas baratas) · servidor MCP con las mismas herramientas.

## Estructura

```
src/               núcleo, paquete `faro`: motor/, ingesta/, herramientas/, agente/, mcp/
apps/web/          Next.js: chat del cliente, consola del gestor, /api/chat (SSE), /api/mcp
scripts/           CLI: importar, chat, mcp, mcp-http, herramienta
supabase/          migraciones por capa (ref, bronze, silver, gold, sec, agent) y semillas
tests/             vitest
evals/             preguntas doradas, adversariales y runner (paso 6)
docs/              arquitectura y decisiones
```
