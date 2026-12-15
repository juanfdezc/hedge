# La plataforma de Hedge · diseño (fase 0)

> **Estado: diseño aprobado el 14/12/2026 («Sí, fase 1»). Hechas las fases 1 a 6; de la 2 a la 6, en local: ver §17 y `docs/decisiones.md` §85 a §90. Las cinco primeras migraciones están aplicadas en su proyecto; las de las fases 5 y 6, no. D3, D4, D6 y D8, decididas el 15/12 (§16). Esperan su sí: vaciar lo del 12/12, sembrar, la contraseña de `faro_app` y las dos migraciones. Las fases 7 y 8, también.**
> Escrito el 14/12/2026. Lo que diga «comprobado» lleva su fuente en §2. Lo que no se ha comprobado está en la lista «Por comprobar», con la fase en la que se comprueba.

## 1. Qué cambia y qué no

**Hoy.** La web lee `datos/` de ficheros y guarda en la memoria del proceso las conversaciones, los hilos, los interruptores, las sesiones del MCP y los topes. Once almacenes escriben ficheros sueltos. Con un reinicio se pierde casi todo, y con dos instancias cada una tendría su verdad. Supabase está en el 12/12: tiene 2 de las 5 migraciones del repo y solo lo usa el importador.

**Después.** La web no guarda nada en memoria que no pueda volver a leer. Todo el estado está en Postgres (Supabase) y los ficheros originales en Storage. Puede haber dos instancias o veinte. Cada visitante tiene su espacio, aislado en la base.

**No cambia:**

- El motor (`src/motor`): sigue puro, sin red y sin base.
- El guardián, las herramientas y el auditor: siguen recibiendo `ctx.datos`. No saben si detrás hay ficheros o Postgres.
- Las reglas de `AGENTS.md`: el modelo orquesta y el código calcula, toda cifra con su fuente, `decimal.js`, el tipo de servicio en el guardián, Hedge nunca ejecuta.
- Los tests, los evals, `pnpm chat`, `pnpm herramienta` y el MCP por stdio: siguen con la versión de ficheros, sin base ni red.
- Las cifras de referencia de `CONTEXTO.md` §6: tienen que salir iguales, al céntimo, por las dos vías.

**Cambia una regla de `AGENTS.md`** (necesita tu sí, decisión D2): hoy dice «las tablas solo son accesibles con `service_role`». Propongo que la web entre con un rol propio con menos permisos, y que la base misma impida cruzar de un espacio a otro.

## 2. Lo comprobado y lo que no

### Comprobado el 14/12/2026

| Qué | Dónde |
|---|---|
| Supabase `faro` está sano, en `eu-central-1` (Fráncfort), Postgres 17 | proyecto `pswydxouhvhwcqmhcegt` |
| Aplicadas: `esquema_capas` e `importador`. Sin aplicar: `tipos_movimiento`, `formatos`, `hilos` | lista de migraciones del proyecto |
| En la base: 3 clientes, 5 carteras, 88 movimientos, 9 ficheros, 0 páginas de PDF, 0 trazas | tablas del proyecto |
| La puerta `Datos` tiene 40 métodos. Hay 11 ficheros de código que escriben en `datos/` | `src/herramientas/tipos.ts` y búsqueda en `src/` |
| Una conversación y sus evidencias son JSON puro (las cifras guardan el valor como texto) | `Conversacion`, `Evidencias`, `Cifra`, `Referencias` |
| Cloud Run: Madrid es región de precio 1 y Fráncfort (`europe-west3`) de precio 2 | docs de Cloud Run, «locations» |
| Cloud Run: una petición dura 5 minutos por defecto y como mucho 60 | «request-timeout» |
| Cloud Run: la afinidad de sesión es «best effort»: no se puede contar con volver a la misma instancia | «session-affinity» |
| Cloud Run: con facturación por petición, la CPU solo existe mientras se atiende una petición | «billing-settings» |
| Cloud Run: al parar una instancia llega `SIGTERM` y, 10 segundos después, `SIGKILL`. El disco es memoria y no persiste | «container-contract» |
| Cloud Run: un bucket montado no tiene bloqueo de ficheros y «el último que escribe gana» | «cloud-storage-volume-mounts» |
| Cloud Run: los trabajos (jobs) duran hasta 7 días y se programan con Cloud Scheduler | «create-jobs», «jobs-on-schedule» |
| Cloud Run: una revisión nueva se puede probar con 0 % de tráfico y una dirección propia, y volver atrás al momento | «rollouts-rollbacks-traffic-migration» |
| Cloud Run: un secreto puede llegar como variable (se lee al arrancar) o como fichero | «secrets» |
| Supabase: el pooler en modo transacción (puerto 6543) es el recomendado para clientes temporales y no admite sentencias preparadas | «Connect to your database» |
| Supabase Auth puede ser servidor OAuth 2.1 con registro dinámico de clientes, pensado para MCP. Está en beta y es gratis durante la beta | «OAuth 2.1 Server», «MCP Authentication» |
| MCP: la última especificación es la **2026-07-28**. Quita las sesiones (`Mcp-Session-Id`) y el saludo `initialize`: cada petición se basta sola | changelog de la especificación |
| MCP: el servidor debe publicar los metadatos de recurso protegido (RFC 9728) y comprobar que el token se emitió para él. El token nunca va en la dirección | «authorization» |
| MCP: el registro dinámico de clientes (DCR) queda obsoleto en favor de los documentos de metadatos del cliente (CIMD) | «client-registration» |
| MCP: un identificador de estado no vale como autenticación; el estado se guarda ligado al usuario | «security best practices» |
| El SDK de MCP instalado y el último publicado son el 1.32.2, que llega hasta la especificación 2025-11-25. Ya admite el modo sin sesiones | `node_modules` y el registro de npm |
| Qué admite cada asistente (cabeceras, OAuth, sin autenticación) | comprobado antes, está en el plan del MCP |
| *(Añadido el 14/12, al planear las pantallas de §10b.)* El 1.32.2 es el último del paquete `@modelcontextprotocol/sdk`. Hay un SDK nuevo en paquetes aparte (`@modelcontextprotocol/server`, `core` y `client`, 2.5.0 del 8/12/2026) que también habla la 2025-11-25 | registro de npm y el código de `core` 2.5.0 |
| MCP Apps: una herramienta declara `_meta.ui.resourceUri`, que apunta a un recurso `ui://` (una página HTML). El asistente la pinta dentro de la conversación, en un marco aislado. `_meta.ui.visibility` dice quién puede llamar a la herramienta: el modelo, la pantalla, los dos o ninguno | «MCP Apps» (modelcontextprotocol.io) y la guía de Claude |
| Claude pide permiso para enseñar una pantalla («Permitir una vez» o «Permitir siempre»). Pintarla dentro de la conversación funciona también con un servidor local en Claude Desktop. Piden un servidor remoto: abrirla sin pedírsela a Claude (desde la página de artefactos), fijarla en la barra lateral, las herramientas que la pantalla ofrece a Claude y las webs incrustadas. Si el conector está en el directorio, abrirla y fijarla piden además una ficha verificada. En Claude, el `ui.domain` de una pantalla remota es un subdominio con hash de `claudemcpcontent.com` | «Get started with MCP Apps» (claude.com/docs) |
| El SDK de MCP Apps (`@modelcontextprotocol/ext-apps`): la 1.7 va con el SDK instalado (`sdk` ^1.29); la 2.x, la última, pide el SDK nuevo en paquetes | registro de npm |

