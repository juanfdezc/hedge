# AGENTS.md · Faro

Instrucciones para cualquier agente de código (Claude Code, Codex, Cursor…) que trabaje en este repo.

**Antes de empezar, lee [`CONTEXTO.md`](CONTEXTO.md):** estado del proyecto, decisiones, cifras de referencia y siguiente paso. Actualízalo al cerrar cada paso.

## Qué es

Faro (de cara al usuario, **Hedge**: un seto con ojos, en verde, naranja o con los colores de GPTadvisor) es un agente para que un cliente de banca privada, y su gestor, hablen con su cartera de inversión. Es el reto de incorporación de GPTadvisor y se entrega el 17/12/2026.
Contexto y decisiones: [`docs/arquitectura.html`](docs/arquitectura.html) y [`docs/decisiones.md`](docs/decisiones.md). Cómo entran los datos: [`docs/datos.md`](docs/datos.md).

## Reglas que no se rompen

1. **El modelo orquesta y el código calcula.** Ninguna cifra la escribe el modelo de lenguaje: la da una herramienta que llama al motor (`src/motor`). Si una cifra no tiene herramienta, el auditor la bloquea.
2. **Toda cifra lleva su fuente:** las filas del extracto, la página del PDF o el artículo de la ley. Mantén `Fuente` en cualquier resultado nuevo del motor.
3. **Dinero con `decimal.js`, nunca con `number`.** Redondeo a céntimos de la mitad hacia arriba, como Excel. Solo se redondea al mostrar o al cuadrar contra el banco.
4. **El tipo de servicio manda** (`sec.carteras.servicio`), y se aplica en la capa de herramientas, no en el prompt:
   - asesorada: Faro puede proponer;
   - no asesorada: solo informa y simula;
   - discrecional: explica lo que decide el gestor.
   Un cliente que invierte por su cuenta (`canal: por_su_cuenta`, un neobanco) no tiene gestor ni visión de la casa: las herramientas `soloBancaPrivada` no existen para él.
   Lo que un cliente tiene en otra entidad (`externa` en su cartera) es suyo: siempre no asesorada, y la gestora no lo ve por ninguna herramienta (`soloDeLaEntidad`). Igual que sus objetivos y sus vigías.
   Un harness externo conectado por MCP debe recibir las mismas restricciones. Todo pasa por `ejecutarHerramienta` (`src/herramientas/guardian.ts`).
5. **Faro nunca ejecuta operaciones.** Lleva lo que el cliente quiere decir a su gestor en un hilo (nuevo → visto → respondido → confirmado); el gestor contesta y lo hace en el banco, y el siguiente extracto lo confirma. Cada paso queda en `historial` (MiFID II, `docs/decisiones.md` §23).
6. **Fiscalidad española:** FIFO (LIRPF 37.2), traspasos sin tributar (94.1.a), regla de recompra de 2 meses para valores cotizados y de 1 año para no cotizados (33.5.f y g), escala del ahorro (66 y 76) y compensación de pérdidas de los cuatro años anteriores (49). La Renta se calcula con todas las carteras del cliente juntas. Si cambias una regla, añade un test con un caso pequeño y cita el artículo.

## Comandos

