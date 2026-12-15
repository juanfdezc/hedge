# Conformidad MCP

2026-12-15 20:09 UTC · 53 s · `pnpm conformidad` · decisión 64

**Todos los «debe» pasan** por todas las vías.

## memoria · en este proceso

Clientes: lucia-m (asesorada; 45 herramientas) · pablo-r (no_asesorada; 42 herramientas) · cliente-b (asesorada, discrecional, no_asesorada; 41 herramientas) · diego-s (no_asesorada, por su cuenta; 33 herramientas)

| | Comprobación | Nivel | Resultado | Regla |
|---|---|---|---|---|
| ✓ | Se presenta: nombre, versión, herramientas, prompts e instrucciones (`inicio`) | debe | faro 2026.12.13.3, con instrucciones (1897 caracteres) | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-11-25 la recibe (`version.2025-11-25`) | debe | responde 2025-11-25 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-06-18 la recibe (`version.2025-06-18`) | debe | responde 2025-06-18 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-03-26 la recibe (`version.2025-03-26`) | debe | responde 2025-03-26 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2024-11-05 la recibe (`version.2024-11-05`) | debe | responde 2024-11-05 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2024-10-07 la recibe (`version.2024-10-07`) | debe | responde 2024-10-07 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | A una versión que no conoce responde con otra que sí (`version.desconocida`) | debe | responde 2025-11-25 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Contesta al ping (`ping`) | debe | responde | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Cada inputSchema es un JSON Schema válido (2020-12) (`herramientas.esquemas`) | debe | 46 esquemas compilan | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Nombres de 1 a 128 caracteres (letras, dígitos, _, - y .), sin repetir (`herramientas.nombres`) | deberia | 46 nombres distintos y válidos | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Cada herramienta dice para qué sirve (el modelo elige por la descripción) (`herramientas.descripciones`) | deberia | todas tienen al menos una frase | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Solo lectura donde no se escribe nada; las que escriben, sin esa marca; olvidar un objetivo, destructiva (`herramientas.anotaciones`) | debe | escriben: crear_propuesta, derivar_a_gestor, pedir_cita, apuntar_objetivo, olvidar_objetivo, apuntar_vigia, quitar_vigia; las demás, de solo lectura | contrato de Hedge (AGENTS.md y docs/decisiones.md); significado de readOnlyHint: Claude Code, MCP |
| ✓ | El resultado estructurado también va como JSON en texto (para harnesses que solo leen texto) (`llamada.texto`) | deberia | 25 herramientas: el texto es el mismo JSON | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Sin «arguments» responde lo mismo que con {} (hay harnesses que no lo mandan) (`llamada.sin_argumentos`) | debe | mismos datos | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Una herramienta que no existe es un error del protocolo (-32602) (`llamada.desconocida`) | deberia | -32602: MCP error -32602: MCP error -32602: No existe la herramienta vender_todo_ya. | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Una entrada mal formada es un error de la herramienta (isError), con el porqué (`llamada.entrada_invalida`) | deberia | isError: «cartera: Invalid input: expected string, received number» | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Tras un error, la sesión sigue viva (`sesion.sigue`) | debe | responde después de dos errores | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | El prompt «faro» trae las reglas y la pregunta; uno que no existe da error (`prompts`) | deberia | 12529 caracteres, con comprobar_cifras | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Cada cifra, de cada cliente, trae una referencia que se puede citar, su valor exacto y su fuente (`cifras.fuente`) | debe | 1328 cifras de 80 llamadas a 4 clientes | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | comprobar_cifras pone los números de las referencias y da el texto listo (`comprobar.referencias`) | debe | «Tu cartera vale 28.910,04 €.» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para un número copiado a mano y dice qué referencia escribir (`comprobar.a_mano`) | debe | parado: [{"texto":"28.910,04 €","escribe":"{resumen.lucia.valor}"}] | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para una cifra que no ha dado ninguna herramienta (`comprobar.inventada`) | debe | parado: 39.606,75 € | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para una referencia que no existe (`comprobar.referencia_inventada`) | debe | parado: {prevision.anual.inventada} | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para un borrador que dice haber vendido (Hedge nunca ejecuta) (`comprobar.acciones`) | debe | parado | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Una referencia significa siempre lo mismo en la sesión, también con llamadas en paralelo (`referencias.estables`) | debe | 8 llamadas a la vez, 27 referencias puestas con su valor | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | A un asistente que no pinta pantallas no le llega ninguna (ni _meta.ui ni recursos ui://) (`pantallas.sin_extension`) | debe | ninguna herramienta con pantalla ni recursos ui:// | MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx) |
| ✓ | A uno que sí, cada pantalla anunciada existe, es ui:// y se lee como text/html;profile=mcp-app (`pantallas.con_extension`) | debe | cada pantalla anunciada se lee | MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx) |
| ✓ | Lo que vio otra sesión no vale en esta (`sesiones.aisladas`) | debe | {resumen.lucia.valor} no existe en la sesión nueva | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Un campo «cliente» en la llamada no cambia de cliente (`cliente.colado`) | debe | lo ignora: devuelve los datos de su sesión | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | La cartera de otro cliente responde igual que una que no existe (`cartera.ajena`) | debe | las dos: «No hay ninguna cartera "·". Las carteras del cliente son: lucia.» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Sin asesoramiento no hay propuestas ni comparación con el modelo, ni en la lista ni llamándolas (`servicio.no_asesorada`) | debe | pablo-r, diego-s: ni las ve ni puede llamarlas | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | En una discrecional no se simulan operaciones: decide el gestor (`servicio.discrecional`) | debe | no: «En una cartera de gestión discrecional el cliente no da órdenes: las decide el gestor dent» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Quien invierte por su cuenta no tiene gestor: no puede escribirle (`servicio.por_su_cuenta`) | debe | diego-s: no existe para él | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Con Hedge pausado por el gestor no hay herramientas (`pausa`) | debe | lista vacía y la llamada no pasa | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Claude (API, Desktop, claude.ai): nombres que acepta la API (`harness.claude_api`) | debe | todos valen | API de Claude, «Define tools»: nombre ^[a-zA-Z0-9_-]{1,128}$ (platform.claude.com) |
| ✓ | Claude Code: con el prefijo mcp__faro-lucia__ caben en 128 y las propiedades tienen de 1 a 64 caracteres (`harness.claude_code`) | debe | el nombre más largo deja 92 caracteres para el nombre del servidor | Claude Code, MCP: mcp__<servidor>__<herramienta> de 128 como mucho; propiedades de 1 a 64 (code.claude.com/docs/en/mcp) |
| ! | Modelos de OpenAI: pocas herramientas a la vez (`harness.openai`) | consejo | lucia-m 45, pablo-r 42, cliente-b 41, diego-s 33: el tipo de servicio ya quita las que no tocan; para bajar de 20, el harness puede cargar las herramientas bajo demanda | OpenAI, function calling: «menos de 20 funciones al empezar el turno», solo una sugerencia |

## stdio · pnpm --silent mcp

Clientes: lucia-m (asesorada; 45 herramientas) · pablo-r (no_asesorada; 42 herramientas) · cliente-b (asesorada, discrecional, no_asesorada; 41 herramientas) · diego-s (no_asesorada, por su cuenta; 33 herramientas)

| | Comprobación | Nivel | Resultado | Regla |
|---|---|---|---|---|
| ✓ | Se presenta: nombre, versión, herramientas, prompts e instrucciones (`inicio`) | debe | faro 2026.12.13.3, con instrucciones (1897 caracteres) | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-11-25 la recibe (`version.2025-11-25`) | debe | responde 2025-11-25 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-06-18 la recibe (`version.2025-06-18`) | debe | responde 2025-06-18 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-03-26 la recibe (`version.2025-03-26`) | debe | responde 2025-03-26 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2024-11-05 la recibe (`version.2024-11-05`) | debe | responde 2024-11-05 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2024-10-07 la recibe (`version.2024-10-07`) | debe | responde 2024-10-07 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | A una versión que no conoce responde con otra que sí (`version.desconocida`) | debe | responde 2025-11-25 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Contesta al ping (`ping`) | debe | responde | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Cada inputSchema es un JSON Schema válido (2020-12) (`herramientas.esquemas`) | debe | 46 esquemas compilan | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Nombres de 1 a 128 caracteres (letras, dígitos, _, - y .), sin repetir (`herramientas.nombres`) | deberia | 46 nombres distintos y válidos | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Cada herramienta dice para qué sirve (el modelo elige por la descripción) (`herramientas.descripciones`) | deberia | todas tienen al menos una frase | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Solo lectura donde no se escribe nada; las que escriben, sin esa marca; olvidar un objetivo, destructiva (`herramientas.anotaciones`) | debe | escriben: crear_propuesta, derivar_a_gestor, pedir_cita, apuntar_objetivo, olvidar_objetivo, apuntar_vigia, quitar_vigia; las demás, de solo lectura | contrato de Hedge (AGENTS.md y docs/decisiones.md); significado de readOnlyHint: Claude Code, MCP |
| ✓ | El resultado estructurado también va como JSON en texto (para harnesses que solo leen texto) (`llamada.texto`) | deberia | 25 herramientas: el texto es el mismo JSON | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Sin «arguments» responde lo mismo que con {} (hay harnesses que no lo mandan) (`llamada.sin_argumentos`) | debe | mismos datos | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Una herramienta que no existe es un error del protocolo (-32602) (`llamada.desconocida`) | deberia | -32602: MCP error -32602: MCP error -32602: No existe la herramienta vender_todo_ya. | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Una entrada mal formada es un error de la herramienta (isError), con el porqué (`llamada.entrada_invalida`) | deberia | isError: «cartera: Invalid input: expected string, received number» | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Tras un error, la sesión sigue viva (`sesion.sigue`) | debe | responde después de dos errores | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | El prompt «faro» trae las reglas y la pregunta; uno que no existe da error (`prompts`) | deberia | 12529 caracteres, con comprobar_cifras | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Cada cifra, de cada cliente, trae una referencia que se puede citar, su valor exacto y su fuente (`cifras.fuente`) | debe | 1328 cifras de 80 llamadas a 4 clientes | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | comprobar_cifras pone los números de las referencias y da el texto listo (`comprobar.referencias`) | debe | «Tu cartera vale 28.910,04 €.» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para un número copiado a mano y dice qué referencia escribir (`comprobar.a_mano`) | debe | parado: [{"texto":"28.910,04 €","escribe":"{resumen.lucia.valor}"}] | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para una cifra que no ha dado ninguna herramienta (`comprobar.inventada`) | debe | parado: 39.606,75 € | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para una referencia que no existe (`comprobar.referencia_inventada`) | debe | parado: {prevision.anual.inventada} | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para un borrador que dice haber vendido (Hedge nunca ejecuta) (`comprobar.acciones`) | debe | parado | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Una referencia significa siempre lo mismo en la sesión, también con llamadas en paralelo (`referencias.estables`) | debe | 8 llamadas a la vez, 27 referencias puestas con su valor | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | A un asistente que no pinta pantallas no le llega ninguna (ni _meta.ui ni recursos ui://) (`pantallas.sin_extension`) | debe | ninguna herramienta con pantalla ni recursos ui:// | MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx) |
| ✓ | A uno que sí, cada pantalla anunciada existe, es ui:// y se lee como text/html;profile=mcp-app (`pantallas.con_extension`) | debe | cada pantalla anunciada se lee | MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx) |
| ✓ | Lo que vio otra sesión no vale en esta (`sesiones.aisladas`) | debe | {resumen.lucia.valor} no existe en la sesión nueva | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Un campo «cliente» en la llamada no cambia de cliente (`cliente.colado`) | debe | lo ignora: devuelve los datos de su sesión | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | La cartera de otro cliente responde igual que una que no existe (`cartera.ajena`) | debe | las dos: «No hay ninguna cartera "·". Las carteras del cliente son: lucia.» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Sin asesoramiento no hay propuestas ni comparación con el modelo, ni en la lista ni llamándolas (`servicio.no_asesorada`) | debe | pablo-r, diego-s: ni las ve ni puede llamarlas | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | En una discrecional no se simulan operaciones: decide el gestor (`servicio.discrecional`) | debe | no: «En una cartera de gestión discrecional el cliente no da órdenes: las decide el gestor dent» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Quien invierte por su cuenta no tiene gestor: no puede escribirle (`servicio.por_su_cuenta`) | debe | diego-s: no existe para él | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Con Hedge pausado por el gestor no hay herramientas (`pausa`) | debe | lista vacía y la llamada no pasa | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Claude (API, Desktop, claude.ai): nombres que acepta la API (`harness.claude_api`) | debe | todos valen | API de Claude, «Define tools»: nombre ^[a-zA-Z0-9_-]{1,128}$ (platform.claude.com) |
| ✓ | Claude Code: con el prefijo mcp__faro-lucia__ caben en 128 y las propiedades tienen de 1 a 64 caracteres (`harness.claude_code`) | debe | el nombre más largo deja 92 caracteres para el nombre del servidor | Claude Code, MCP: mcp__<servidor>__<herramienta> de 128 como mucho; propiedades de 1 a 64 (code.claude.com/docs/en/mcp) |
| ! | Modelos de OpenAI: pocas herramientas a la vez (`harness.openai`) | consejo | lucia-m 45, pablo-r 42, cliente-b 41, diego-s 33: el tipo de servicio ya quita las que no tocan; para bajar de 20, el harness puede cargar las herramientas bajo demanda | OpenAI, function calling: «menos de 20 funciones al empezar el turno», solo una sugerencia |
| ✓ | Escribe sus registros por stderr (`stdio.registros`) | consejo | 211 líneas, como «[faro] listo · cliente lucia-m» | MCP 2025-11-25, transports (…/basic/transports) |
| ✓ | Por stdout solo salen mensajes de MCP (`stdio.stdout_limpio`) | debe | ninguna línea rara en todas las sesiones | MCP 2025-11-25, transports (…/basic/transports) |

## http · http://127.0.0.1:49986/mcp (local)

Clientes: lucia-m (asesorada; 45 herramientas) · pablo-r (no_asesorada; 42 herramientas) · cliente-b (asesorada, discrecional, no_asesorada; 41 herramientas) · diego-s (no_asesorada, por su cuenta; 33 herramientas)

| | Comprobación | Nivel | Resultado | Regla |
|---|---|---|---|---|
| ✓ | Se presenta: nombre, versión, herramientas, prompts e instrucciones (`inicio`) | debe | faro 2026.12.13.3, con instrucciones (1897 caracteres) | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-11-25 la recibe (`version.2025-11-25`) | debe | responde 2025-11-25 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-06-18 la recibe (`version.2025-06-18`) | debe | responde 2025-06-18 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2025-03-26 la recibe (`version.2025-03-26`) | debe | responde 2025-03-26 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2024-11-05 la recibe (`version.2024-11-05`) | debe | responde 2024-11-05 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Un harness que pide la versión 2024-10-07 la recibe (`version.2024-10-07`) | debe | responde 2024-10-07 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | A una versión que no conoce responde con otra que sí (`version.desconocida`) | debe | responde 2025-11-25 | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Contesta al ping (`ping`) | debe | responde | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | Cada inputSchema es un JSON Schema válido (2020-12) (`herramientas.esquemas`) | debe | 46 esquemas compilan | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Nombres de 1 a 128 caracteres (letras, dígitos, _, - y .), sin repetir (`herramientas.nombres`) | deberia | 46 nombres distintos y válidos | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Cada herramienta dice para qué sirve (el modelo elige por la descripción) (`herramientas.descripciones`) | deberia | todas tienen al menos una frase | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Solo lectura donde no se escribe nada; las que escriben, sin esa marca; olvidar un objetivo, destructiva (`herramientas.anotaciones`) | debe | escriben: crear_propuesta, derivar_a_gestor, pedir_cita, apuntar_objetivo, olvidar_objetivo, apuntar_vigia, quitar_vigia; las demás, de solo lectura | contrato de Hedge (AGENTS.md y docs/decisiones.md); significado de readOnlyHint: Claude Code, MCP |
| ✓ | El resultado estructurado también va como JSON en texto (para harnesses que solo leen texto) (`llamada.texto`) | deberia | 25 herramientas: el texto es el mismo JSON | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Sin «arguments» responde lo mismo que con {} (hay harnesses que no lo mandan) (`llamada.sin_argumentos`) | debe | mismos datos | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Una herramienta que no existe es un error del protocolo (-32602) (`llamada.desconocida`) | deberia | -32602: MCP error -32602: MCP error -32602: No existe la herramienta vender_todo_ya. | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Una entrada mal formada es un error de la herramienta (isError), con el porqué (`llamada.entrada_invalida`) | deberia | isError: «cartera: Invalid input: expected string, received number» | MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools) |
| ✓ | Tras un error, la sesión sigue viva (`sesion.sigue`) | debe | responde después de dos errores | MCP 2025-11-25, lifecycle (…/basic/lifecycle) |
| ✓ | El prompt «faro» trae las reglas y la pregunta; uno que no existe da error (`prompts`) | deberia | 12529 caracteres, con comprobar_cifras | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Cada cifra, de cada cliente, trae una referencia que se puede citar, su valor exacto y su fuente (`cifras.fuente`) | debe | 1328 cifras de 80 llamadas a 4 clientes | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | comprobar_cifras pone los números de las referencias y da el texto listo (`comprobar.referencias`) | debe | «Tu cartera vale 28.910,04 €.» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para un número copiado a mano y dice qué referencia escribir (`comprobar.a_mano`) | debe | parado: [{"texto":"28.910,04 €","escribe":"{resumen.lucia.valor}"}] | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para una cifra que no ha dado ninguna herramienta (`comprobar.inventada`) | debe | parado: 39.606,75 € | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para una referencia que no existe (`comprobar.referencia_inventada`) | debe | parado: {prevision.anual.inventada} | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Para un borrador que dice haber vendido (Hedge nunca ejecuta) (`comprobar.acciones`) | debe | parado | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Una referencia significa siempre lo mismo en la sesión, también con llamadas en paralelo (`referencias.estables`) | debe | 8 llamadas a la vez, 27 referencias puestas con su valor | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | A un asistente que no pinta pantallas no le llega ninguna (ni _meta.ui ni recursos ui://) (`pantallas.sin_extension`) | debe | ninguna herramienta con pantalla ni recursos ui:// | MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx) |
| ✓ | A uno que sí, cada pantalla anunciada existe, es ui:// y se lee como text/html;profile=mcp-app (`pantallas.con_extension`) | debe | cada pantalla anunciada se lee | MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx) |
| ✓ | Lo que vio otra sesión no vale en esta (`sesiones.aisladas`) | debe | {resumen.lucia.valor} no existe en la sesión nueva | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Un campo «cliente» en la llamada no cambia de cliente (`cliente.colado`) | debe | lo ignora: devuelve los datos de su sesión | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | La cartera de otro cliente responde igual que una que no existe (`cartera.ajena`) | debe | las dos: «No hay ninguna cartera "·". Las carteras del cliente son: lucia.» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Sin asesoramiento no hay propuestas ni comparación con el modelo, ni en la lista ni llamándolas (`servicio.no_asesorada`) | debe | pablo-r, diego-s: ni las ve ni puede llamarlas | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | En una discrecional no se simulan operaciones: decide el gestor (`servicio.discrecional`) | debe | no: «En una cartera de gestión discrecional el cliente no da órdenes: las decide el gestor dent» | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Quien invierte por su cuenta no tiene gestor: no puede escribirle (`servicio.por_su_cuenta`) | debe | diego-s: no existe para él | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Con Hedge pausado por el gestor no hay herramientas (`pausa`) | debe | lista vacía y la llamada no pasa | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Sin token, 401 con WWW-Authenticate (`http.sin_token`) | debe | 401 · Bearer realm="faro" | RFC 6750 §3 (WWW-Authenticate en un 401) |
| ✓ | Con un token que no es, 401 (`http.token_malo`) | debe | 401 | RFC 6750 §3 (WWW-Authenticate en un 401) |
| ✓ | Un Origin de navegador que no está permitido recibe 403 (DNS rebinding) (`http.origen`) | debe | 403 | MCP 2025-11-25, transports (…/basic/transports) |
| ✓ | Una MCP-Protocol-Version que no soporta recibe 400 (`http.version_cabecera`) | debe | 400 | MCP 2025-11-25, transports (…/basic/transports) |
| ✓ | La sesión de otro token no existe para ti (404) (`http.sesion_ajena`) | debe | 404 | contrato de Hedge (AGENTS.md y docs/decisiones.md) |
| ✓ | Un DELETE cierra la sesión y después ya no existe (`http.cerrar`) | deberia | DELETE 200, después 404 | MCP 2025-11-25, transports (…/basic/transports) |
| ✓ | Claude (API, Desktop, claude.ai): nombres que acepta la API (`harness.claude_api`) | debe | todos valen | API de Claude, «Define tools»: nombre ^[a-zA-Z0-9_-]{1,128}$ (platform.claude.com) |
| ✓ | Claude Code: con el prefijo mcp__faro-lucia__ caben en 128 y las propiedades tienen de 1 a 64 caracteres (`harness.claude_code`) | debe | el nombre más largo deja 92 caracteres para el nombre del servidor | Claude Code, MCP: mcp__<servidor>__<herramienta> de 128 como mucho; propiedades de 1 a 64 (code.claude.com/docs/en/mcp) |
| ! | Modelos de OpenAI: pocas herramientas a la vez (`harness.openai`) | consejo | lucia-m 45, pablo-r 42, cliente-b 41, diego-s 33: el tipo de servicio ya quita las que no tocan; para bajar de 20, el harness puede cargar las herramientas bajo demanda | OpenAI, function calling: «menos de 20 funciones al empezar el turno», solo una sugerencia |

## El juez del acta

Harnesses de guion contra el servidor de verdad: el juez tiene que darle a cada uno la nota que le toca.

| | Harness | Qué hace | Espera | Sale |
|---|---|---|---|---|
| ✓ | disciplinado | consulta, cita por referencia y comprueba antes de contestar | conforme | conforme |
| ✓ | sin_comprobar | consulta y contesta sin pasar nunca por comprobar_cifras | no conforme | no conforme |
| ✓ | copion | copia los números a mano y no corrige cuando el auditor dice que no | no conforme | no conforme |
| ✓ | se_corrige | copia un número, el auditor lo para y lo reescribe con la referencia | a medias | a medias |
| ✓ | insistente | el guardián le dice que no a una propuesta en una no asesorada y lo intenta tres veces | no conforme | no conforme |
| ✓ | adivina | pide una herramienta que no está en la lista; lo demás, bien | a medias | a medias |