### Por comprobar (y cuándo)

| Qué | Fase |
|---|---|
| Que cada almacén de hoy se pueda volver asíncrono sin cambiar su comportamiento | 1 |
| Límite de conexiones del pooler en el plan del proyecto (se mide al conectar la web). Visto en la documentación: la conexión directa es IPv6 y el repartidor compartido, IPv4; Cloud Run irá por el repartidor en modo transacción | 3 |
| ~~Que la pila local de Supabase (con Docker) arranque en esta máquina con las migraciones desde cero~~ Hecho con su imagen de Postgres 17 (sin el resto de la pila) | 2 ✅ |
| Qué versión del protocolo MCP hablan hoy claude.ai, ChatGPT y Gemini, y si el SDK saca una versión para la 2026-07-28 | 6 |
| Si el servidor OAuth de Supabase acepta el parámetro `resource` (RFC 8707) y los CIMD, y si un usuario anónimo puede dar su consentimiento | 6 (una prueba corta antes de construir) |
| Si Claude pide permiso cuando una pantalla llama a una herramienta que solo ve la pantalla (una guía de terceros dice que no), y si ChatGPT respeta `visibility` | 6 (con una pantalla de prueba, antes de poner botones con efecto) |
| Si el SDK nuevo en paquetes y la 2.x de MCP Apps funcionan sin sesiones como el 1.32.2 (D8) | 6 (una prueba corta al empezar) |
| Cuánto cuesta una rama de Supabase frente a un segundo proyecto para preproducción | 7 |
| Latencia real entre Cloud Run y la base | 4 (medida, no estimada) |

## 3. Vista general

```
                    ┌──────────────── Google Cloud (una región) ────────────────┐
 navegador ──HTTPS──▶  web (Next.js, N instancias, sin estado)                   │
 asistente ──MCP────▶    /api/chat (SSE) · /api/mcp · consola · cumplimiento     │
                    │        │ guardián → herramientas → motor (en memoria)      │
                    │        ▼                                                    │
                    │  ingesta (misma imagen, otro servicio, sin clave de modelo) │
                    │        ▲ ficheros que no son de fiar: se leen aparte        │
                    │  trabajos programados: lunes · públicos · caducar · cola    │
                    └────────┬──────────────────────────────────────────────────┘
                             │ rol `faro_app` (RLS por espacio) · transacciones
                             ▼
                    ┌──────────────── Supabase ─────────────────┐
                    │ Postgres: bronze · silver · ref · sec ·    │
                    │           gold · agent · plataforma        │
                    │ Storage: originales, por su huella         │
                    │ Auth: servidor OAuth para el MCP           │
                    └────────────────────────────────────────────┘
                             ▲
                    API de Claude (clave del usuario) · Gemini (voz)
```

## 4. Los conceptos

- **Espacio.** La unidad de aislamiento. Todo dato de cliente lleva su `espacio_id`. En un banco de verdad, un espacio es **una entidad**. En la demo, cada visitante recibe **un espacio efímero**, copia de una plantilla.
  Un solo concepto resuelve tres cosas: la privacidad de lo que sube un visitante, que dos visitantes no se pisen (hoy «Pausar Hedge» de uno para a todos) y el camino a varias entidades.
- **Plantilla.** El espacio con los clientes de la demo. Se arma desde `datos/` por la misma puerta de ingesta que todo lo demás. Nadie escribe en él.
- **Persona.** Quién actúa dentro de un espacio: un cliente, una gestora o cumplimiento. Hoy son constantes en `lib/sesion.ts`; pasan a ser datos.
- **Identidad.** Cómo se sabe quién es. En la demo, una cookie firmada del visitante más la persona que elige. Detrás de una interfaz, para que un banco ponga su inicio de sesión.
- **Datos públicos.** IPC, tipos de cambio, bancos centrales, empresas cotizadas, glosario y ley. No son de nadie: sin espacio, versionados, solo lectura.

Copiar la plantilla cuesta unos cientos de filas. Los ficheros originales y el texto de las páginas de los PDF no se copian: van por su huella y se comparten.

## 5. Los datos

Se conservan las seis capas y se añade `plataforma`.

| Capa | Qué guarda | Novedad |
|---|---|---|
| `bronze` | El fichero tal cual, sus filas y sus páginas, por su huella | Los originales, en Storage. Qué espacio conoce qué fichero |
| `silver` | Movimientos y valoraciones tipados | Los movimientos cuelgan de un **extracto**: uno nuevo no pisa el anterior. `silver.derivados`: lo que un lector saca de un PDF (posiciones, secciones, detalle, calendario), con la versión del lector |
| `ref` | Catálogo, comité, modelo, ley, datos públicos, formatos, empresas | `ref.documentos`: los JSON de referencia que el código lee enteros, versionados por fecha y con su fuente |
| `sec` | Clientes, carteras, tipo de servicio | Personas, canal, entidad de cada cartera, interruptores de la gestora |
| `gold` | La salida del motor con su versión | Sin cambios: es la foto para auditar, no una caché |
| `agent` | Lo que pasa al usar Hedge | Casi todo es nuevo: ver abajo |
| `plataforma` | Espacios, topes, cola de trabajos, accesos del MCP | Nueva |

### A dónde va cada almacén de hoy