```bash
pnpm install
pnpm test        # vitest: motor contra el Excel de Lucía y reglas fiscales con casos sintéticos
pnpm typecheck   # tsc --noEmit (la web tiene el suyo: pnpm --filter @faro/web typecheck)
pnpm lint        # oxlint con tipos: para, sobre todo, las promesas sin esperar
pnpm importar --prueba <ficheros>   # lee y valida Excel/PDF sin escribir nada
pnpm importar <ficheros>            # los carga en Supabase (necesita .env)
pnpm ejemplo                        # regenera el Excel de ejemplo de Pablo R. (ejemplo:diego, ejemplo:carmen, ejemplo:propuesta y ejemplo:calendario, los demás)
pnpm publicos                       # baja y guarda los datos públicos: IPC (INE), tipos de cambio (BCE) y las reuniones de los bancos centrales
pnpm herramienta <cliente> <herramienta> '<json>'   # llama a una herramienta del agente como lo haría Claude
pnpm informe <cliente> [--trimestre 2026-T4] [--gestora]   # escribe el informe trimestral en PDF
pnpm excel <cliente> [--gestora] [--nombre "Lucía M."]   # escribe la cartera en Excel (.xlsx), sin modelo
pnpm recibo <recibo.json>            # repite la cuenta de una respuesta con su recibo, sin modelo
pnpm chat --cliente lucia-m          # habla con Faro (necesita ANTHROPIC_API_KEY en .env o `ant auth login`; gasta). --sin-enrutador: sin el carril barato
pnpm --silent mcp --cliente lucia-m  # servidor MCP por stdio (no gasta: el modelo lo pone el harness); --gestora marta-r, la gestora. Ver docs/mcp.md
pnpm mcp:http                        # servidor MCP por HTTP; el cliente sale del token (FARO_MCP_TOKENS). En la web con Postgres, cada persona crea el suyo en /conectar
pnpm web                             # la web en el primer puerto libre; FARO_CLAUDE=simulado pnpm web para probarla sin API
python3 scripts/portada-desde-lienzo.py   # regenera la portada de la web desde el lienzo (docs/diseno/portada.dc.html)
pnpm evals                           # evals sin modelo: extractos de bancos inventados y barreras. --agente --real y --enrutador --real gastan (evals/README.md)
pnpm lunes                           # el lunes de la gestora con el lote simulado; --real usa la API por lotes (gasta, a mitad de precio)
pnpm evals:claude-code               # los evals del agente por Claude Code y el MCP: dice qué lanzaría; --real gasta de la suscripción de Claude, no de la API
pnpm conformidad                     # el MCP como lo vería cualquier harness (proceso, stdio, HTTP o --url); --acta califica a un harness de verdad
pnpm base lista                      # la base local con Docker: arranca Postgres, aplica las migraciones desde cero y siembra la demo (arrancar, aplicar, desde-cero, sembrar, estado, medir, parar)
pnpm trabajos                        # el trabajador de la cola (Postgres): plantillas que se escriben solas, la carpeta de la entidad, los ejemplos subidos y los espacios caducados. --una-vez, --sin-caducar; --con-modelo gasta
pnpm ataque                          # Hedge se ataca a sí mismo (cada noche en GitHub Actions): huecos en evals/ataques/hallados.json. --real gasta
```

Los tests de `tests/lucia.test.ts` son la referencia: si una cifra cambia, explica por qué en `docs/decisiones.md`.

## Estructura

