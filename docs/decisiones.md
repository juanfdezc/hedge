# Registro de decisiones

Formato: fecha · decisión · por qué.

## 2026-12-12

1. **Nombre provisional: Faro.**
2. **Stack: Next.js + Supabase, desplegado en Vercel.** TypeScript de punta a punta; Postgres con RLS, pgvector y Storage; mismo patrón de capas que Vellum (ref, bronze, silver, gold, sec).
3. **Bucle del agente propio sobre la API de Claude** (no Managed Agents). Latencia baja en chat, streaming, registro de cada llamada para auditoría, mismas herramientas para el chat y el MCP.
4. **El LLM no hace aritmética.** Todas las cifras salen de un motor determinista con tests; un auditor de cifras revisa la respuesta antes de enviarla.
5. **El agente informa y también puede proponer cambios.** Las propuestas no se ejecutan: el cliente las envía a su gestor, que las aprueba, edita o rechaza desde su consola (modelo "humano en el bucle", compatible con MiFID II).
6. **Dos usuarios: cliente y gestor.** El cliente ve sus carteras; el gestor ve todas las de sus clientes, las alertas y la bandeja de propuestas.
7. **Perfil "3/7" del informe PDF = Moderado** para compararlo con las carteras modelo del comité.
8. **Referencias de UI/UX: tuyo.com y los dashboards de Vellum.**
9. **Prototipo de UI** en un canvas de diseño (privado): chat del cliente (web y móvil), consola del gestor y cómo se implementa. Lenguaje visual: blanco con rejilla de puntos, tinta casi negra, un acento lima, Geist y Geist Mono.
10. **Ciclo de una propuesta:** borrador (Faro) → enviada (cliente) → en revisión (gestor) → aprobada, cambiada o rechazada → ejecutada en el banco por el gestor. Cada paso guarda quién, cuándo y con qué cifras.
11. **El agente responde en bloques tipados** (texto, cifra con cita, barras, tabla, propuesta, aviso) que pinta la interfaz; el modelo no escribe HTML.