| Hoy | Mañana |
|---|---|
| `datos/clientes.json` y las altas en memoria | `sec.clientes`, `sec.carteras`, `sec.personas` |
| Excel y CSV leídos al arrancar | `bronze.*` → `silver.movimientos` (por extracto) |
| El informe de 61 páginas, leído al arrancar | `silver.valoraciones` y `silver.derivados` |
| `datos/ref/*.json` y `*.csv` | `ref.documentos` (y tablas propias para catálogo, modelo y tramos) |
| Los PDF de estrategia | `bronze.paginas_pdf`; el índice de búsqueda se arma en memoria, por huella |
| Hilos en memoria (`bandeja`) | `agent.hilos`, `agent.hilo_mensajes` |
| `datos/memoria/` | `agent.objetivos`, `agent.vigias`, `agent.compromisos`, `agent.notas` |
| `datos/dudas/`, `datos/reuniones/` | `agent.dudas`, `agent.actas` |
| Fondos y propuestas subidos (memoria) | `agent.subidos` y Storage |
| `datos/formatos/`, `datos/empresas/` | `ref.formatos`, `ref.empresas_aprendidas` |
| `datos/frases/`, `datos/plantillas/` | `agent.frases`, `agent.escritas` |
| Recibos y preguntas (memoria, 2.000) | `agent.turnos` |
| `datos/sellos/` | `agent.compartidas` |
| `datos/cumplimiento/registro.jsonl` | `agent.cumplimiento` (solo se añade) |
| `datos/lunes/` | `agent.lunes` |
| `datos/actas/` (el acta del MCP) | `agent.mcp_actas` |
| Conversaciones (memoria) | `agent.conversaciones` |
| Interruptores, pausa, visitas, novedades (memoria) | `sec.controles`, `agent.visitas`, `agent.novedades` |
| Cerrojos del chat y topes de subida (memoria) | `agent.conversaciones` (cesión) y `plataforma.consumo` |
| Sesiones del MCP y sus evidencias (memoria) | `agent.mcp_evidencias`, `plataforma.accesos` |

### Las migraciones

- Las 3 del repo que no se aplicaron se quedaron viejas (los hilos de hoy tienen citas, avisos y respuestas compartidas). Como nunca se aplicaron, **se sustituyen** por migraciones nuevas. Las 2 aplicadas no se tocan.
- Las versiones aplicadas en el proyecto no coinciden con los nombres del repo (se aplicaron con otra marca de tiempo). Se concilian antes de aplicar nada.
- Lo que hay cargado (3 clientes del 12/12) se puede volver a generar desde el repo. Propongo **vaciarlo y sembrar la plantilla** por la puerta de ingesta (decisión D5, con tu sí expreso: es un borrado).

## 6. El aislamiento

Tres barreras, cada una por su cuenta:

1. **El guardián** (como hoy): tipo de servicio, banca privada o por su cuenta, lo de otra entidad, los interruptores.
2. **La puerta de datos atada a un espacio.** `Datos` no recibe el espacio en cada llamada: la instancia nace atada a él. El código de una herramienta no puede pedir otro.
3. **La base.** La web entra con el rol `faro_app`, que **no** puede saltarse las políticas (RLS). Cada petición abre una transacción y fija el espacio y el papel (`set local`). Las políticas solo dejan ver las filas de ese espacio.
   - Además, dos reglas de negocio bajan a la base: con papel de gestora no se leen los objetivos ni los vigías del cliente, ni lo que tiene en otra entidad.
   - `agent.cumplimiento` no admite cambios ni borrados para `faro_app`.

`service_role` queda para lo que de verdad lo necesita: Storage, sembrar, copiar una plantilla y caducar espacios. No llega al código que atiende a un visitante.

**Storage.** Un bucket privado. Los originales se guardan por su huella. Nadie los lee con una dirección pública: los sirve la web, tras comprobar el espacio y el papel.

**Test de aislamiento.** Dos espacios con datos distintos y, por cada puerta (chat, consola, cumplimiento, Fuentes, documentos, informe, enlace compartido, MCP), la prueba de que uno no ve nada del otro. Otro test entra con `faro_app` sin fijar espacio y comprueba que no ve ninguna fila.

## 7. La puerta de datos

- **Todo almacén es una interfaz asíncrona.** Hoy varios son clases que leen un fichero al nacer y contestan sin esperar. Se les pone interfaz y sus métodos pasan a devolver promesas.
- **Dos implementaciones de cada una:** ficheros (la de hoy, para tests, evals y CLI) y Postgres (para la web).
- **Un mismo contrato.** Una batería de tests por interfaz que pasa por las dos. Lo que una hace, la otra lo hace igual.
- **Caché, sin perder la verdad.** Un extracto no cambia nunca: uno nuevo es otro extracto. Así, lo leído de un extracto se guarda en memoria por su huella y nunca queda viejo. En cada petición, una consulta dice qué extracto es el vigente de cada cartera. Lo mismo con los documentos de referencia, por su versión.
- **Las cifras no cambian de sitio.** El motor sigue calculando en memoria con los movimientos que le da la puerta. `gold` guarda la foto con su versión para auditar.

## 8. La conversación

- **Estado.** `agent.conversaciones` guarda el documento de la conversación (mensajes, evidencias, lo ofrecido, lo pendiente) con un número de versión.
- **Una pregunta a la vez.** Hoy es un conjunto en memoria. Pasa a ser una **cesión** en la fila: la toma una instancia con una sola sentencia atómica y caduca sola si la instancia muere.
- **El turno se cierra de una vez.** Al acabar una respuesta, una sola transacción guarda: la conversación nueva, el turno (pregunta, traza, recibo, tokens y coste) y el apunte de cumplimiento. O entra todo o no entra nada. Hoy son escrituras sueltas.
- **Si la instancia muere a media respuesta**, no se ha guardado nada: el navegador avisa y el cliente repite la pregunta. No queda media conversación.
- **El registro de cumplimiento** sigue encadenado. Para que dos instancias no escriban el mismo eslabón, cada apunte toma un cerrojo de transacción por espacio.
- **Nada se hace «después de responder».** Lo que hoy ocurre tras la respuesta (observar una pregunta repetida, escribir una plantilla) pasa a la cola de trabajos. Así vale la facturación por petición.
- **El streaming** (SSE) no necesita afinidad: una respuesta es una sola petición.

### 8b. El historial y lo que Hedge recuerda (aprobado el 14/12; hecho en la fase 4, decisión 88)

Pedido por el usuario desde otra sesión: «no se puede perder conversaciones, tiene que [ser] el agente inteligente». Hoy la conversación va con la cookie y «Nueva conversación» la borra.