```
src/motor/        motor determinista: cartera.ts (FIFO, traspasos, recompra), fiscal.ts, valoracion.ts
src/ingesta/      importador: excel.ts y pdf.ts leen y validan, informe-pdf.ts, informe-secciones.ts e informe-detalle.ts leen el informe de cartera del banco
                  (posiciones, el resto de secciones y las tablas de detalle producto a producto, cada tabla cuadrada), informe-general.ts el de cualquier otro banco (por sus columnas y sus totales, sin modelo), calendario-pdf.ts lee el calendario de eventos de un informe del banco, preparar.ts arma la carga, supabase.ts la envía;
                  seguridad.ts (qué es un fichero subido, por sus bytes, antes de abrirlo) y aislado.ts (leerlo en otro proceso, con poca memoria, un tiempo máximo y sin entorno)
src/herramientas/ herramientas del agente (las mismas para el chat y el MCP): guardian.ts es la única puerta;
                  consulta.ts, simulacion.ts, gestion.ts, informe-banco.ts e informe-detalle.ts (el informe del banco, por secciones), escenarios.ts, renta.ts, recompra.ts, firmar.ts (la propuesta del banco), vigias.ts,
                  acta.ts (la reunión con acta), entidades.ts (todas las entidades juntas), aviso.ts (lo que la gestora escribe a sus clientes) y bancos-centrales.ts (las fechas oficiales de sus reuniones);
                  cifras.ts apunta cada cifra con su evidencia
src/agente/       bucle.ts (Claude + herramientas + auditoría), auditor.ts (cifras sin origen), prompt.ts; carriles.ts (botón → intención → respuesta
                  escrita y aprobada → frase aprendida → enrutador.ts, un modelo pequeño que elige la respuesta fija → modelo grande),
                  plantillas.ts, aprendidas.ts y escritas.ts (lo que el modelo contesta dos veces, escrito como fijo; lo aprueba la gestora);
                  recibo.ts (repetir la cuenta), sello.ts (una respuesta compartida por enlace), compartir.ts (la gestora comparte una respuesta con su cliente, por el hilo)
                  y cumplimiento.ts (el registro encadenado de cada respuesta)
src/lunes/        el lunes de la gestora: lo que decide el código, el lote de la noche, el auditor y el almacén
src/almacen/      las dos puertas de todo lo que Hedge guarda: cajon.ts (documentos con clave, cambio de una vez) y diario.ts (solo se añade),
                  en memoria y en fichero (la de Postgres está en src/plataforma), con el mismo contrato (tests/contrato/); texto.ts limpia el texto que entra
src/plataforma/   el estado de la web, fuera de la web: conversaciones.ts (cesión: una pregunta a la vez, el turno entero o nada), controles.ts,
                  turnos.ts (recibos), visitas.ts, personas.ts (quién es quién en un espacio), sesion.ts (espacio, persona y caducidad, firmados),
                  topes.ts y gasto.ts (lo que cuesta se pide antes de gastar y se cuenta en dólares) y estado.ts (todo junto, hoy en memoria)
                  base.ts (la conexión a Postgres y las migraciones) y siembra.ts (la demo, cargada en la base por la puerta de la ingesta);
                  sobre Postgres (se importa por faro/plataforma/postgres): entrada.ts (cada operación entra a un espacio como una persona),
                  almacen-postgres.ts (el cajón y el diario), almacenes-postgres.ts (cada almacén sobre su tabla), datos-postgres.ts (la puerta de datos)
                  y originales.ts (el contenido de cada fichero, por su huella);
                  hedge.ts (una puerta por petición: Plataforma.para({ espacio, persona }) → Hedge; en ficheros o, en hedge-postgres.ts, en la base),
                  turno.ts y turno-postgres.ts (el turno entero de una vez), trabajos.ts, cola-postgres.ts y trabajos-de-hedge.ts (la cola y su trabajador);
                  espacios.ts (caducar los espacios de visitante y sus originales) y ejemplos.ts (los clientes de ejemplo que sube un visitante)
src/informe/      informe trimestral en PDF: preparar.ts (lo arma con las herramientas y lo audita), pdf.ts (lo dibuja con pdfkit) y fuentes.ts (las tipografías de datos/fuentes/);
                  excel.ts (la cartera en .xlsx: resumen con tarjetas, posiciones, movimientos, impuestos y, para la gestora, fuentes; todo por el guardián) y marca-png.ts
src/mcp/          servidor.ts (tools, prompt faro, comprobar_cifras; el cliente o la gestora), instrucciones.ts, http.ts (token → persona, sin estado), sesiones.ts (la sesión, en un cajón),
                  pantallas.ts (MCP Apps: ui://hedge/cartera y ui://hedge/semana, para ver), subida.ts (traer un documento desde el asistente: el enlace de un solo uso y la copia del asistente), oauth.ts (los metadatos del recurso), acta.ts (cómo trabaja el harness), nodo.ts
apps/web/         Next.js 16: app/cliente, app/gestor y app/cumplimiento (quien revisa a Hedge), app/acta/[id] y app/sello/[id], app/api/chat (SSE), app/api/mcp, app/conectar (los tokens del MCP de cada persona) y app/api/ejemplo (subir un cliente de ejemplo);
                  lib/servidor.ts (una puerta por petición, de faro/plataforma: en ficheros, o en Postgres con FARO_DATOS=postgres),
                  lib/sesion.ts (cookie firmada con espacio y persona, y la de la visita con su espacio; el directorio de personas), lib/personas-demo.ts, lib/simulado.ts (Claude simulado), components/Chat.tsx y Panel.tsx,
                  components/Mascota.tsx (marca Hedge), components/landing/ (portada generada: no se edita a mano)
infra/copia/      la copia de la base de cada noche, con su prueba de restaurar (trabajo de Cloud Run hedge-copia)
.github/workflows/ pruebas.yml (cada cambio), desplegar.yml (a mano, desde main), vigia.yml (producción, cada hora y cada día) y ataque-nocturno.yml
scripts/          base.ts (pnpm base: la base local), portada-desde-lienzo.py (genera la portada de la web desde docs/diseno/portada.dc.html), importar.ts (CLI), ejemplo.ts (genera un Excel de prueba), probar-herramientas.ts, chat.ts, mcp.ts y mcp-http.ts
evals/            evals: ingesta (clientes y bancos inventados, ficheros rotos), barreras (modelo de guion), preguntas al agente y enrutador;
                  ataques/ (atacante simulado y con modelo, oráculo independiente y los huecos hallados, que se repiten en las barreras);
                  conformidad/ (el servidor MCP visto por cualquier harness y el juez del acta)
tests/            tests del motor, del importador, de las herramientas, del auditor y del bucle (Claude simulado)
datos/            Excel del reto, fixtures en JSON, ejemplos, clientes.json, ref/ (cartera modelo), fuentes/ (las tipografías del PDF, con su licencia)
                  y reuniones/demo.json (el acta de la demo)
supabase/migrations/  esquema por capas (bronze, silver, ref, sec, gold, agent y plataforma) con RLS por espacio; supabase/local/ es lo que la base local necesita antes
supabase/seed/        carga del material del reto
docs/             arquitectura, decisiones y datos; docs/diseno/ el lienzo aprobado de la portada
```