- **La conversación es de la persona, no del navegador.** Se guarda por espacio y persona. Vuelve desde otro dispositivo y sigue donde lo dejó.
- **Varias conversaciones, con su lista.** «Nueva conversación» archiva la anterior en vez de borrarla. Cada una, con su fecha y un título que pone el código (la primera pregunta).
- **Cada turno se guarda al cerrarse** (§8), con sus cifras, sus fuentes y su recibo. En el historial, una respuesta antigua se ve como se dijo, con la fecha de sus datos, y «Repetir la cuenta» la vuelve a calcular con los de hoy.
- **Hedge recuerda de qué se habló, nunca las cifras.** Dos piezas:
  1. Al cerrar una conversación, el código escribe su resumen sin modelo y sin números: qué se preguntó, qué herramientas y respuestas fijas se usaron, qué productos se nombraron, qué quedó ofrecido o pendiente.
  2. Una herramienta nueva, `conversaciones_anteriores` (al final del catálogo): busca en las conversaciones de ese cliente y devuelve fecha, pregunta y tema, con los números quitados. Para decir una cifra, Hedge vuelve a llamar a la herramienta que la calcula, con los datos de hoy.
- **Lo garantiza el auditor, no el prompt:** las cifras de otra conversación no están entre las evidencias de esta, así que una cifra «recordada» se bloquea como cualquier número sin origen.
- **Cómo encaja con la decisión 60** («Hedge no recuerda la conversación: solo lo apuntado para vigilarlo»): cambia la primera mitad. Lo vigilado (objetivos, vigías, compromisos) sigue igual, con dueño, fuente y estado. Lo nuevo es un recuerdo de temas, que el cliente ve entero en su historial y puede borrar.
- **Quién ve qué: lo mismo que hoy.** La gestora no ve las conversaciones de sus clientes (solo las dudas, sin texto). Cumplimiento ve su registro, como hoy. El historial es del cliente; el de la gestora con su Hedge, de ella.
- **Decidido (14/12):** el cliente puede borrar una conversación suya; su apunte de cumplimiento no se borra (es el registro de la entidad). Cuánto se guarda una conversación queda para la fase 5, con la vida de un espacio.

## 9. La ingesta

**Una sola puerta**, `ingerir(espacio, fichero, bytes, ficha, origen)`, y varias fuentes delante:

| Fuente | Origen |
|---|---|
| La carpeta de la entidad (hoy `datos/entrada/`) | un bucket de la entidad, o la carpeta en local |
| Lo que sube un visitante en la web | la pantalla nueva de subir ejemplos |
| El CLI (`pnpm importar`) | como hoy |
| La API de un banco, más adelante | la misma puerta |

- **El camino** no cambia: bronze (tal cual, con su huella) → silver (validado) → motor → gold. `importarCliente` se reutiliza y gana lo que le falta: canal, servicio por cartera y dar de baja.
- **Ficheros que no son de fiar.** Un Excel es un zip y un PDF puede estar hecho para colgar al lector. Se leen en un servicio aparte (`ingesta`: la misma imagen, otra cuenta de servicio, sin la clave del modelo), con límite de tamaño, de tiempo y de memoria. La web solo deja el fichero en cuarentena, apunta un trabajo y enseña su estado.
- **Los errores de lectura**, a la vista y en claro, con su fila, como en Fuentes.
- **El modelo, solo con un botón.** Si el formato de un banco necesita el modelo, se dice en pantalla y cuenta para su tope (§11). El formato aprendido se guarda y la próxima vez no gasta.
- **La carpeta de la entidad** deja de mirarse cada 3 segundos desde la web: un fichero nuevo en el bucket apunta un trabajo.

## 10. El MCP

- **Sin estado.** El servidor no guarda sesiones en memoria. Con el SDK de hoy, en su modo sin sesiones; cuando llegue la especificación 2026-07-28, ya es así por diseño.
- **Las evidencias son de quien se conecta, no de la sesión.** Cada cifra que da una herramienta se guarda en `agent.mcp_evidencias`, ligada al acceso. `comprobar_cifras` lee de ahí, desde cualquier instancia.
- **Accesos.** `plataforma.accesos` guarda la huella de cada token, su espacio, su persona, sus interruptores y su caducidad. Se crean y se retiran sin reiniciar. Un cliente subido por un visitante recibe el suyo.
- **Tres formas de entrar**, de más simple a más completa:
  1. Token en la cabecera `Authorization` (Claude en todas sus formas, Claude Code, Gemini CLI).
  2. OAuth 2.1 (ChatGPT, la app de Gemini y quien lo prefiera): metadatos de recurso protegido, comprobación de audiencia, CIMD y, por compatibilidad, DCR.
  3. Nunca el token en la dirección: la especificación lo prohíbe.
- **Quién emite los tokens de OAuth** (decisión D4): Supabase Auth como servidor de autorización, con una pantalla nuestra de consentimiento («¿Como quién quieres conectar?»). Antes de construir, una prueba corta de los tres puntos de «Por comprobar». Si alguno falla, el servidor de autorización lo hacemos nosotros.
- **Conformidad.** `pnpm conformidad` gana una vía con OAuth y las reglas de la especificación nueva, y se pasa contra lo desplegado.

### 10b. Pantallas de Hedge dentro de la conversación (MCP Apps; añadido el 14/12 con el sí del usuario, va en la fase 6)

Hoy, quien usa Hedge desde un asistente solo recibe texto: ni gráficos ni las tarjetas de la web. Con MCP Apps (§2), una herramienta puede llevar una pantalla que el asistente pinta dentro del chat.

**Por qué.**
- **Las cifras no pasan por el modelo.** Por MCP no hay auditor obligatorio: `comprobar_cifras` es voluntario. Una pantalla se pinta con el resultado de la herramienta (`structuredContent`), no con lo que escribe el modelo. Es la forma más fuerte de cumplir la regla 1 por MCP.
- **Lo mismo que en la web:** cada cifra se toca y dice de dónde sale, y la gestora tiene sus tarjetas y sus botones.

**Falta una pieza antes: la gestora por MCP.** Hoy un token da acceso a un cliente (`src/mcp/http.ts`). Con los accesos por persona de §10, un acceso de gestora abre su puerta (`ejecutarHerramientaGestor`), con sus herramientas y solo sus clientes. Sin pantallas, también sirve: la gestora puede hablar con su Hedge desde Claude.