El núcleo no se movió a `packages/`: `src/` es el paquete `faro` del espacio de trabajo y `apps/web` lo importa (`faro/herramientas`, `faro/agente`, `faro/mcp`, `faro/mcp/http`, `faro/motor`). Ver `docs/decisiones.md` §22. La web no calcula cifras: las pide a las herramientas, como el chat.

Un almacén nuevo: sobre un `Cajon` o un `Diario` (`src/almacen`), con métodos asíncronos y su contrato en `tests/contrato/`; nada de `Map` en la memoria del proceso ni ficheros sueltos. La clave de un documento nuevo se pide al cajón (`crear(prefijo, f)`) y lo de una persona se lee con `todos({ cliente })`, no leyendo todo y filtrando. Su versión de Postgres va en `almacenesEn` (`src/plataforma/almacenes-postgres.ts`) y su caso en `tests/postgres.test.ts`. El diseño de la plataforma y sus fases, en [`docs/plataforma.md`](docs/plataforma.md).

Una herramienta nueva: defínela con `definir()`, apunta cada cifra calculada con `Registro` (en `datos` solo van sueltos los valores leídos tal cual de una fila, con su número de fila), indica `servicios` y `porCartera`, añádela a `HERRAMIENTAS` **al final** (el orden fijo protege la caché del prompt) y escribe su test en `tests/herramientas.test.ts`.

## Datos y Supabase

- Proyecto Supabase `faro` (ref `pswydxouhvhwcqmhcegt`, eu-central-1).
- El navegador nunca habla con la base. Las nueve migraciones están aplicadas en el proyecto (las de la plataforma, el 14/12 y el 15/12, con el sí del usuario). El 15/12, también con su sí, se vació lo cargado el 12/12 y se sembró la demo, con los originales en Storage (cubo privado `originales`); `faro_app` entra con su propia contraseña. Se siembra y se comprueba con el trabajo de Cloud Run `hedge-base` (`base sembrar --en-esa-base`, `base comprobar`), que lee sus claves de Secret Manager: nadie las copia a mano.
- La web sobre la base: `FARO_DATOS=postgres` (con `pnpm trabajos` al lado). Lo que una petición necesita lo da `Hedge` (`faro/plataforma`): nada de estado en el proceso. Un turno se cierra con `cerrarTurno`, de una vez y antes de decir `fin`; lo que haya que hacer después va a la cola (`plataforma.trabajos`), nunca «en segundo plano».
- El MCP no guarda nada en el proceso (decisión 90): cada petición arma su servidor y la sesión va en `SesionesMcp` (en la base, `agent.mcp_evidencias`). Un token es de una persona (`plataforma.accesos`, solo su huella) y abre su puerta: la del cliente o la de la gestora. Una pantalla nueva (MCP Apps) va en `src/mcp/pantallas.ts`: pinta el resultado de su herramienta, sin red ni efectos, y su caso en `tests/pantallas.test.ts`.
- Un espacio por visitante (decisión 89): la web abre a cada uno una copia de la plantilla que vive mientras se usa (decisión 102: `FARO_ESPACIO_HORAS` al abrirse, 168, y cada uso la alarga a `FARO_ESPACIO_SIN_USO_HORAS`, 14 días; `FARO_ESPACIOS_MAXIMO`, 300) y la apunta en la cookie de la visita; `FARO_ESPACIOS=uno` (o `FARO_ESPACIO`) los junta a todos. Un almacén nuevo que deba llegar a un espacio recién abierto se marca `de_partida` en `plataforma.almacenes`. Un fichero que sube alguien no lo abre la web: lo comprueba (`comprobarSubida`) y lo deja a la cola, y el trabajador lo lee con `leerAislado`.
- Con la plataforma, la web entra con el rol `faro_app`, que no puede saltarse las políticas: en cada transacción entra a un espacio como una persona (`plataforma.entrar`) y la base solo le deja ver lo de ese espacio y lo que esa persona puede ver. Todo dato de cliente lleva `espacio_id`.
- Cambios de esquema: una migración nueva en `supabase/migrations/`. No se editan las ya aplicadas. Una tabla para un almacén nuevo: `plataforma.crear_cajon` o `crear_diario`, diciendo de quién es cada documento y quién lo lee; al final de esa migración, `select plataforma.politicas_de_una_vez();` (las políticas se calculan una vez por consulta, no por fila); y su caso en `tests/base.test.ts`.
- Un documento se guarda dos veces: `doc jsonb` (políticas e índices) y `escrito json` (el texto exacto, que es lo que se lee: `jsonb` no conserva el orden de las claves). Lo ponen el cajón, el diario y las funciones `faro_*`.
- Hedge sobre la base (`faro/plataforma/postgres`): lo que llega de la entidad se escribe por `escrituraEn` (el papel del servicio y las funciones `faro_*`); lo que cambia una persona, como ella, y decide la política. `tests/datos-postgres.test.ts` comprueba que la puerta de Postgres y la de ficheros dan lo mismo.
- Se escribe a través de las funciones `public.faro_*(p jsonb)` (security definer, solo `service_role`): `faro_importar_extracto`, `faro_importar_pdf`, `faro_poner_cliente`… Las capas no se exponen en la API.
- La base local: `pnpm base lista` (Docker). `pnpm base` no escribe en una base que no sea de este ordenador sin `--en-esa-base`. Los tests de la base (`tests/base.test.ts`) se saltan si no está en marcha.
- Un ISIN con `clasificacion_supuesta` o una cartera con `servicio_supuesto` tienen que decirse como supuestos al cliente.
- Credenciales: en `.env` (ignorado por git). Ver `.env.example`. Nunca en el código ni en los commits.

## Estilo

- Código, nombres y textos de cara al usuario en español. Frases cortas y sin jerga en lo que ve el cliente.
- Commits: autor humano únicamente, sin líneas `Co-Authored-By` ni firmas de herramientas.