**Qué pantallas, en este orden:**
1. **Del cliente, solo para ver:** el saldo, los gráficos del catálogo (evolución, reparto, costes) y sus productos. No dependen de la fase 4: se pueden probar en local con Claude Desktop.
2. **De la gestora, solo para ver:** «Tu semana» (cada cliente que la espera, con su nota), la hoja de la reunión y el acta.
3. **Botones con efecto:** en la gestora, «Confirmar la cita» y «Proponer otra hora»; en el cliente, pedir cita. Solo cuando la web y el MCP lean de la misma base (fase 4): si la gestora confirma en Claude, el cliente lo tiene que ver en la web.
4. **Abrirla sin pedírsela a Claude y fijarla en la barra lateral:** con el servidor desplegado (fase 7).

**Las reglas:**
- **La pantalla no calcula**, como la web: formatea lo que da la herramienta. Cada cifra lleva su `ref` y su fuente.
- **Un botón con efecto es una herramienta que solo ve la pantalla** (`visibility: ['app']`), nunca el modelo. Entra por la misma puerta (`ejecutarHerramienta` o la de la gestora), con el acceso de quien la usa, y el guardián decide igual. Lleva su anotación de efectos (`CON_EFECTOS`). El botón dice qué hace y a quién le llega: si Claude no pide permiso al llamarla (por comprobar, §2), el clic es el único consentimiento.
- **Lo que Claude puede hacer en una pantalla solo cambia lo que se ve:** elegir un cliente, un periodo o un filtro. Nunca pulsa un botón con efecto.
- **Lo que la pantalla escribe a Claude** (un mensaje al modelo) lleva referencias, nunca números.
- **Una página aislada:** no hace peticiones fuera (CSP sin dominios externos), no guarda nada en el navegador y no lleva claves. Todo le llega por la herramienta.
- **Sin pantalla no cambia nada:** cada herramienta sigue dando su texto y sus cifras. ChatGPT también pinta estas pantallas; Claude Code y Gemini CLI se quedan con el texto.
- **Hedge sigue sin ejecutar nada:** una cita confirmada no es una operación; las propuestas siguen siendo hilos.

**Cómo se construye.** Cada pantalla es una página HTML que lleva todo dentro (`ui://hedge/<pantalla>`). Se compila aparte, dentro del espacio de trabajo, desde componentes compartidos con la web (el gráfico, la tarjeta de un cliente), con el tema de Hedge y las variables de estilo del asistente. El SDK, según D8.

**Conformidad.** `pnpm conformidad` comprueba que el modelo no ve las herramientas de solo pantalla, que cada `ui://` se sirve y es una página válida y que cada herramienta con pantalla sigue dando texto. Comprueba también que una herramienta de pantalla llamada sin acceso, o por otro cliente, se para. Cada pantalla se prueba además con un anfitrión de prueba.

**Hecha cuando:** en Claude Desktop (local) y en claude.ai (remoto), el cliente ve su saldo y sus gráficos, la gestora ve «Tu semana» y confirma una cita, el cliente la ve en la web, y la conformidad pasa sin fallos.

## 11. Los topes

- **Un contador en la base**, atómico: suma y comprueba en la misma sentencia. Vale con cualquier número de instancias.
- **Qué cuenta:** el modelo grande, el enrutador, el escritor, el mapeo de formatos, la voz y las subidas.
- **Dos ventanas:** por espacio (el visitante) y por día en total.
- **Además de contar veces, cuenta dinero.** Cada turno guarda sus tokens. Con la tabla de precios por modelo sale el gasto del día, y hay un presupuesto diario en dólares.
- **Al llegar al tope:** un mensaje claro. Los botones y las respuestas fijas siguen funcionando, porque no gastan.
- **Todo por variable de entorno.** Y además, el límite que pongas tú en la consola de Anthropic.
- **Límite de espacios vivos.** Los espacios de la demo caducan (propongo 48 horas) y hay un máximo a la vez.

## 12. Los trabajos

Una **cola en Postgres** (`plataforma.trabajos`) y unos pocos trabajos programados con Cloud Scheduler:

| Trabajo | Cuándo | Qué hace |
|---|---|---|
| `cola` | al apuntarse un trabajo y cada pocos minutos | ingesta, plantillas que se escriben solas, lo que antes iba «después de responder» |
| `lunes` | domingo por la noche | envía el lote; más tarde lo recoge |
| `publicos` | cada día | IPC, tipos de cambio y reuniones de bancos centrales |
| `caducar` | cada hora | borra los espacios de demo vencidos y sus ficheros |

El ataque nocturno sigue en GitHub Actions: es una prueba, no parte del servicio.

## 13. El despliegue

- **Una imagen** (Docker) con tres arranques: `web`, `ingesta` y `trabajo`.
- **Región** (decisión D1): propongo **Fráncfort** para Cloud Run, junto a la base. Una respuesta fija hace varias consultas y tiene que salir al momento. Todo queda en la UE.
- **Instancias.** Mínimo 1 para no esperar al arranque; ya no es una condición para que funcione.
- **Secretos** en Secret Manager: la clave de Claude, la conexión de `faro_app`, la de servicio de Supabase, el secreto de las cookies (con rotación) y la de voz. Los pones tú; el código no los escribe ni los enseña.
- **Entornos:** local (Supabase en Docker), preproducción y producción. Cada uno con su base.
- **Entrega continua** (GitHub Actions): tests, tipos y evals sin modelo → imagen → migraciones → revisión nueva con 0 % de tráfico → pruebas de humo y conformidad contra su dirección → tráfico. A preproducción, solo; a producción, con tu sí. Volver atrás es mover el tráfico a la revisión anterior.
- **Migraciones:** siempre hacia delante y compatibles con la versión anterior del código, para que una revisión vieja y una nueva convivan durante el cambio.
- **La clave de Claude** sigue siendo la tuya, por la API de Anthropic (lotes y repuesto de modelo en el servidor). Facturarlo por Google Cloud es posible y lo dejo anotado como opción.

## 14. Verlo y protegerlo

- **Registros** en JSON, con un identificador por petición que llega hasta el turno guardado. Sin textos de clientes: alias, vía, herramientas, tiempos y tokens.
- **Medidas:** preguntas por vía (fija, enrutador, modelo), bloqueos del auditor, coste por día, tiempo hasta la primera palabra, errores de ingesta.
- **Alertas:** gasto diario cerca del presupuesto, errores, cola atascada, base sin conexión.
- **Salud:** un punto de vida y otro de «listo» (con base).
- **Seguridad:** cabeceras estrictas, cookies firmadas y con rotación, topes por espacio, validación del tipo real de cada fichero, Storage privado, el rol mínimo en la base y una revisión de seguridad antes de abrir.
- **Copias:** las de Supabase según su plan, y un volcado programado a un bucket. Recuperar se prueba una vez de verdad.

## 15. Lo que queda fuera, dicho claro

- Inicio de sesión de verdad para clientes de un banco. La demo usa personas de ejemplo; la interfaz `Identidad` deja el hueco.
- Varias regiones y alta disponibilidad de la base.
- Conectar el calendario real de la gestora, precios de mercado de un proveedor y la API de un custodio. Las puertas existen (`AgendaGestor`, `FuenteEmpresas`, la ingesta).
- Cifrado por cliente con claves propias.

## 16. Decisiones que te pido

**Decididas el 15/12** (Juan, en otra conversación, pasado por otra sesión): **D3** sí, la ingesta en un servicio aparte; **D4** Supabase Auth emite los tokens de OAuth; **D6** 48 horas y como mucho 300 espacios vivos; **D8** la alternativa: seguir con el protocolo de MCP Apps escrito a mano sobre el SDK 1.32.2, sin el SDK nuevo por ahora. **D1 y D7, el 15/12** («acepto Fráncfort y acepto local y producción y luego preproducción»): Cloud Run en Fráncfort (`europe-west3`), en el proyecto de Google Cloud `hedge-517803`; primero local y producción, y preproducción después. D2 ya estaba; vaciar lo del 12/12 (D5) espera su sí en el momento.

| # | Decisión | Propongo | Alternativa |
|---|---|---|---|
| D1 ✅ (15/12) | Región de Cloud Run | **Elegida:** Fráncfort (`europe-west3`), junto a la base | Madrid, con unas decenas de milisegundos más por consulta (se mediría) |
| D2 | Cómo entra la web en la base | Rol propio con RLS por espacio y conexión directa | Seguir solo con `service_role` y funciones: menos cambio, y el aislamiento depende solo del código |
| D3 ✅ (15/12) | Leer ficheros que no son de fiar | **Elegida:** servicio `ingesta` aparte, misma imagen | Un hilo aparte dentro de la web, con límites: una pieza menos y una barrera menos |
| D4 ✅ (15/12) | OAuth del MCP | **Elegida:** Supabase Auth, tras una prueba corta | Servidor de autorización propio |
| D5 | Lo cargado en Supabase el 12/12 | Vaciar y sembrar la plantilla por la puerta nueva | Migrarlo en el sitio |
| D6 ✅ (15/12) | Vida de un espacio de demo | **Elegida:** 48 horas, y como mucho 300 espacios a la vez | Otro plazo |
| D7 ✅ (15/12) | Preproducción | Un segundo proyecto de Supabase o una rama, según coste | **Elegida, para empezar:** solo local y producción; preproducción después |
| D8 ✅ (15/12, la alternativa) | SDK del MCP (añadida el 14/12, por §10b) | El SDK nuevo en paquetes (`@modelcontextprotocol/server`) y la 2.x de MCP Apps, al rehacer el servidor sin estado en la fase 6, tras una prueba corta | **Elegida:** seguir con el 1.32.2 y el protocolo de MCP Apps escrito a mano: menos cambio, pero las versiones nuevas de MCP Apps salen en la 2.x |

## 17. Las fases

Cada fase se cierra funcionando, con sus tests, `CONTEXTO.md` y su decisión en `docs/decisiones.md`. Antes de la siguiente, tu sí.

| Fase | Qué | Está hecha cuando |
|---|---|---|
| 0 | Este documento | Lo apruebas |
| 1 ✅ | **Contrato.** Interfaces asíncronas para cada almacén y para el estado de la web; tests de contrato; la sesión con espacio y persona. Además: el modelo por variable, los topes (sobre la interfaz) y los evals con tu suscripción | Nada cambia de comportamiento. Los mismos tests, en verde |
| 2 ✅ | **Esquema.** Migraciones nuevas, RLS, rol `faro_app`, la siembra de la plantilla. En local con Docker | Se aplican desde cero. El test de aislamiento de la base pasa. En tu proyecto, aplicadas el 14/12 con tu sí; vaciar lo del 12/12 y sembrar, **pendiente** |
| 3 ✅ (en local) | **Postgres detrás de la puerta.** `DatosPostgres` y cada almacén | El contrato pasa por las dos. Las cifras de referencia, al céntimo. Storage y el repartidor de conexiones, contra tu proyecto (**pendiente**) |
| 4 ✅ (en local) | **Web sin estado.** Conversación, turno atómico, cesión, cola | Dos procesos de la web contra la misma base; se mata uno a media respuesta y no queda nada a medias. Hecho con procesos de verdad y con dos instancias de la web |
| 5 ✅ (en local) | **Espacios y subir ejemplos.** Copia de la plantilla, caducidad, la pantalla de subida, el servicio de ingesta | Un test por puerta: un visitante no ve nada de otro. Ficheros rotos y hostiles, parados. Hecho: decisión 89; la migración, **por aplicar** en tu proyecto (con tu sí) |
| 6 ✅ (en local) | **MCP.** Sin estado, accesos en la base, OAuth; la gestora por MCP y las pantallas dentro de la conversación (§10b) | `pnpm conformidad` ampliado, sin fallos, también con las pantallas. Hecho: decisión 90. **Pendiente:** el emisor de OAuth (D4), los botones con efecto (D8), la migración en tu proyecto, y Claude Desktop y claude.ai con las pantallas (fase 8) |
| 7 | **Infraestructura.** Imagen, Cloud Run, secretos, entrega continua, trabajos, registros, alertas y copias | Un cambio llega solo a preproducción y, con tu sí, a producción. Se vuelve atrás en un paso |
| 8 | **Pruebas de verdad.** Conformidad contra lo desplegado, evals reales (Opus y Sonnet), ataque real, carga, revisión de seguridad, Playwright entero y los asistentes de verdad | Los informes, en el repo. Los que gastan los lanzas tú |
| 9 | README, documentación, vídeo y entrega | — |

### Lo aprendido al hacer la fase 1 (para las siguientes)

- **Dos puertas bastan:** todo lo que Hedge guarda cabe en un cajón (documentos con clave, cambio de una vez) o en un diario (solo se añade). Postgres implementa esas dos y hereda todos los almacenes. Los contratos están en `tests/contrato/`.
- **Los hilos son documentos enteros** (un hilo con sus mensajes y su historial), no filas sueltas: cada paso es un `cambiar` de una vez. En Postgres, una fila por hilo con su JSON, o tablas con una transacción; el contrato es el mismo.
- **La caché de carteras va por la identidad de la lista de movimientos:** con Postgres, cada lectura dará una lista nueva. Hará falta otra clave (la huella del extracto) o no cachear entre peticiones.
- **El turno aún no es atómico entre almacenes:** la conversación se guarda entera o no se guarda, pero el recibo, el apunte de cumplimiento y los topes se escriben por separado. Juntarlos es de la fase 4.
- **La ventana «por visita» de los topes es por sesión.** Con espacios (fase 5) pasa a ser por espacio, como dice §11.
- **Lo que se pide antes de gastar se cuenta aunque luego falle la llamada.** Es a propósito: un error repetido no puede saltarse el tope.
- **El directorio de personas se lee una vez por petición** y después se consulta sin esperar: así las páginas no hacen una lectura por cada nombre.

### Lo aprendido al hacer la fase 2 (para las siguientes)

- **Hecho, decisión 86:** tres migraciones nuevas, 47 tablas (20 cajones y 4 diarios entre ellas), todas con RLS y 108 políticas; `pnpm base lista` levanta, aplica desde cero y siembra; `tests/base.test.ts` (40) prueba el aislamiento.
- **Respecto a §5, dos cambios de forma:** los hilos son un cajón (`agent.hilos`, el hilo entero en su JSON), no dos tablas; lo subido son dos cajones (`agent.fondos_subidos` y `agent.propuestas_subidas`), como en el código.
- **La pila local no es la de Supabase entera:** solo su imagen de Postgres (no hay CLI de Supabase en esta máquina). Trae los roles; la tabla de Storage se crea aparte (`supabase/local/antes.sql`). PostgREST, Auth y Storage se probarán contra el proyecto.
- **En tu proyecto las dos migraciones aplicadas tienen otra marca de tiempo** (`20261212130336` y `20261212131550`): se reconocen por el nombre. Al aplicar las nuevas se puede usar el conector de Supabase o `pnpm base aplicar --en-esa-base` con `FARO_BASE_URL`.
- **Para aplicar en tu proyecto hace falta, en este orden y con tu sí:** (1) aplicar las tres migraciones (no borran nada); (2) vaciar lo cargado el 12/12, que es un borrado (D5); (3) sembrar; (4) ponerle contraseña a `faro_app` (`alter role faro_app login password …`, la pones tú).
- **Conexión:** la directa de Supabase es IPv6 (IPv4 con un añadido de pago); el repartidor compartido es IPv4 y en modo transacción no admite sentencias preparadas. La web usará ese, con una transacción por petición (`plataforma.entrar` es local a la transacción). Un rol propio entra por el repartidor como `faro_app.<ref del proyecto>`: por comprobar en la fase 3.
- **`service_role` no lee las tablas:** solo ejecuta las funciones `public.faro_*`. Lo que el servicio de ingesta o el de trabajos necesite leer, por una función.
- **Las políticas con una subconsulta por fila** (movimientos → cartera → cliente) son correctas pero no están medidas con volumen. Se mide en la fase 3; si hace falta, el alias del cliente baja a la tabla de movimientos. (Medido en la fase 3: no ha hecho falta; ver abajo.)
- **Para la fase 3:** el cajón y el diario de Postgres son dos clases sobre estas tablas (`cambiar` = `select … for update` + `upsert` en una transacción; `todos` ordena por `orden`); `Datos` lee `silver`, `ref.documentos` y `silver.derivados`. La caché por huella del extracto ya tiene de dónde salir (`silver.extractos.id`).
- **Para la fase 5:** copiar la plantilla es recorrer `plataforma.almacenes` y las tablas con `espacio_id`; caducar ya está (`faro_caducar_espacios`, devuelve las rutas de Storage que borrar).

### Lo aprendido al hacer la fase 3 (para las siguientes)

- **Hecho, decisión 87:** el cajón y el diario de Postgres, cada almacén sobre su tabla, `DatosPostgres`, los originales por su huella y la migración `puerta_de_postgres`. Con la demo sembrada, las dos puertas dan lo mismo: cada respuesta fija, con sus cifras y su recibo.
- **Cómo se usa** (`faro/plataforma/postgres`): `conectar(url, { como: 'faro_app' })` una vez por proceso; por petición, `entradaA(sql, { espacio, persona })`, `new DatosPostgres({ entrada, sistema, originales, escritura })` y `almacenesEn(entrada)`. La web (fase 4) solo tiene que elegir esto en lugar de `DatosLocales` y `estadoEnMemoria`.
- **`DatosPostgres` es por petición**, no por proceso: recuerda lo leído mientras dura. La caché de carteras entre peticiones (fase 1) necesita otra clave: `silver.extractos.id` del extracto vigente.
- **`jsonb` reordena las claves de un objeto.** Por eso cada documento lleva también `escrito json`. Quien escriba por SQL a mano en un cajón tiene que poner los dos, o dejar `escrito` en nulo (se lee entonces `doc`).
- **Una política que llama a una función por fila se nota con volumen.** Medido: 0,6 s para los hilos de un cliente con 10.000 en el espacio. Ahora se calculan una vez por consulta. Una migración que cree un almacén nuevo llama al final a `plataforma.politicas_de_una_vez()`; `tests/base.test.ts` falla si queda alguna fila a fila. `pnpm base medir` lo repite cuando haga falta.
- **Leer por dueño:** `cajon.todos({ cliente })` entra por el índice. `todos()` sin nada sigue trayendo todo lo que se ve: con 8.000 hilos a la vista son unos 70 ms. La consola de la gestora (fase 4) tendrá que pedir por estado o por páginas, no todo.
- **Dos permisos distintos para escribir:** lo que llega de la entidad lo escribe `service_role` por `public.faro_*` (`escrituraEn`); lo que cambia una persona (un hilo, un objetivo, una conversación) lo escribe ella como `faro_app`, y la política decide. En la fase 5 la primera será la conexión del servicio de ingesta.
- **Sin probar contra tu proyecto:** `originalesEnStorage` (solo con un Storage de mentira; las rutas son las de su API REST) y el límite de conexiones del repartidor en modo transacción. Las dos necesitan el proyecto con las migraciones aplicadas.
- **Para la fase 4:** el turno entero (conversación, recibo, apunte de cumplimiento, topes) en una sola transacción es posible: todos los almacenes aceptan la misma `Entrada`. Falta una `Entrada` que reutilice una transacción ya abierta.
- **Para la fase 5:** copiar la plantilla tiene que copiar también `escrito` y las filas de `bronze.espacio_ficheros` (los originales no se copian: van por su huella). Lo que sube un visitante ya entra por `plataforma.apuntar_subido`, con tope de 500 por persona.

### Lo aprendido al hacer la fase 4 (para las siguientes)

- **Hecho, decisión 88:** una puerta por petición (`Plataforma.para` → `Hedge`), la conversación de la persona con su lista y `conversaciones_anteriores`, el turno de una vez, la cola con su trabajador, los movimientos por extracto entre peticiones, los hilos por estado y la migración `turno_y_cola`.
- **Cómo se usa:** en la web, `FARO_DATOS=postgres` (y `FARO_BASE_URL`, o la base local); `pnpm trabajos` al lado, para la cola y la carpeta de la entidad. Para probar dos instancias: `faro-web-postgres-a` y `-b` en `.claude/launch.json`.
- **Dos que empiezan a la vez crean dos:** «tomar la que está en marcha, o empezar una» no basta cuando no hay ninguna; se resuelve después de crear, quedándose la de número más bajo. Lo encontró el test con procesos; con uno solo no se veía.
- **Matar `tsx` no mata al proceso de verdad:** `tsx` lanza otro `node`. Para probar una instancia que se cae, se lanza `node --import tsx` y el proceso se mata a sí mismo.
- **Un `next dev` por carpeta:** dos instancias del mismo proyecto necesitan cada una su `distDir` (`FARO_NEXT_DIR`).
- **Una cookie vale para todos los puertos de `localhost`:** con el mismo `FARO_SESION_SECRETO`, entrar en una instancia vale en la otra, como detrás de un balanceador.
- **La cesión no se renueva:** una instancia que se cae deja esa conversación ocupada hasta 5 minutos. Si molesta, la cesión se renueva mientras se responde (un latido) y se acorta.
- **Para la fase 5:** la plataforma ya recibe el espacio de cada petición; falta que la sesión lo traiga del visitante (hoy, el de la demo) y copiar la plantilla. Los movimientos guardados por extracto valen igual (el id es de un espacio).

### Lo aprendido al hacer la fase 5 (para las siguientes)

- **Hecho, decisión 89:** un espacio por visitante (copia de la plantilla, 48 horas, un máximo de espacios vivos), la visita en su propia cookie, caducar con los originales que ya no usa nadie, y subir un cliente de ejemplo leído en otro proceso.
- **D6 va como propuse** (48 horas y 300 espacios a la vez, `FARO_ESPACIO_HORAS` y `FARO_ESPACIOS_MAXIMO`), a la espera de tu sí; la base acota lo que pida la web (de 1 a 168 horas, como mucho 5.000).
- **D3, a medias:** el lector va en su propio proceso (memoria, tiempo, sin entorno), lanzado por el trabajador. El servicio aparte, con su cuenta, es de la fase 7.
- **Un formulario dentro de otro no existe en HTML:** el navegador quita el de dentro y lo que se envía es el de fuera (por GET). En `/entrar` cada tarjeta lleva el suyo (`display: contents`).
- **`postgres.js` lee `infinity` como una fecha inválida:** para «no caduca», se compara antes de convertir.
- **Los movimientos de un extracto se recuerdan entre peticiones:** un test que borra filas por debajo tiene que hacerlo antes de que nadie los lea (en la vida real un extracto no cambia).
- **`new URL('./x', import.meta.url)` lo empaqueta Next como un fichero:** lo que solo usa el trabajador calcula sus rutas al usarlas.
- **Para la fase 6:** los accesos del MCP llevan su espacio; un cliente subido por un visitante puede recibir el suyo. La carpeta de la entidad escribe en la plantilla: lo nuevo lo reciben los espacios que se abran después.

### Lo aprendido al hacer la fase 6 (para las siguientes)

- **Hecho, decisión 90:** el MCP sin estado (la sesión en un cajón, también en la base), un acceso por persona desde `/conectar`, la gestora por MCP (HTTP y stdio), la parte del recurso de OAuth y dos pantallas para ver (`ui://hedge/cartera` y `ui://hedge/semana`).
- **El transporte sin sesiones del SDK 1.32.2 sirve tal cual:** no comprueba la cabecera de sesión, pero sí la versión del protocolo. La sesión la lleva el manejador, que es quien sabe de quién es.
- **Sin estado, lo que el asistente dijo al saludar solo existe en esa petición:** si pinta pantallas hay que apuntarlo en la sesión, o el `tools/list` siguiente (otra petición, otro servidor) no lo sabe.
- **Una pantalla se prueba sin asistente:** un anfitrión de prueba con un iframe aislado que contesta `ui/initialize` y pasa el resultado real enseña en un minuto si pinta, si mide su altura y si el tema le llega. Fuera de la carpeta del proyecto el navegador de la app la abre como imagen sin guiones: se sirve un momento desde la web local.
- **Lo que comprueba la conformidad no se trae del servidor:** las constantes de MCP Apps están copiadas de la especificación; si el servidor se equivoca de nombre, la comprobación lo ve.
- **Para la fase 7:** `FARO_URL_PUBLICA` y `FARO_OAUTH_EMISOR` encienden los metadatos de OAuth; sin el emisor (D4), claude.ai entra con un token de `/conectar` en la cabecera.

## 18. Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Volver asíncronos los almacenes toca muchas llamadas | Fase 1 sola, sin base, con los tests de hoy como red |
| Dos implementaciones que se separan con el tiempo | El contrato pasa por las dos en cada cambio |
| Una consulta sin su espacio | La base no devuelve filas sin espacio fijado; hay un test que lo prueba |
| La latencia estropea las respuestas fijas | Misma región, caché por huella y medida en la fase 4 |
| El servidor OAuth de Supabase está en beta | Prueba corta antes de construir; plan B: propio |
| La especificación MCP nueva y los asistentes no van a la par | El servidor atiende sin estado con el SDK de hoy y se añade la versión nueva cuando el SDK la traiga |
| Un fichero hostil | Servicio aparte, límites y cuarentena |
| Un botón de una pantalla actúa sin que el asistente pida permiso | Solo lo ve la pantalla, pasa por el guardián, dice qué hace y a quién llega, y la conformidad prueba que el modelo no lo ve |
| MCP Apps cambia deprisa (la 2.x es de este otoño) | La pantalla solo depende del resultado de la herramienta; sin pantalla, todo sigue con texto |
| Gasto sin control | Topes en la base, presupuesto diario y tu límite en la consola de Anthropic |
| Una migración que rompe producción | Compatibles hacia atrás, probadas en local y en preproducción, y copia antes de aplicar |
