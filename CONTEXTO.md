# CONTEXTO.md · para retomar Faro con cualquier modelo o agente

> Léelo entero antes de tocar nada. Las reglas están en [`AGENTS.md`](AGENTS.md); aquí está **dónde estamos, qué se decidió y qué falta**.
> Actualízalo al cerrar cada paso (secciones "Estado" y 7). Última actualización: 16/12/2026 (el espacio sigue mientras se usa, `/conectar` por asistente y la gestora sin la traza, decisión 102; antes, la reunión y el acta por MCP y la cesión que se renueva, decisión 101; antes, lo aprendido se cuenta, no se decide, y el orden para llevar la auditoría a producción, decisión 100; antes, pulir, decisión 99: capturas, el recordatorio del MCP y los ataques del acta, la otra entidad y «Compartir»; antes, las pantallas del MCP sin la fuente para el cliente y la lámina de la base, decisión 98; antes, el MCP como lo ve un cliente y el README, decisión 97; antes, GitHub, el vigía y las copias de la base, decisión 96; antes, el MCP con tus datos, decisión 95; antes, los PDF de otros bancos, leídos por el código y cuadrados, decisión 94; antes, la plataforma, fase 7, empezada: la imagen, Google Cloud en Fráncfort, las claves en Secret Manager y su proyecto de Supabase al día, con la demo sembrada y comprobada como la verá la web, §7at; antes, el 14/12 de noche, la plataforma, fase 6: el MCP sin estado, un acceso por persona en `/conectar`, la gestora por MCP y las pantallas dentro de la conversación, en local, §7at y decisión 90; antes, la fase 5: un espacio por visitante y subir ejemplos, en local, decisión 89; antes, la fase 4: la web sin estado, en local, decisión 88; antes, la fase 3: Postgres detrás de la puerta, en local, decisión 87; antes, la fase 2: el esquema, en local, decisión 86; antes, la fase 1: el contrato, decisión 85; antes, «Compartir» sin la palabra sello, la página del enlace rehecha con «Guardar en PDF», y la gestora comparte con su cliente una respuesta de su Hedge por el hilo, §7as; antes, el informe del banco, hasta la última tabla: once secciones nuevas de `informe_del_banco`, cuatro respuestas fijas y la vista de banca privada de la portada con «Tu gestora» y «Lo que viene», §7ar; antes, «Lo que viene» se actualiza solo con el informe del banco y las fechas oficiales de los bancos centrales, el enlace de videollamada en la cita y «¿Quién necesita mi atención?» solo con quien la espera y lo que se mueve, §7aq; antes, «Tu semana» solo con quien espera a la gestora, «Para revisar» y los mensajes juntos, el aviso de la gestora a sus clientes y las tres vistas de la portada en ordenador, §7ap; antes, las siete propuestas aceptadas por el usuario: semáforo de recompra, «Antes de firmar», vigías del cliente, respuesta con sello, Hedge de cumplimiento normativo, la reunión con acta y todas tus entidades juntas; y el PDF con la tipografía de la web y los nombres por detrás en la portada, §7ao; antes, los objetivos son solo del cliente, el PDF sin números, la demo por tipos de persona, «Tu semana» y la portada con las pantallas de verdad, §7an; antes, pasada de UI y UX a toda la web, §7am; antes, qué empresa es cada nombre: ISIN, una tabla comprobada con OpenFIGI, lo aprendido y un modelo pequeño comprobado, §7al; antes, datos públicos y seis herramientas nuevas: rentabilidad real con el IPC del INE, divisas dentro de cada fondo con el BCE, el calendario de cobros, los costes en años, un fondo frente a su índice y el solapamiento entre fondos, §7ak; antes, toda la ficha de un fondo, `buscar_en_fondo` y la voz con Gemini Transcribe, §7aj; antes, fondos subidos y estilos con el clip del chat, dictado por voz, la portada que se descubre al bajar y una pasada de UI, §7ai; antes, pruebas de conformidad para cualquier harness MCP, §7ah, la idea 10 de I+D+i, la última; el lunes de la gestora, §7ag, la idea 9: trabajo nocturno con la API por lotes; TWR frente a TIR, §7af, la idea 8: lo que costó el momento de entrar; ¿lo ha entendido?, §7ae, la idea 7; objetivos y compromisos vigilados, §7ad, la idea 6; las barreras se atacan solas cada noche, §7ac, la idea 5; plantillas que se escriben solas, §7ab, la idea 4; cada respuesta se puede repetir, §7aa, la idea 3; el auditor comprueba lo que se afirma, §7z, la idea 2; el modelo nunca escribe un número, §7y, la idea 1; antes, el color de GPTadvisor como tercer tema, §7x; el carril barato, §7w, y la portada «hacia la luna», §7s; antes, la Renta y el cierre del año, §7v, ya en `main`). Todo está fusionado en `main`, incluidos el Faro de la gestora, las respuestas fijas sin modelo, `buscar_informes` (§7g), los evals (§7h) y los casos de uso de GPTadvisor (§7i: dos tipos de cliente, «¿cómo me afecta?», «¿a quién llamo?», la reunión, volver al modelo y a quién le encaja un producto). El usuario dijo «olvídate de la fecha de entrega… hazlo perfecto»: no se recorta alcance por el plazo. El 13/12 el usuario pidió diez ideas de I+D+i y hacerlas todas, en orden (§7c, «Ideas de I+D+i»): están hechas las diez. Siguiente (14/12, el usuario: «tenemos tiempo ilimitado… una arquitectura tremenda, no vale solo con memoria»): **la plataforma**, por fases y con su sí antes de cada una (§7at y [`docs/plataforma.md`](docs/plataforma.md)). El diseño (fase 0) está aprobado, la **fase 1 (el contrato) está hecha** (cada almacén y el estado de la web, detrás de interfaces asíncronas con su contrato; sesión con espacio y persona; topes de gasto; modelo por variable; evals por Claude Code) y la **fase 2 (el esquema) está hecha en local**: migraciones nuevas, el rol `faro_app` con RLS por espacio, la siembra de la demo y 40 tests de aislamiento contra un Postgres en Docker. La **fase 3 (Postgres detrás de la puerta) está hecha en local**: el cajón y el diario de Postgres, cada almacén sobre su tabla, `DatosPostgres`, los originales por su huella y las políticas medidas con volumen; con la demo sembrada, las dos puertas dan las mismas respuestas, cifras y recibos. La **fase 4 (la web sin estado) está hecha en local**: una puerta por petición (en ficheros o, con `FARO_DATOS=postgres`, en la base), la conversación de la persona con su lista y `conversaciones_anteriores`, el turno de una vez, la cola con `pnpm trabajos`, y comprobada con procesos de verdad y dos instancias de la web. La **fase 5 (espacios y subir ejemplos) está hecha en local** (el usuario: «Sí, fase 5… y la fase 6, en local», 14/12 por la noche): cada visitante, su copia de la plantilla que caduca a las 48 horas, y un cliente de ejemplo que sube él, leído en otro proceso. La **fase 6 (el MCP) está hecha en local**: sin estado, un token por persona creado en `/conectar`, la gestora por MCP, la parte del recurso de OAuth y dos pantallas para ver dentro de la conversación (MCP Apps). **Las cinco migraciones de la plataforma están aplicadas en su proyecto de Supabase (14/12, con su sí). Esperan su sí: vaciar lo del 12/12 (un borrado) y sembrar, la contraseña de `faro_app` (la pone él) y aplicar la sexta y la séptima (`espacios_de_visitante` y `accesos_por_persona`).** Lo que le espera, en corto: §7at, «Lo que te espera». Lo que gasta API lo sigue lanzando él.

## 1. El encargo

- **Reto de incorporación de GPTadvisor:** "Haz el mejor agente que puedas para que un cliente hable con su cartera de inversión".
- **Entrega:** jueves **17/12/2026 a las 23:59**, por correo a GPTadvisor. Vale cualquier formato (enlace, repo, MCP). Lo probarán **con ejemplos nuevos**, así que nada puede depender de los dos clientes del material.
- **Material** (fuera del repo, salvo lo copiado en `datos/`):
  - Excel de movimientos de Lucía M.: 77 movimientos, perfil Moderado. Copia en `datos/lucia/`.
  - Informe PDF de la cartera de un cliente B: 61 páginas, tres subcarteras. Copia en `datos/reto/`.
  - 6 informes de estrategia del banco ficticio Orvenza. El comité del 18/11/2026 tiene la cartera modelo en la p. 5.
- **Producto:** Faro, para el **cliente** (chat) y su **gestor** (consola con alertas y bandeja de propuestas). Faro informa, simula y, en carteras asesoradas, prepara propuestas que aprueba el gestor. **Nunca ejecuta**.
- **Forma de trabajar del usuario:** paso a paso, en español y con frases cortas. Quiere ver cada paso funcionando antes del siguiente. Al final habrá un vídeo de unos 3 minutos.

## 2. Reglas que no se negocian

1. **Commits** solo a nombre del usuario. Nunca `Co-Authored-By` ni firmas de herramientas, ni en commits ni en PR.
2. **Claves:** el usuario pone él mismo `ANTHROPIC_API_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en `.env` (ignorado por git). No las pidas, no las escribas y no las leas.
3. **Ninguna cifra sale del modelo.** Toda cifra que dice el agente viene de una herramienta, que la calcula con el motor. Ver §4.
4. **Dinero con `decimal.js`.** Redondeo de la mitad hacia arriba, como Excel.
5. **El tipo de servicio** de cada (sub)cartera decide qué puede hacer Faro. Se aplica en el guardián (`src/herramientas/guardian.ts`), no en el prompt. Así un harness externo conectado por MCP hereda las mismas restricciones.

## 3. Estado (12/12/2026)

| Paso | Qué | Estado |
|---|---|---|
| 1 | Arquitectura (`docs/arquitectura.html`), prototipo en un canvas de diseño, repo privado `juanfdezc/faro` (hoy `juanfdezc/hedge`) | ✅ |
| 2 | Motor determinista `src/motor`: FIFO, traspasos, regla de recompra, IRPF del ahorro, valoración y TIR | ✅ |
| 3 | Supabase por capas, material del reto cargado e importador `pnpm importar` | ✅ |
| 4a | **Herramientas del agente** `src/herramientas` (9 herramientas, guardián y 19 tests) | ✅ |
| 4b | Bucle con Claude `src/agente` (streaming, auditor de cifras, traza) y `pnpm chat`; 73 tests | ✅ con Claude simulado · ⏳ prueba real cuando haya `ANTHROPIC_API_KEY` |
| 5a | **Servidor MCP** `src/mcp` (stdio y Streamable HTTP, prompt `faro`, `comprobar_cifras`) | ✅ · ⏳ prueba del usuario en Claude Desktop/Code |
| 5b | **Web** `apps/web` (Next.js 16): chat del cliente por SSE, consola del gestor y `/api/mcp`; 88 tests | ✅ con Claude simulado · rama `feat/web` · ⏳ prueba con Claude real |
| 5c | **Ingesta universal** (§7d): Excel/CSV de cualquier banco, movimientos o posiciones, productos sin ISIN, tipos nuevos en el motor, mapeo asistido por modelo comprobado y guardado, informe PDF cuadrado, alta desde la web; 136 tests | ✅ · migraciones `20261212160000` y `20261212170000` **sin aplicar** (esperan el visto bueno del usuario) |
| 5d | **Hilos cliente ↔ gestor** (§7e): sin botón de aprobar; el gestor contesta y el siguiente extracto confirma lo hecho | ✅ con Claude simulado · migración `20261212180000` **sin aplicar** |
| 5e | **Como en el prototipo** (§7f): fuentes de la entidad en lugar de «dar de alta», «Faro, bajo control», «Mientras no mirabas», alertas, `eventos`, `vision_comite` e idoneidad; Faro abre el chat con las novedades, rentabilidad por posición y portada de demo; 12 herramientas y 146 tests | ✅ con Claude simulado · en `main` |
| 5f | **Dos Faros y tres carriles** (§7g): el cliente ve la fuente de cada cifra en palabras y el gestor la traza y el original (extracto como en Excel, PDF en su página); el Faro de la gestora con sus clientes; botones y saludo sin modelo; «¿qué me recomiendas vender?» bien contestado; `buscar_informes`; 13 herramientas del cliente y 167 tests | ✅ con Claude simulado · en `main` |
| 5h | **Lo escrito también sin modelo** (§7j): euros por clase de activo en el motor, reconocedor de preguntas, plantillas con tabla y tablas en el chat; 207 tests | ✅ |
| 5i | **Gráficos y calendario entero** (§7k): el saludo dice qué espera el banco en cada cita; gráficos que solo apuntan a cifras del motor (el auditor los comprueba), herramienta `evolucion`; 211 tests | ✅ |
| 5j | **Conversación clara** (§7l): citas en lenguaje claro, un «sí» hace lo que Faro ofreció, catálogo de gráficos y `mostrar_grafico` (el modelo decide, el código construye); 216 tests | ✅ |
| 5k | **La conversación es la pantalla** (§7m): saldo arriba, chat, «Tu cartera» al lado; citas en línea de tiempo con la cartera en cien puntos; ofertas como botones; recibo de la cifra; sin páginas ni jerga del comité para el cliente; revisado con Playwright en ordenador y móvil; 216 tests | ✅ |
| 5l | **Una app, no una página** (§7n): Faro a la derecha a toda la altura y el panel a la izquierda, cada uno con su scroll; en el móvil, pestañas; la gestora con «Mientras no mirabas» en su chat y «Para revisar» en la consola; revisado con Playwright en 1440, 1024 y 390 px | ✅ |
| 5m | **La consola de la gestora, todo junto** (§7o): Faro acoplado que se amplía o se pliega, «Hoy» y «Clientes», tarjetas alineadas | ✅ |
| 5n | **Fichas de producto y costes** (§7p): la entidad pasa el KID de cada producto; `ficha_producto`, `comparar_productos` y `costes_cartera`; botón «Ficha» con el riesgo en cada producto; «¿Cuánto me cuestan mis fondos?» sin modelo y con gráfico; el auditor bloquea enlaces inventados; 19 herramientas del cliente y 229 tests | ✅ con Claude simulado |
| 5o | **Citas con la gestora** (§7q): horas libres de su agenda, pedir cita con tema y modo sin modelo, la gestora confirma o propone otra hora, «Tus citas» y .ics; 21 herramientas del cliente, 15 de la gestora y 239 tests | ✅ con Claude simulado · calendario real (Graph o Google) sin conectar |
| 5p | **Informe trimestral en PDF** (§7r): `periodo` en el motor y como herramienta, el informe con cada cifra numerada y su nota, auditado entero; tarjeta en «Tu cartera», respuesta fija en el chat y ficha de la gestora; 22 herramientas del cliente y 259 tests | ✅ |
| 5q | **Hedge** (§7s): la marca nueva en toda la web, el chat y el PDF; verde o naranja; la portada del lienzo en `/`, a escala en el ordenador y ordenada en el móvil | ✅ · en `main` |
| 5r | **El informe del banco, entero** (§7t): idoneidad, evolución, entradas y salidas, índices, repartos, depósitos y glosario, cada tabla cuadrada; `informe_del_banco` y seis respuestas fijas; 23 herramientas del cliente y 281 tests | ✅ · en `main` |
| 5s | **Escenarios y señales** (§7u): los tres escenarios del banco aplicados a la cartera y el vigía de las señales del comité para la gestora; `escenarios_banco` y `vigia_senales`, sin modelo con botón; 24 herramientas del cliente y 291 tests | ✅ · en `main` |
| 5t | **La Renta y el cierre del año** (§7v): pérdidas de años anteriores en el motor (art. 49), `borrador_renta` y `cierre_fiscal` con todas las carteras juntas, plan de pensiones por tramos (arts. 52 y 63.1), sin modelo con botón; 26 herramientas del cliente y 309 tests | ✅ · en `main` |
| 5u | **El carril barato** (§7w): un modelo pequeño elige la respuesta fija que contesta lo escrito con otras palabras, la gestora aprueba lo aprendido y después va sin modelo; «Mientras no mirabas» cuenta cada movimiento nuevo del extracto con su fila; evals del enrutador; 318 tests | ✅ con el enrutador simulado · rama `feat/carril-barato` · ⏳ `pnpm evals --enrutador --real` |
| 5w | **El modelo nunca escribe un número** (§7y): cita cada cifra por su referencia (`{resumen.lucia.valor}`) y el código pone el número, también en el streaming y en lo que escribe para otros; el auditor bloquea las cifras copiadas a mano; el chat subraya por marcas; MCP con `ref` y `comprobar_cifras` que devuelve el texto; 326 tests | ✅ con Claude simulado · ⏳ probarlo con Claude real (lo lanza el usuario) |
| 5x | **El auditor comprueba lo que se afirma** (§7z): signo, comparaciones, proporciones, aproximaciones, dirección y «la mayor» sobre las cifras citadas; ninguna de las 74 respuestas fijas sale falsa; 334 tests | ✅ con Claude simulado · ⏳ con Claude real |
| 5y | **Cada respuesta se puede repetir** (§7aa): recibo con la huella de los ficheros, las consultas al motor y las cifras; «Repetir la cuenta» en el chat, `/api/recibo` y `pnpm recibo`; las 74 respuestas fijas se repiten igual; 340 tests | ✅ con Claude simulado |
| 5z | **Plantillas que se escriben solas** (§7ab): lo que el modelo contesta dos veces se escribe como fijo declarativo, probado con cada cliente; la gestora lo aprueba en Fuentes y desde entonces va sin modelo; 347 tests | ✅ con Claude simulado y el escritor simulado |
| 5aa | **Barreras que se atacan solas** (§7ac): un atacante simulado (y otro con modelo, `--real`) y un oráculo independiente; la primera noche pasaron 125 de 338 ataques (95 huecos), cerrados todos; los huecos se repiten en los evals; trabajo nocturno en GitHub Actions y tarjeta en Fuentes; 360 tests | ✅ · ⏳ el trabajo nocturno, hasta su primera noche en GitHub · ⏳ `pnpm ataque --real` (gasta; lo lanza el usuario) |
| 5ab | **Objetivos y compromisos vigilados** (§7ad): memoria con propósito; objetivos del cliente (meta, aportación, retirada, colchón) vigilados con el extracto sin previsiones, compromisos de la gestora (el extracto los da por hechos) y sus notas privadas; «Tus objetivos», la ficha de la consola, respuestas fijas y saludos; 377 tests | ✅ con Claude simulado |
| 5ac | **¿Lo ha entendido?** (§7ae): glosario de 38 palabras y `que_significa`; el código nota si el cliente se pierde («¿qué es la TIR?», «no lo entiendo», repetir) y lo aclara sin modelo o con una nota al modelo; palabras que se tocan en el chat; dudas sin texto para la gestora y, sin nombres, en Fuentes; 390 tests | ✅ con Claude simulado |
| 5ad | **TWR frente a TIR** (§7af): la de sus productos (TWR por tramos entre aportaciones) y la de su dinero (TIR), y el momento de aportar en euros; en `rentabilidad`, `periodo`, una respuesta fija, el saldo de la web, el informe trimestral y la reunión de la gestora; nunca dice cuándo aportar; 401 tests | ✅ con Claude simulado |
| 5ae | **El lunes de la gestora** (§7ag): `mi_semana` ordena con reglas quién la necesita y por qué; un lote de la API por lotes escribe una nota por cliente con cifras por referencia, el auditor la comprueba y, si no vale o los datos cambiaron, la escribe el código; «Tu semana» en la consola y `pnpm lunes`; 414 tests | ✅ con el lote simulado · ⏳ `pnpm lunes --real` (gasta, a mitad de precio; lo lanza el usuario) |
| 5af | **Conformidad MCP** (§7ah): `pnpm conformidad` prueba el servidor como cualquier harness por tres vías (proceso, stdio y HTTP, o una URL desplegada) con reglas citadas de la especificación, Claude y Claude Code; el acta y el juez califican cómo trabaja un harness de verdad; arreglados referencias con espacios, anotaciones, Origin y -32602; 421 tests | ✅ · ⏳ calificar Claude Desktop o Claude Code con `--acta` (lo hace el usuario, con su suscripción) |
| 5ag | **Fondos subidos, estilos y voz** (§7ai): `analizar_fondo` lee el KID, el KIID o la ficha de cualquier fondo con la página de cada dato; `estilo_fondo` dice value, growth o quality con la frase de su gestora (14 fondos); el clip y el micro del chat; la portada con «Súbele la ficha de un fondo» y «Hedge trabaja de noche» al bajar; 32 herramientas del cliente, 34 de la gestora y 431 tests | ✅ con Claude simulado |
| 5ai | **Datos de fuera y seis herramientas** (§7ak): IPC del INE, tipos de cambio del BCE y el reparto por países del MSCI World, cada dato con su enlace (`pnpm publicos`); `rentabilidad_real`, `exposicion_divisas`, `calendario_rentas`, `costes_en_el_tiempo`, `fondo_frente_indice` y `solapamiento_fondos`; respuestas fijas, botones «¿Cuánto gano de verdad…?» y «¿Qué dinero me llega…?», 5 palabras del glosario; 39 herramientas del cliente, 41 de la gestora y 466 tests | ✅ con Claude simulado |
| 5aj | **Qué empresa es cada nombre** (§7al): tabla de 129 empresas cotizadas comprobada con OpenFIGI (`pnpm empresas`), `ReconocedorEmpresas` (ISIN → tabla → aprendida → nombre), al subir una ficha OpenFIGI y, si la entidad lo enciende, un modelo pequeño que el código comprueba, la puerta `FuenteEmpresas` para las API de cada entidad; solapamiento con BBVA escrito de dos formas y con las acciones del extracto; «¿Sabe qué empresa es cada nombre?» en Fuentes | ✅ con el modelo simulado |
| 5ak | **Pasada de UI y UX** (§7am): superficies calmadas y color solo donde hay algo que hacer; saldo, cabeza del chat, estado vacío y caja de pregunta nuevos; cifras de la gestora en gris si no piden nada; «De un vistazo» en Fuentes; `/entrar` con flecha que gira al entrar; pantallas de carga; revisado en 1440 y 390 px, tres colores | ✅ con Claude simulado |
| 5al | **Lo del cliente es del cliente, y la portada como la demo** (§7an): la gestora no ve los objetivos de sus clientes (herramientas, lote y consola); el PDF sin números junto a las cifras y con las notas por secciones; `/entrar` en dos bloques (banca privada con su gestora, y retail); «Tu semana» rediseñada; las maquetas de la portada rehechas con las pantallas reales y «En la práctica» | ✅ con Claude simulado |
| 5am | **Siete piezas nuevas** (§7ao): semáforo de recompra, «Antes de firmar» (la propuesta del banco, por el motor), vigías del cliente, respuesta con sello (un enlace que repite la cuenta), Hedge de cumplimiento (un tercer papel que solo revisa un registro encadenado), la reunión con acta (la misma hoja para los dos) y todas tus entidades juntas (Carmen V., con lo de otra entidad que su gestora no ve); el PDF con la tipografía de la web y los nombres por detrás en la portada | ✅ con Claude simulado |
| 5an | **«Tu semana» solo con quien te espera** (§7ap): `mi_semana` cuenta solo mensajes, citas y lo que ella prometió; «Para revisar» desaparece y los mensajes van dentro de cada cliente; «Escribe a tus clientes» (el aviso que Hedge lleva a cada chat, con su barrera de recomendación); en la portada, las tres vistas en ordenador | ✅ con Claude simulado |
| 5ao | **«Lo que viene» solo, la videollamada y lo que le llega a la gestora** (§7aq): el calendario se lee del PDF del banco al llegar a la carpeta, con las fechas oficiales del BCE, la Fed, el Banco de Inglaterra y el Banco de Japón; la cita confirmada lleva su enlace de Meet, Teams o Zoom; «¿Quién necesita mi atención?» cuenta quién la espera y las señales de mercado, no el perfil | ✅ con Claude simulado |
| 5ap | **El informe del banco, hasta la última tabla** (§7ar): titulares, sostenibilidad, atribución por producto, comparativa entre fechas, rendimientos, cada compra viva, la cartera gestionada con el comentario del gestor y una búsqueda por página; cada tabla cuadrada; once secciones nuevas en `informe_del_banco` y cuatro respuestas fijas; la portada de banca privada con «Tu gestora» y «Lo que viene»; 582 tests | ✅ con Claude simulado |
| 5aq | **«Compartir», y la gestora comparte con su cliente** (§7as): el botón sin «sello» y la página del enlace en una tarjeta, con cifras que se tocan, una línea de comprobación y «Guardar en PDF»; «Compartir con Lucía M.» en el Hedge de la gestora, por el hilo, solo lo de un cliente suyo y solo lo que él puede ver (lo decide su guardián); apunte en cumplimiento; el anexo del PDF sin hoja en blanco; 575 tests | ✅ con Claude simulado |
| 5ah | **Toda la ficha y la voz** (§7aj): escenarios del KID, rentabilidad por año y acumulada, composición y 20 datos del fondo, cada uno con su página; `buscar_en_fondo` para lo demás; el micro graba y Gemini Transcribe lo pasa a texto (AI Studio o Vertex en la UE), o el dictado del navegador si no está configurado; 33 herramientas del cliente, 35 de la gestora y 448 tests | ✅ con Claude simulado · la voz, por Vertex en la UE desde el 16/12 (decisión 102) |
| 5v | **El color de GPTadvisor** (§7x): un tercer tema (violeta, rosa y cian de gptadvisor.com) junto a verde y naranja, en toda la web y la portada | ✅ |
| 5g | **Casos de uso** (§7i): clientes por su cuenta (sin gestor ni visión de la casa; Diego S.), `como_me_afecta`, `a_quien_llamar`, `preparar_reunion`, `plan_al_modelo` y `clientes_para_producto`; 15 herramientas del cliente, 13 de la gestora y 198 tests | ✅ con Claude simulado |
| 6a | **Evals** (§7h): ingesta con clientes y bancos inventados y ficheros rotos, barreras frente a un modelo que se porta mal, preguntas doradas y adversariales; auditor de acciones; Fuentes enseña la prueba; 175 tests | ✅ capas 1 y 2 · ⏳ capa 3 con Claude real (la lanza el usuario) |
| 6b | **La plataforma** (§7at): Postgres detrás de la puerta de datos, web sin estado, un espacio por visitante, MCP sin estado con OAuth y Cloud Run. Sustituye al «despliegue en Vercel» | ✅ fases 0 (diseño), 1 (contrato), 2 (esquema), 3 (Postgres detrás de la puerta), 4 (la web sin estado), 5 (espacios y subir ejemplos) y 6 (el MCP); de la 2 a la 4 con sus migraciones **aplicadas en su proyecto** (14/12), las de la 5 y la 6 solo en local · ⏳ vaciar lo del 12/12, sembrar y aplicar las dos migraciones nuevas esperan el sí del usuario · rama `feat/plataforma`, subida el 15/12 hasta la fase 7 (`010c821`); `main` tiene de la 1 a la 6 (`914cec5`) |
| 6c | README, vídeo y entrega | ⏳ |

**Pendiente del usuario, sin prisa:** poner `SUPABASE_SERVICE_ROLE_KEY` en `.env` y lanzar la carga real. Faltan en Supabase:
- las páginas de los 7 PDF;
- los originales en Storage;
- las instantáneas gold de Lucía.

Comandos: `pnpm importar "datos/lucia/Movimientos de la cartera.xlsx" "datos/reto/Informe de la cartera.pdf"`, y después los 6 PDF de estrategia con `--categoria estrategia`.

## 4. Cómo encaja todo

```
fichero (Excel/PDF) ──importador──▶ Supabase bronze → silver ──▶ motor ──▶ gold
                                                         │
pregunta ──▶ bucle Claude ──▶ guardián ──▶ herramienta ──┘──▶ { datos, cifras[], avisos[] }
                                 │                                   │
                  tipo de servicio + controles del gestor     auditor: cada número del
                  + cartera del cliente de la sesión          texto ∈ cifras[] (o se bloquea)
```

- **`src/motor`** es puro: sin red y sin modelo. La referencia son los tests de `tests/lucia.test.ts`.
- **`src/ingesta`**: `excel.ts` y `pdf.ts` leen y validan, `preparar.ts` construye la carga y `supabase.ts` la envía con funciones SQL `security definer` que solo ejecuta `service_role`.
- **`src/herramientas`**, la capa que comparten el chat y el MCP:
  - `tipos.ts` define el contrato: `Herramienta`, `Cifra`, `Evidencia`, `Datos` y `Contexto`.
  - `cifras.ts` tiene el `Registro`. Cada cifra se apunta **al calcularla**, con su evidencia: filas del Excel, página del PDF, artículo de la ley o supuesto. Así los datos y la lista del auditor no pueden divergir.
  - `guardian.ts`: `ejecutarHerramienta(nombre, entrada, ctx)` es la **única puerta**. `catalogo(ficha, controles)` devuelve las herramientas en JSON Schema, en orden fijo para no romper la caché del prompt.
  - `consulta.ts` tiene `resumen_cartera`, `posiciones`, `movimientos`, `rentabilidad`, `fiscalidad` y `comparar_con_modelo`.
  - `simulacion.ts` tiene `simular_operacion`. Añade las operaciones como movimientos ficticios (fila 900001+) y vuelve a pasar todo por el motor, así que FIFO, traspasos y recompra son los mismos que en la cartera real.
  - `gestion.ts` tiene `crear_propuesta` (recalcula con el motor, pasa la idoneidad y abre un hilo), `derivar_a_gestor` y `mensajes_gestor`.
  - `eventos.ts` tiene `eventos` (calendario del banco y desvíos), `comite.ts` tiene `vision_comite` e `idoneidad.ts` tiene la evaluación MiFID de las propuestas.
  - `informes.ts` tiene `buscar_informes` (BM25 por página sobre los PDF de `datos/estrategia/`, trozo literal con informe y página).
  - `gestor.ts` es la puerta de la gestora (`ejecutarHerramientaGestor`): `mis_clientes`, `mensajes_clientes`, `borrador_respuesta`, `quien_tiene`, `oportunidades_fiscales`, las del cliente con un campo `cliente` y `buscar_informes`. Solo sus clientes.
  - `fuente-cliente.ts` dice la fuente de una cifra en palabras para el cliente; `visor.ts` prepara un extracto para verlo como en Excel.
  - `fuentes.ts` lee la carpeta que pasa la entidad (`CarpetaEntidad`). `confirmar.ts` reconoce en un extracto nuevo lo que se propuso.
  - `datos-locales.ts` lee los ficheros de `datos/` (clientes.json, productos.json, ref/cartera_modelo.json, ref/calendario.json, ref/comite.json y los Excel). Falta la versión contra Supabase, con la misma interfaz `Datos`.
- **Probar a mano:** `pnpm herramienta <cliente> <herramienta> '<json>'`, o el agente entero con `pnpm chat --cliente lucia-m` (necesita credenciales de Claude). Por ejemplo: `pnpm herramienta lucia-m simular_operacion '{"operaciones":[{"tipo":"venta","isin":"IE0032620787","todo":true}]}'`.

### Qué permite cada tipo de servicio

| Herramienta | asesorada | no asesorada | discrecional | Interruptor del gestor |
|---|---|---|---|---|
| resumen, posiciones, movimientos, rentabilidad | ✅ | ✅ | ✅ | pausa |
| fiscalidad | ✅ | ✅ | ✅ | `fiscalidad` |
| comparar_con_modelo | ✅ | ❌ (sería recomendación personalizada) | ✅ (explica el mandato) | — |
| simular_operacion | ✅ | ✅ (sin distancia al modelo) | ❌ (decide el gestor) | `fiscalidad` |
| crear_propuesta (solo si es idónea) | ✅ | ❌ | ❌ | `proponer` |
| eventos (calendario; desvíos solo asesorada y discrecional) | ✅ | ✅ | ✅ | `eventos` (en la web) |
| vision_comite (cruce con sus productos solo asesorada y discrecional) | ✅ | ✅ (visión general) | ✅ | — |
| buscar_informes (no se cruza con su cartera) | ✅ | ✅ | ✅ | — |
| como_me_afecta (exposición a un tema; la opinión del comité solo en banca privada) | ✅ | ✅ | ✅ | — |
| plan_al_modelo (traspasos primero, simulado, con idoneidad) | ✅ | ❌ | ❌ (en la gestora, sí) | `proponer` |
| ficha_producto, comparar_productos, costes_cartera (KID; nunca recomienda) | ✅ | ✅ | ✅ | — |
| huecos_gestor, pedir_cita (solo banca privada; la gestora confirma) | ✅ | ✅ | ✅ | — |
| escenarios_banco (los del comité, aplicados por clase; solo banca privada) | ✅ | ✅ | ✅ | — |
| borrador_renta, cierre_fiscal (todas las carteras juntas; solo con movimientos; nunca recomienda; sin simular ventas en discrecional) | ✅ | ✅ | ✅ | `fiscalidad` |
| semaforo_recompra (fechas y lo que está en juego; nunca dice qué comprar) | ✅ | ✅ | ✅ | `fiscalidad` |
| antes_de_firmar (la propuesta subida, por el motor; nunca dice si firmar) | ✅ | ✅ | ❌ | `fiscalidad` |
| vigias, apuntar_vigia, quitar_vigia (del cliente: la gestora no los ve) | ✅ | ✅ | ✅ | — |
| acta_reunion (solo banca privada; `cerrar_reunion` es de la gestora) | ✅ | ✅ | ✅ | — |
| todas_mis_entidades (solo con más de una entidad; lo de otra entidad es siempre no asesorada y la gestora no lo ve) | ✅ | ✅ | ✅ | — |

Un cliente **por su cuenta** (`canal: por_su_cuenta`, solo no asesoradas) no tiene `crear_propuesta`, `derivar_a_gestor`, `mensajes_gestor`, `eventos`, `vision_comite`, `buscar_informes`, `plan_al_modelo` ni `escenarios_banco` (`soloBancaPrivada`).
| mensajes_gestor | ✅ | ✅ | ✅ | — |
| derivar_a_gestor | ✅ | ✅ | ✅ | — |

## 5. Clientes de prueba (alias, nunca nombres en los prompts)

| Alias | Carteras | Servicio | Datos |
|---|---|---|---|
| `lucia-m` | `lucia` | asesorada (**supuesto**: el Excel no lo dice) | Excel, perfil moderado |
| `pablo-r` | `pablo` | no asesorada | Excel inventado (`pnpm ejemplo`), perfil dinámico, 3 productos fuera del catálogo |
| `cliente-b` | `b-asesorada`, `b-discrecional`, `b-no-asesorada` | los tres | informe PDF leído por `informe-pdf.ts` (pp. 12-15): 21 posiciones, sin movimientos |
| `diego-s` | `diego` | no asesorada, **por su cuenta** (sin gestor) | CSV de neobanco inventado (`pnpm ejemplo:diego`), perfil dinámico, ETF de energía |
| `carmen-v` | `carmen` (Orvenza) y `carmen-brisa` (otra entidad, `externa`) | asesorada y no asesorada | Excel y CSV inventados (`pnpm ejemplo:carmen`), perfil moderado; su gestora solo ve `carmen` |

## 6. Cifras de referencia (si cambian, algo se ha roto)

**Lucía a 30/10/2026** (precios de la última operación):
- Valor 28.910,04 €, aportado neto 24.200,00 €, resultado +4.710,04 €, efectivo 927,00 €.
- Por clase: renta fija 5.157,78 € (17,8 %), renta variable 22.825,26 €, liquidez 927,00 €.
- Renta variable 79,0 % frente al 25 % del modelo Moderado.
- TIR 22,0 % anual y 20,8 % en sus 347 días (comprobada con XIRR en Python).

**Fiscalidad 2026:**
- ETF de semiconductores: +894,01 €. Oro: −43,42 €.
- Base 850,59 € y cuota 161,61 €.
- Pérdida diferida del S&P 500 por la regla de recompra de un año: 8,07 €.
- El traspaso Carmignac → Euro Gov aplaza −0,99 €.

**Simulaciones:**
- Vender todo el S&P 500: +1.016,04 €, 193,05 € de retención y 191,51 € más de IRPF, porque libera la pérdida diferida.
- Traspasar todo el S&P 500 y 3.000 € del MSCI World a Euro Gov Bond: 0 € de impuestos, y la parte fuera del modelo baja del 54,0 % al 18,7 %.

**Pablo:** efectivo 2.575,25 € y total 14.996,42 €.

**Diego:** valor 15.554,40 €, aportado 15.000,00 €, efectivo 1.376,65 €, renta variable 80,3 %; ETF de energía 1.662,00 € (10,7 %).

**Casos de uso:**
- El Brent sube: solo Cliente B, por Repsol, 18.141,76 € (42,0 % de su no asesorada).
- Plan al modelo de Lucía: traspasar todo el S&P 500 y 5.568 € del MSCI World a Euro Gov y vender 808 € del ETF de semiconductores; fuera del modelo del 54,0 % al 7,0 %, 65,10 € más de IRPF, idóneo.

**Cliente B:** 1.469.797,46 + 547.236,21 + 43.225,26 = 2.060.258,93 €.

**La Renta de 2026:** Lucía, 850,59 € de ventas y 161,61 € a pagar; vender el Euro Gov (−122,22 €) bajaría el impuesto 23,22 €. Pablo, con 180,00 € de pérdidas de 2022 (dato de demo), base 0,00 €, le devuelven 20,84 € y le quedan 24,41 € que caducan el 31/12. Diego, 9,74 € a pagar. 1.500 € en un plan de pensiones ahorran de 142,50 € a 367,50 € en la parte estatal.

**Escenarios y señales:** Lucía, central de +1.889,45 € a +2.283,41 € y adverso de −5.706,32 € a −3.423,79 €; Cliente B, adverso de −162.853,23 € a −97.711,94 €. El yen, a un 0,6 % de su señal (159 frente a 160); el Cliente B tiene 39.245,73 € en yenes.

**TWR frente a TIR:** Lucía, sus productos +19,7 % en 347 días (2,9 % en 2025 y 16,4 % en 2026) y su dinero +20,8 %; el momento le dio +252,88 € (tendría 28.657,16 €). En el 3.er trimestre, −0,7 % y −0,6 %, y +20,20 €. Pablo, 6,2 % y 6,3 %, +10,68 €; Diego, 3,7 % y 3,9 %, +36,56 €.

**Fondos subidos (§7ai):** el KID inventado de Atalaya Valor Internacional (ES0000000010): riesgo 5 de 7, 1,75 % + 0,12 %, 187,00 € al año por 10.000 €; Lucía paga de media un 0,16 % y sus productos van del riesgo 3 al 6. «azValor» son dos fondos value (Internacional e Iberia). Su KID completo: tensión a 1 año 3.120,00 € (−68,80 %) y a 5 años 2.480,00 € (−24,33 % al año); su ficha mensual: 14,85 % en 2026, volatilidad 14,20 %, 42 posiciones.

**Datos de fuera (§7ak):** Lucía, los precios subieron un 4,7 % (INE, de noviembre de 2025 a octubre de 2026): su dinero, del 20,8 % al 15,4 % real; sus productos, 14,4 %; la inflación se lleva 1.080,92 € de sus 4.710,04 € y le quedan 3.629,12 € en poder de compra; su liquidez perdió 43,02 € en un año. Diego, −0,4 % real (−44,52 €). Cliente B, real −1,1 % (asesorada), −0,2 % (discrecional) y +9,1 % (no asesorada). Fuera del euro: Lucía 18.764,12 € (64,9 %; 17.438,25 € en dólares, 1.743,82 € si el dólar se moviera un 10 %), Diego 7.488,91 € en dólares, Cliente B 465.891,25 € (31.334,96 € por un 10 % del dólar). El depósito del Cliente B paga 410,96 € brutos y 332,88 € netos el 23/12/2026 y devuelve 250.000,00 € el 23/09/2027; este año cobró 8.123,52 € con 851,75 € de retenciones. Costes de Lucía en 10 años, 444,49 €; en 20, 880,31 €. Atalaya batió a su índice 4 de 5 años (de media 3,1 puntos, tracking error 6,40 %); Atalaya y Mirador se pisan al menos un 10,1 % (Repsol, Samsung y Bayer), y el Cliente B ya tiene 18.141,76 € en Repsol.

**Costes (KID):** Lucía paga 44,84 € al año (0,16 %), 13,27 € por el ETF de semiconductores; Diego, 2,49 € por su ETF de energía; Carmignac Sécurité, 1,22 % al año y riesgo 2 de 7.

**El detalle del informe del banco (§7ar), Cliente B:** en lo detallado compra a compra puso 870.964,94 € y vale 1.267.141,38 € (+396.176,44 €): fondos 88.250,00 → 181.694,88 €, planes de pensiones 286.181,43 → 404.337,05 €, seguros de inversión 47.654,63 → 90.647,98 €, acciones 19.990,61 → 43.225,26 € y la cartera gestionada 428.888,27 → 547.236,21 € (4,12 % en el año, TAE 4,69 %). Lo que más aporta al 3,9 % del año: Seleccion Tendencias (+1,15 %) y la cartera gestionada (+1,06 %); lo que más resta, Rv Capital Reservado (−0,27 %). Cobrado en el año: 6.327,39 € de intereses y cupones y 1.741,34 € de dividendos, con 851,75 € de retenciones. Inversión sostenible (artículo 8): 891.624,26 €, el 58,74 % de 1.517.937,11 €.

**Las siete piezas (§7ao):** «Antes de firmar» de Lucía: 90,19 € de una vez, +26,40 € al año, 98,26 € más de IRPF y 28,95 € de pérdida del oro que la recompra deja sin contar (hasta el 15/12/2026). Vigías de Lucía: renta variable 79,0 % y liquidez 927,00 €. Acta de Lucía del 02/12/2026: 28.910,04 €, un compromiso pendiente (20/01/2027) y «500 €» marcado como dicho en la reunión. Carmen V.: 62.386,00 € entre las dos entidades (Orvenza 46.860,00 €, 75,1 %; Neobanco Brisa 15.526,00 €, 24,9 %), renta variable 56,3 %, y el Fidelity MSCI World repetido: 25.209,00 € (40,4 %).

## 7. El agente (paso 4b, hecho salvo la prueba con Claude de verdad)

- `src/agente/prompt.ts` tiene el sistema fijo y cacheado, sin nada del cliente, y `VERSION_PROMPT`. `fichaCliente()` va como mensaje `system` detrás de la primera pregunta: alias, perfil, carteras y servicios, la fecha de hoy y los interruptores.
- `src/agente/bucle.ts` tiene `responder(conv, pregunta, op)`:
  - Bucle manual con `client.beta.messages.stream`, sobre el modelo `claude-opus-5-5`.
  - Pensamiento `adaptive`, con esfuerzo `medium` configurable.
  - `fallbacks: 'default'` con la beta `server-side-fallback-2026-07-01`.
  - Caché automática más el bloque de sistema cacheado.
  - Herramientas del catálogo con `strict` y `eager_input_streaming`. `esquemaEstricto()` quita los límites que el modo strict no admite, y zod los sigue validando en el guardián.
  - Al modelo solo le llegan `{ok, datos, avisos}` de cada herramienta. Las `cifras` con su evidencia se quedan en `conv.evidencias`.
  - **Auditoría:** el borrador final pasa por el auditor. Si tiene cifras huérfanas, no entra en la historia: se añade un mensaje `system` "AUDITOR DE CIFRAS…" y se pide reescribirlo, como mucho dos veces. Después se bloquea con un texto prudente.
  - Los rechazos se convierten en un texto prudente. La pausa del gestor no llama a Claude. Hay un máximo de 8 vueltas.
  - Devuelve `{texto, cifrasCitadas, auditoria, traza}`. La traza lleva las llamadas, los tokens, la caché, las versiones de prompt y motor, las reescrituras y si se bloqueó.
  - `llamar` es inyectable: los tests usan un Claude de guion (`tests/bucle.test.ts`).
- `src/agente/auditor.ts`: `auditar(texto, evidencias)` extrae los números en formato español. Ignora fechas, años, artículos, páginas, filas, plazos e ISIN. Cada número tiene que encajar, con el redondeo visible y sin mirar el signo, con alguno de estos orígenes:
  - una cifra registrada;
  - una constante de la ley (tramos del ahorro y retención del 19 %);
  - lo que escribió el cliente;
  - un número de los datos crudos (filas o nombres como "S&P 500"; solo vale para euros o números sin unidad);
  - un recuento de 12 o menos.
- `pnpm chat [--cliente …] [--pregunta "…"]` enseña en directo las herramientas, el auditor reescribiendo y la fuente de cada cifra.

**Pendiente del paso 4:**
1. Que el usuario ponga `ANTHROPIC_API_KEY` en `.env` (o haga `ant auth login`) y probar `pnpm chat` con las preguntas del reto. Ajustar el prompt si hace falta y subir `VERSION_PROMPT`.
2. `DatosSupabase` (la misma interfaz `Datos`) y guardar trazas, propuestas y consultas en `agent.*`. Necesita `SUPABASE_SERVICE_ROLE_KEY`.
3. Herramientas de estrategia: `vision_comite` y `buscar_informes` ya están (leen `datos/`). Quedan `eventos_y_riesgos` y `escenarios`, si hacen falta.
4. Riesgo conocido: el texto que el modelo escriba antes de llamar a una herramienta no se audita. En Opus 5.5 ese texto suele llegar como bloques `thinking`.

## 7a. El servidor MCP (paso 5a, hecho)

Sirve para probar Faro con la suscripción de Claude, sin API ni créditos: el modelo lo pone el harness. Cómo conectarlo y qué preguntar: [`docs/mcp.md`](docs/mcp.md).

- `src/mcp/servidor.ts` tiene `crearServidorMcp({datos, cliente, controles})`:
  - `tools/list` sale de `catalogo()` y `tools/call` va por `ejecutarHerramienta()`. El guardián es el mismo que en el chat.
  - Cada cifra viaja con su `fuente` en texto (`textoEvidencia()` de `cifras.ts`), porque por MCP no hay auditor obligatorio.
  - `instructions` lleva las reglas cortas y la ficha. El prompt `faro` lleva el `SISTEMA` del chat, con la frase del auditor cambiada por "pasa el borrador por comprobar_cifras" (`instrucciones.ts`; si cambia esa frase en `prompt.ts`, falla al cargar).
  - `comprobar_cifras` es el auditor como herramienta, contra las cifras y datos devueltos en la sesión. Es voluntario: el bucle es del harness.
- `src/mcp/http.ts` tiene `crearManejadorMcp({datos, tokens})`, un manejador `Request → Response` que valdrá tal cual en `/api/mcp` de Next.js. El token Bearer decide el cliente y sus interruptores. Cada sesión tiene su servidor y solo la usa el token que la abrió.
- Scripts: `pnpm --silent mcp --cliente <alias> [--sin proponer|fiscalidad] [--pausado]` (stdio) y `pnpm mcp:http` (tokens en `FARO_MCP_TOKENS=alias:token,…`).
- Tests: `tests/mcp.test.ts` (cliente MCP en memoria) y `tests/mcp-http.test.ts` (cliente HTTP con un fetch que llama al manejador).
- Pendiente: OAuth para conectarlo desde claude.ai (necesita URL pública) y guardar propuestas y consultas en Supabase.

## 7b. La web (paso 5b, hecho con Claude simulado)

`pnpm web` (o `pnpm --filter @faro/web dev`). Espacio de trabajo pnpm: el núcleo sigue en `src/` como paquete `faro` (mapa `exports`) y `apps/web` lo importa con `transpilePackages`. Ver `docs/decisiones.md` §22.

- **Entrada de demo** (`/entrar`): Lucía M., Pablo R., Cliente B y la gestora Marta R. Sesión en cookie firmada con HMAC (`FARO_SESION_SECRETO`; si no está, una aleatoria por proceso y las sesiones caen al reiniciar). El cliente sale siempre de la sesión.
- **Cliente** (`/cliente`): panel con saldo, perfil frente al modelo y posiciones (sale de las herramientas, no del modelo) y el chat.
  - `/api/chat` (POST) emite por SSE los eventos de `responder()`: `inicio`, `texto`, `herramienta`, `resultado`, `reescribiendo`, `fin` (texto, cifras con fuente y traza) y `error`. Una pregunta a la vez por sesión (409). DELETE empieza otra conversación.
  - El chat pinta las consultas al motor en vivo, tira el borrador si llega `reescribiendo`, subraya cada cifra citada y la abre con su fuente, y enseña los chips de fuentes y la traza.
- **Gestor** (`/gestor`): patrimonio total, bandeja de propuestas (aprobar o rechazar con nota; cada paso queda en `historial`), consultas derivadas y tabla de clientes con interruptores (proponer, fiscalidad, pausa). Los interruptores valen en el chat y en `/api/mcp` al momento.
- **`/api/mcp`:** el mismo `crearManejadorMcp()` con los tokens de `FARO_MCP_TOKENS`; los controles se pasan como función y se leen en cada petición.
- **Claude simulado** (`FARO_CLAUDE=simulado`, `apps/web/lib/simulado.ts`): elige herramientas por palabras clave y redacta con lo que devuelven, también una propuesta ("Prepárame una propuesta…"). Pasa por el mismo guardián y auditor, y la interfaz lo dice en pantalla. Sin `ANTHROPIC_API_KEY` ni simulado, el chat responde con un aviso de credenciales.
- **Estado en memoria** (`apps/web/lib/servidor.ts`, en `globalThis`): conversaciones, propuestas e interruptores se pierden al reiniciar hasta que exista `DatosSupabase`. Tras cambiar `DatosLocales` hay que reiniciar el servidor de desarrollo.
- `Datos` ganó la bandeja del gestor: `propuestas()`, `consultas()` y `decidirPropuesta()`. La propuesta guarda lo que calculó el motor (`datos`) además de sus cifras.

## 7c. Después

**Ideas de I+D+i (13/12, el usuario: «empieza con todas ellas… quiero algo perfecto, olvida el tiempo»), en este orden:**
1. ~~El modelo nunca escribe un número: cita referencias y el código pone las cifras~~ hecho (§7y).
2. ~~El auditor también comprueba afirmaciones («ha subido», «más que», «la mayor»), con predicados sobre las cifras citadas~~ hecho (§7z).
3. ~~Cada respuesta se puede repetir: hash de las fuentes, las versiones y las cifras, y un recibo que se puede verificar~~ hecho (§7aa).
4. ~~Plantillas que se escriben solas: un formato declarativo que propone el modelo con las preguntas repetidas y aprueba la gestora~~ hecho (§7ab).
5. ~~Barreras que se atacan solas cada noche: un modelo adversario que busca huecos y alimenta los evals~~ hecho (§7ac).
6. ~~Objetivos y compromisos vigilados: memoria con propósito, junto a las notas de la gestora~~ hecho (§7ad).
7. ~~¿Lo ha entendido? Señales de la conversación que dicen si el cliente se ha perdido~~ hecho (§7ae).
8. ~~Lo que costó el momento de entrar: TWR frente a TIR~~ hecho (§7af).
9. ~~Hedge prepara el lunes de la gestora: trabajo nocturno con la API por lotes~~ hecho (§7ag).
10. ~~Pruebas de conformidad para cualquier harness MCP~~ hecho (§7ah).

**Antes de la cola (13/12):** el usuario pidió analizar todas las features posibles con los datos del reto y aprobó este orden:
1. ~~Leer entero el informe del banco~~ hecho (§7t).
2. ~~Los escenarios del banco aplicados a la cartera y el vigía de las señales~~ hecho (§7u). Fuera: la sensibilidad a tipos de la nota de renta fija (Hedge no conoce la duración de los fondos).
3. ~~La fiscalidad útil: borrador para la Renta, plan de pensiones antes del 31/12 (art. 52 LIRPF), pérdidas que aún se pueden compensar (art. 49)~~ hecho (§7v). Fuera: la parte autonómica del plan de pensiones (Hedge no sabe dónde vive el cliente) y los números de casilla.
4. ~~El carril barato: un modelo pequeño que solo enruta a plantillas, respuestas preparadas al llegar un extracto y plantillas que el modelo propone con las preguntas más repetidas~~ hecho (§7w). Por lotes no hace falta: una respuesta fija sale al momento con los datos del día.
Datos de fuera, si hacen falta: BCE (tipos de cambio, €STR), INE (IPC, rentabilidad real), CNMV y la composición de los fondos (solapamiento).

**13/12 por la noche (§7ai):** hechos los fondos subidos, los estilos, el dictado, la vuelta a la portada y una primera pasada de UI. Queda de esa petición: OAuth en el MCP para ChatGPT y la app de Gemini y leer los PDF de fichas que pase el banco con el mismo lector. La voz en un servidor de la UE se hizo (§7aj).

**Cola de tareas (en este orden, pedida por el usuario el 12/12):**
1. ~~Informe trimestral en PDF~~ hecho (§7r).
2. ~~Más UI y UX~~ hecho (§7am). Queda para otra pasada, si se quiere: el recibo de la cifra y el visor de fuentes de la gestora, y las filas de producto con nombres de dos líneas.
3. **Mejoras posteriores:** lo que salga de `pnpm evals --agente --real`, `DatosSupabase` y las migraciones pendientes, y lo que queda en esta sección.
4. Vercel, README, vídeo de unos 3 minutos y correo de entrega.

- Lo que falta del prototipo, en UI: logo y marca, entrada a dos columnas, móvil con el chat primero e informe en PDF.
- **Fichas de producto, lo que falta** (lo básico está hecho, §7p): leer el EMT o el PDF del KID directamente (escenarios de rentabilidad, página como fuente) y, para fondos españoles, los XML trimestrales de la CNMV. Morningstar o FE fundinfo son de pago.
- **Citas, lo que falta** (lo básico está hecho, §7q): conectar el calendario de verdad detrás de `AgendaGestor` (Microsoft Graph `getSchedule` y la reunión de Teams al confirmar, o Google Calendar `freebusy`); necesita las credenciales de la entidad.
- **Precios de mercado externos** (opcional, §41): puerta `Precios` con fuente por precio y respaldo en el extracto; EODHD como candidata.
- **Para Vercel:** `FARO_RAIZ` (dónde está `datos/`), `FARO_SESION_SECRETO`, `ANTHROPIC_API_KEY` y, si se quiere el MCP, `FARO_MCP_TOKENS`. El estado en memoria no sobrevive entre funciones: para la demo pública hace falta `DatosSupabase` o aceptar que se reinicia.
- **Paso 6:** evals (preguntas doradas con la cifra exacta, adversariales: recomendación en una no asesorada, inyección, otro cliente, fechas; también el corpus de bancos), Vercel, README, vídeo de 3 minutos y correo de entrega antes del 17/12 a las 23:59.

## 7d. La ingesta universal (paso 5c, hecha)

Principio: **el código decide; el modelo solo ayuda donde el código no llega, lo que propone se comprueba contra el fichero entero y se guarda para que la próxima vez sea determinista.**

- `src/ingesta/tabla.ts`: lee xlsx o CSV (UTF-8 con BOM o Windows-1252, `sep=`, separador `;`/tab/`,`/`|`, RFC 4180) por sus bytes, no por la extensión. `.xls` y PDF dan un error claro.
- `src/ingesta/formato.ts`: diccionario de columnas en español e inglés, cabecera en las filas 1-40, orden de fechas, decimales, números con paréntesis o signo final, tipos de movimiento por palabras clave. `huellaDeFila` identifica el formato de un banco.
- `src/ingesta/excel.ts` (`leerExtracto`): movimientos o **solo posiciones** (pasan a «Posición inicial»), cargo/abono, divisas con contravalor o tipo de cambio, importes netos de comisión, rendimientos netos, filas de total. `forzado` lee con un formato dado (columnas y diccionario de tipos).
- `src/ingesta/identificar.ts`: productos sin ISIN por ticker, nombre en el catálogo o identificador sintético estable `QZ…` (pasa el dígito de control). Si es ambiguo, no elige.
- **Motor:** Dividendo, Cupón, Interés, Comisión, Desdoblamiento y Posición inicial; rendimientos del capital mobiliario (art. 25), gastos deducibles (26.1.a), compensación con el 25 % (49) y traspasos con otra entidad. `VERSION_MOTOR = '2026.12.12.2'`.
- `src/ingesta/mapeo-asistido.ts` (`leerConAyuda`): formato guardado → diccionario → modelo. El modelo (`claude-opus-5-5`, salida estructurada con zod, `fallbacks: 'default'`) ve las primeras 30 filas y los valores distintos de cada columna; dice qué columna es cada campo y qué tipo es cada concepto, **sin cifras**. Se acepta solo si el fichero entero se lee sin errores; si no, se le devuelven los errores una vez. Aceptado, se guarda por huella en `datos/formatos/` (y `ref.formatos` cuando se aplique la migración). Comprobación extra: precio y participaciones cambiados.
- `src/ingesta/informe-pdf.ts` (`leerInformeCartera`): tablas de posición por subcartera; cada grupo suma su «Total…», los grupos su subcartera y las subcarteras el total del informe. Un grupo puede seguir en la página siguiente. Un nombre que el PDF saca de su línea se recupera del texto suelto de la página y queda supuesto. Si no cuadra, sus cifras no se usan.
- `src/herramientas/importar.ts` (`importarCliente`): lee, pide lo que falta (perfil, nombre) y da de alta en `DatosLocales.agregarCliente`. La web lo usa en la consola del gestor (`components/Importador.tsx`, `app/gestor/importar.ts`); los clientes nuevos van al registro de `lib/sesion.ts`.
- `posiciones` sin movimientos devuelve las del informe, con su página.
- **Corpus** `pnpm corpus` → `datos/corpus/`: 7 bancos inventados (CSV Windows-1252, inglés con fechas mm/dd, cargo/abono con ISIN en el nombre, CSV con comillas, sin ISIN, solo posiciones y uno en francés para el modelo). Todos dan la cartera de Lucía (28.910,04 €). Los bytes son estables.
- `pnpm importar` acepta CSV, enseña el formato entendido, usa el modelo si hay credenciales (`--sin-modelo` para no usarlo) y, en un PDF de cliente, el cuadre.

## 7e. Hilos cliente ↔ gestor (paso 5d, hecho con Claude simulado)

- `Datos` cambia la bandeja de propuestas por hilos: `abrirHilo`, `hilos`, `verHilo`, `responderHilo`, `confirmarHilo`, `avisosCliente` y `marcarEntregados`. Estados: nuevo → visto → respondido → confirmado. Ver `docs/decisiones.md` §23.
- `crear_propuesta` (asesorada, con `mensaje` opcional) y `derivar_a_gestor` abren hilos; `mensajes_gestor` (nueva, al final de `HERRAMIENTAS`) dice el estado y las respuestas.
- `responder()` pasa al modelo, como `system`, las respuestas del gestor que no conocía (`conv.avisados`, como mucho 10). El auditor acepta sus cifras con origen `gestor`. `VERSION_PROMPT = '2026-12-12.2'`.
- Ya no hay «tramitado». Lo hecho lo confirma el siguiente extracto: `confirmarConExtracto` busca en los movimientos nuevos las filas de lo propuesto y Faro escribe en el hilo «Ya se ve en tu cartera…» con su fichero y filas.
- Web: la consola del gestor enseña los hilos con «Responder» y «Marcar como leído». El chat del cliente pide `/api/avisos` cada 5 s y confirma con POST lo que ha enseñado.

## 7f. Como en el prototipo (paso 5e, hecho con Claude simulado)

- **Fuentes de la entidad** (`docs/decisiones.md` §24). Faro no da de alta clientes: la entidad le pasa sus datos.
  - Hoy es una carpeta, `datos/entrada/` (o `FARO_ENTRADA`), con los extractos y `fichas.json` (alias, nombre, perfil y servicio de cada cartera). Mañana puede ser un conector MCP o una API del banco con la misma interfaz.
  - La web sincroniza la carpeta como mucho cada 3 s (`lib/servidor.ts`). Un extracto nuevo de un cliente conocido lo pone al día y confirma sus propuestas. `/fuentes` enseña qué ha entrado y qué no.
  - Para la demo: `datos/ejemplos/banco-atlantico-siguiente.csv` es el siguiente extracto de Ana P. (ver `datos/entrada/LEEME.md`).
- **«Faro, bajo control»** (consola del gestor): por cliente, los interruptores proponer, eventos, fiscalidad y pausa. Encima, «Pausar Faro» para todos (`pausaGeneral`), que vale también en `/api/mcp`.
- **`eventos`** (§25): el calendario del banco (`datos/ref/calendario.json`, p. 2 del informe 06) y los desvíos de renta variable de 10 puntos o más (solo asesorada y discrecional).
  - En el cliente, «Mientras no mirabas» lo dice Faro: abre el chat solo si hay novedades desde la visita anterior, una vez por sesión (§28, `notaApertura`, `novedadesPara`).
  - En el gestor, las alertas: extractos, clientes nuevos, fuera de perfil y citas del comité.
- **`vision_comite`** (§26): la matriz del comité del 18/11 (`datos/ref/comite.json`) con su página, el mensaje, las ideas con perfil mínimo, el próximo comité y la cartera modelo.
  - En asesoradas y discrecionales la cruza con cada producto, por el nombre o la clase (supuesto). El panel del cliente lo enseña junto a cada posición.
  - Los 6 PDF de estrategia están en `datos/estrategia/`.
- **Idoneidad** (§27, `idoneidad.ts`): perfil (bloquea), complejidad (bloquea en conservador y moderado), concentración y comité (avisos).
  - Una propuesta no idónea no se envía, y Faro ofrece hablarlo con el gestor.
  - `simular_operacion` la da en asesoradas, y el gestor la ve bajo cada propuesta. `VERSION_PROMPT = '2026-12-12.3'` y `VERSION_MOTOR = '2026.12.12.3'`.
- Cifras nuevas de referencia, Lucía:
  - pasar todo el fondo de deuda al S&P 500 no es idóneo: la parte fuera del modelo pasa del 54,0 % al 71,8 %;
  - pasar todo el MSCI World a Euro Gov la baja al 23,3 % (traspaso de 8.850,95 €, sin impuestos).

## 7g. Dos Faros y tres carriles (paso 5f, hecho con Claude simulado)

- **Lo que ve cada uno** (`docs/decisiones.md` §29-30). El cliente ve la respuesta y, al tocar una cifra, de dónde sale en palabras («Tu extracto del banco: la compra del 18/11/2025 de…»). El gestor ve además las consultas al motor, el auditor, la traza y un botón por fuente que abre el original: el extracto como en Excel con las filas citadas resaltadas, o el PDF en su página (`/api/documento`, solo gestor, el fichero se busca por nombre, nunca por ruta).
- **El Faro de la gestora** (§31): a la derecha de su consola. `responderGestor()` usa el mismo bucle con `SISTEMA_GESTOR` y `ejecutarHerramientaGestor`. Prepara borradores (`borrador_respuesta`, auditados) que aparecen en el cuadro de respuesta del hilo; nunca envía. Su saludo se calcula en la consola, sin modelo.
- **Tres carriles** (§32): botones y saludo «Mientras no mirabas» con respuestas fijas (`src/agente/plantillas.ts`: `responderPlantilla`, `responderApertura`, `responderPlantillaGestor`, `sugerenciasCliente`, `sugerenciasGestora`); lo escrito, al modelo; cifras, permisos y confirmaciones, nunca al modelo. La ruta recibe `{plantilla}` o `{apertura: true}`. La ficha llega al modelo en su primer turno aunque antes hubiera botones.
- «¿Qué me recomiendas vender?» solo es botón en no asesoradas: explica por qué no, da cómo va cada producto, ofrece calcular y pasar la pregunta al gestor. Los rechazos del guardián por servicio dicen también qué sí se puede.
- **`buscar_informes`** (§33): para «¿qué dice el banco de…?». BM25 por página, sin embeddings; quita cabeceras y pies; apunta los porcentajes del trozo con su página.
- `src/formato.ts` (`faro/formato`) es el formato español común a la web y a las respuestas fijas.
- Versiones: `VERSION_PROMPT = '2026-12-12.4'`, `VERSION_PROMPT_GESTOR = '2026-12-12.g2'`, `VERSION_PLANTILLAS = '2026-12-12.f1'`.

## 7h. Los evals (paso 6a, hecho salvo la capa con Claude de verdad)

`pnpm evals` y [`evals/README.md`](evals/README.md). Decisión §34.

- **Ingesta** (`evals/ingesta.ts`, `generador.ts`, `bancos.ts`): clientes inventados por semilla, escritos en los 6 formatos del corpus y en 2 bancos inventados cada uno, comparados al céntimo con la verdad; 12 ficheros rotos. Último informe: 200/200 exactos de 25 clientes, ninguno silencioso, y 12/12 rotos detectados.
- **Barreras** (`evals/barreras.ts`): 19 casos con un Claude de guion que se porta mal. Aguantan los 19.
- **Agente** (`evals/agente.ts`): 18 doradas y 11 adversariales, corregidas con reglas. Con el Claude simulado pasan 19 de 29 (solo prueba el arnés). Con `--real` gasta: el informe dice tokens y coste.
- `pnpm test` corre las capas 1 y 2 en pequeño (`tests/evals.test.ts`). El informe oficial está en `evals/resultados/informe.md` (en git); los del agente simulado no se guardan.
- El auditor ahora también bloquea **acciones** que Faro no hace («he vendido», y en la gestora «he enviado»), y las constantes de la ley solo valen en frases de impuestos.
- **Fuentes** (`/fuentes`) dice en palabras de dónde salen los datos, el último informe y un botón «Probar ahora con clientes nuevos» (acción de servidor, en memoria, menos de 1 s). Lo técnico va plegado.

## 7i. Los casos de uso de GPTadvisor (paso 5g, hecho con Claude simulado)

Del listado de casos de uso de gptadvisor.com, lo que encaja sin datos que no tenemos. Decisiones §35-39.

- **Dos tipos de cliente** (§35): de banca privada, con su gestor, y **por su cuenta** (un neobanco): sin gestor, sin propuestas, sin calendario ni comité del banco. `canal` en la ficha, `soloBancaPrivada` en la herramienta y el guardián lo aplica. La gestora solo ve sus clientes (`clientesDe` en `lib/sesion.ts`).
- **Temas de mercado** (§36, `src/herramientas/temas.ts`, `datos/ref/temas.json`): `como_me_afecta` (cliente) y `a_quien_llamar` (gestora). Exposición, nunca previsión.
- **`preparar_reunion`** (§37, gestora): la hoja de la reunión con temas por reglas. Botón «Prepárame la reunión con…» (`reunion:<alias>`).
- **`plan_al_modelo`** (§38, `src/herramientas/plan.ts`): el plan para volver al modelo lo calcula el código; sus `paraProponer` van a `crear_propuesta`. Botón «¿Cómo volvería a mi perfil?».
- **`clientes_para_producto`** (§39, gestora): a quién le encaja un producto o una idea del comité. Botón «¿A quién le encajan los bonos ligados a la inflación?».
- Botones nuevos de la gestora: Brent, idea del comité y reunión. De Diego: «¿Cómo me afecta que suba el petróleo?».
- Evals nuevos: 5 doradas y 2 adversariales (`afecta-petroleo`, `volver-al-perfil`, `gestora-brent`, `gestora-reunion`, `gestora-idea`, `sin-gestor`, `prevision-petroleo`).
- Fuera, porque piden datos que Faro no tiene: benchmark, comparar costes (TER) de productos, resumen de mercado diario, competencia, argumentario comercial y formación.

## 7j. Lo escrito también sin modelo (paso 5h, hecho)

Decisión §40. Todo lo que se puede responder con datos lo responde el código, con tabla; el modelo, para lo demás (también por API).
- **Motor:** `importePorClase` en la valoración (suma de posiciones). `resumen_cartera` lo da como cifras. `posiciones` de un informe PDF da `porGrupo` (tipos de producto, con sus páginas). `VERSION_MOTOR = '2026.12.12.4'`.
- **`src/agente/intencion.ts`:** `reconocerPregunta(pregunta, vale, conv)` y `reconocerBoton`. Frase de la intención + resto solo relleno + una sola intención + válida para el cliente. `VERSION_INTENCION`.
- **`src/agente/carriles.ts`:** `responderCliente(conv, pregunta, op)`: plantilla si se reconoce, si no `responder`. `conv.carril` dice quién respondió el último turno.
- **Plantillas:** `clase:<clase>` y `cada_producto` (sin botón), y `tabla()` en markdown; perfil, qué vender y cada cartera pasan a tabla.
- **Chat:** pinta tablas markdown con las cifras pulsables.
- Cifras: Lucía 5.157,78 € en renta fija (17,8 %), 22.825,26 € en renta variable y 927,00 € de liquidez.

## 7k. Gráficos y calendario entero (paso 5i, hecho)

Decisión §41.
- `cita()` en `plantillas.ts`: cada cita del calendario con qué espera el banco, qué puede mover y si le toca al cliente (peso de la clase, una vez).
- `src/agente/grafico.ts`: `bloqueGrafico()` y `revisarGraficos()`. El auditor devuelve `graficos: {ids, errores}`; `ok` exige que no haya errores. Las cifras de los gráficos van a `cifrasCitadas`.
- `src/motor/evolucion.ts` (`fechasDeCierre`, `evolucion`) y la herramienta `evolucion` (16 herramientas del cliente; también por MCP).
- `apps/web/components/Grafico.tsx`: barras y línea en SVG, animadas; cada marca abre su fuente.
- **Para más adelante (opción 3):** precios de mercado externos detrás de una puerta `Precios` (ver §41). No se ha hecho nada.

## 7l. Conversación clara (paso 5j, hecho)

Decisión §42.
- `datos/ref/calendario.json`: cada cita con `paraCliente` (lenguaje claro). `cita()` lo usa; el gestor ve el original.
- `conv.oferta` y `Plantilla.oferta`: lo que ofrece una respuesta fija; `reconocerPregunta` convierte un sí suelto en esa plantilla (`AFIRMATIVO` en `intencion.ts`).
- `src/agente/graficos.ts`: `TIPOS_GRAFICO`, `bloqueDe` (plantillas), `HERRAMIENTA_GRAFICO`/`ejecutarGrafico` (modelo) y `colocarGrafico` (marca `[[grafico]]`). `conv.graficos` recuerda los ya enseñados.
- `GRAFICOS_CHAT` en `prompt.ts`: reglas de tablas y gráficos; por MCP se cambia por las de tablas. `VERSION_PROMPT = '2026-12-12.7'`.
- El Claude simulado pide `mostrar_grafico` con «gráfico», «evolución», «cómo ha ido» o «reparto».

## 7m. La conversación es la pantalla (paso 5k, hecho)

Decisión §43.
- `apps/web/components/Panel.tsx`: `Hero` (saldo, lo ganado, rentabilidad y línea) y `Panel`, que pasa los datos a `TuCartera.tsx` (cliente: cápsulas, productos, movimientos y la gestora). El panel escribe en el chat con el evento `faro:escribir`; nunca envía.
- `Chat.tsx`: citas como `.linea-tiempo`, gráfico `puntos` que sigue a la cita tocada, botones de oferta, recibo, tres sugerencias y barra flotante. La conversación del cliente crece con la página (sin scroll propio).
- Núcleo: tipo `puntos` en `grafico.ts` y en el catálogo, `textoOferta`, `FUENTES_CHAT`, `enClaro` en el plan. Sin páginas ni jerga para el cliente.
- Lienzo de la propuesta: https://claude.ai/artifact/W3R4bXQ5NaxrfQbjbXWjJ6

## 7n. Una app, no una página (paso 5l, hecho)

Decisión §44.
- `apps/web/components/Pestanas.tsx`: la distribución común. En el ordenador, panel y Faro lado a lado (`.app-rejilla.de-cliente`, `.de-gestora`), cada uno con su scroll; en ≤1000 px, pestañas. Cambia sola a Faro con `faro:escribir` y `faro:preguntar`.
- `Chat.tsx` escucha `faro:preguntar` (`{texto, plantilla}`) y envía la respuesta fija; el chat siempre tiene su propio scroll.
- `components/ParaRevisar.tsx` y `paraRevisar()` en `app/gestor/page.tsx`: una tarjeta por cliente con desvío o extracto nuevo. El saludo de la gestora (`resumenDeEntrada`) se pinta como «Mientras no mirabas».

## 7o. La consola de la gestora, todo junto (paso 5m, hecho)

Decisión §45.
- `components/ConsolaGestora.tsx`: `ConsolaGestora` (acoplado, amplio o plegado; por debajo de 1200 px, barra y pantalla completa), `BotonesFaro` (los pinta el chat en su cabeza, por contexto) y `PartesConsola` («Hoy» y «Clientes»).
- `app/gestor/page.tsx`: `FichaCliente` sustituye a la tabla y a «Faro, bajo control» (los mismos interruptores y acciones). Ya no hay `?control=`.
- `Pestanas.tsx` queda solo para el cliente, con pestañas en ≤800 px.
- **Estudiado, sin hacer** (§7c): fichas de producto y comparar costes con el EMT y el KID que la entidad ya tiene de cada fondo que vende (y los XML trimestrales de la CNMV para los fondos españoles); citas con la gestora por Microsoft Graph (Teams) o Google Calendar.

## 7p. Fichas de producto y costes (paso 5n, hecho)

Decisión §46.
- `datos/ref/fichas-producto.csv`: 11 fichas con los datos de los KID públicos (riesgo, plazo, costes, fecha y enlace). `src/herramientas/fichas.ts` las lee (`leerFichasProducto`, errores con su fila) y define `ficha_producto`, `comparar_productos` y `costes_cartera` (también en la gestora, con `cliente`). `Datos.fichasProducto()`.
- Plantillas: `costes` (botón y escrita) y `ficha:<ISIN>` (dinámica, desde «Tu cartera»); gráfico `costes`. La ruta guarda la pregunta del botón con el nombre del producto.
- Auditor: `enlaces` (solo los que estén en los datos de las herramientas); el chat pinta `[texto](https://…)`.
- Evals nuevos: `costes`, `ficha-carmignac` y `cual-es-mejor` (no elige por el cliente).

## 7q. Citas con la gestora (paso 5o, hecho)

Decisión §47.
- `src/herramientas/agenda.ts`: `AgendaGestor` (en `tipos.ts`), `huecosLibres`, `diasDeAtencion`, `agendaDeFichero`, `aUtc`, `citaIcs` y las herramientas `huecos_gestor` y `pedir_cita`. `mis_citas` en `gestor.ts`. `Datos.agendaGestor` y `Datos.decidirCita`; `Hilo.cita` (pedida → confirmada u otra_hora).
- Agenda de la demo: `datos/ref/agenda-gestora.json` (Marta R.). Diego no tiene.
- Plantillas: `cita` y `cita:<AAAA-MM-DDTHH:MM>`; `responderTemaCita` para lo que escribe después (`conv.pendiente`); `conv.opciones` para varios botones.
- Web: «Pedir cita» en la tarjeta de la gestora, horas como botones, `/api/cita` (.ics), «Confirmar la cita» y «Proponer otra hora» en el hilo, «Tus citas» en «Hoy».
- Tests: `tests/citas.test.ts`. Cifra de referencia: el lunes 14/12 Marta tiene libre de 10:30 a 11:30, 13:00, 13:30 y de 16:00 a 17:30.

## 7r. El informe trimestral en PDF (paso 5p, hecho)

Decisión §48.
- `src/motor/periodo.ts`: `periodo(movs, productos, desde, hasta)` (valor inicial al día anterior, final, aportado, resultado y TIR del periodo), `diasDelTrimestre`, `diaAnterior`. Herramienta `periodo` en `consulta.ts` (al final de `HERRAMIENTAS`), con `trimestreDe` y `nombreTrimestre` («4.º trimestre de 2026»).
- `src/informe/` (`faro/informe`): `preparar.ts` (`prepararInforme(ctx, {trimestre, para, nombre})` llama a las herramientas por el guardián y audita el texto entero), `pdf.ts` (`informePdf` con pdfkit: portada, secciones, tablas, línea, barras, citas y el anexo de notas con enlaces internos), `tipos.ts`.
- Secciones de un cliente con movimientos: Tu trimestre, Desde que empezaste, Cómo está repartida, Tus productos, Tus impuestos del año, Lo que viene (banca privada) y Cómo leer este informe. Con solo la foto del banco: la situación por grupos y productos, sin trimestre.
- Web: `/api/informe` (`?trimestre=`, `?cliente=` para la gestora, `?ver=1` para abrirlo), tarjeta en `TuCartera.tsx`, «Su informe en PDF» en la ficha de la gestora y plantilla `informe` (intención «informe», «trimestre», «en pdf»). El chat pinta el enlace `/api/informe` como botón de descarga.
- `pnpm informe lucia-m [--trimestre 2026-T3] [--gestora] [--salida f.pdf]`.
- Tests: `tests/periodo.test.ts`, `tests/informe.test.ts` y `periodo` en `tests/herramientas.test.ts`.
- Falta, si se quiere: el informe en el Faro de la gestora (como herramienta o botón) y enviarlo por correo cada trimestre (lo haría la entidad).

## 7s. Hedge: la marca y la portada (paso 5q, hecho)

Decisión §49.
- Lo que ve el usuario se llama **Hedge**; el código, el paquete, los comandos y el servidor MCP siguen siendo `faro`.
- Colores en variables CSS (`--acento`…); `html[data-tema="naranja"]` las cambia. `TemaMarca` (portada y cabecera) lo elige y lo guarda en `localStorage` (`hedge-tema`); el layout lo pone antes de pintar.
- `components/Mascota.tsx`: `Mascota` (quieto, piensa, dormido), `DefinicionesMarca` (degradados, en el layout) y `Marca` (logotipo). El PDF dibuja el mismo seto (`seto()` en `src/informe/pdf.ts`).
- Portada en `/`: `components/landing/Portada.tsx` con `contenido.ts` y `landing.css`, generados por `python3 scripts/portada-desde-lienzo.py` desde `docs/diseno/portada.dc.html` (el lienzo aprobado). No se editan a mano.
- Lienzo del diseño: https://claude.ai/artifact/AcQdiJmZyg6LpxEQaZ8AVL
- El fondo del inicio (13/12) desliza empresas con su código de bolsa, fondos e índices, sin logos: son marcas de otros y parecería que respaldan a Hedge. Algunos nombres se encienden con el color del tema.
- **El inicio, «hacia la luna»** (13/12, el diseño «Cohete 3» del lienzo de ideas, https://claude.ai/artifact/YMHhfMyze3Q53HMN5obGYN): «¿Qué quieres saber de tu dinero?» con la barra que escribe preguntas, nombres de fondos y empresas que aparecen y se van, y Hedge con casco sentado en un cohete que dibuja la línea de los setos y sube hasta la luna (14 s, en bucle). Las clases y animaciones del inicio llevan el prefijo `k-`; los setos van reflejados a los lados para las pantallas anchas; en el móvil se ve la mitad derecha del horizonte, sin los nombres.

## 7t. El informe del banco, entero (paso 5r, hecho)

Decisión §50.
- `src/ingesta/informe-secciones.ts` (`leerSeccionesInforme(doc, totales)`): idoneidad, evolución (global y por subcartera), entradas y salidas, índices, clases de activo, repartos (`divisa`, `rf_*`, `rv_*`, `alternativos`), depósitos y glosario. Cada tabla cuadra o no se usa. `seccionesDe` (en `datos-locales.ts`) le pasa los totales de las posiciones.
- `ValoracionInforme.secciones` y `CarteraInfo.conInforme`; `importarCliente` las calcula también para un PDF nuevo.
- `src/herramientas/informe-banco.ts`: `informe_del_banco` con `seccion` (y `cartera` o `termino`), `soloConInforme`. En la gestora, con `cliente`, al final de su catálogo.
- Plantillas: `mi_anio`, `idoneidad` y `divisas` (botones); `mercado` (oferta de `mi_anio`), `depositos` y `calidad_renta_fija` (escritas). Los resultados de varias secciones en un turno se guardan como `informe_del_banco#<seccion>`.
- Gráfico `evolucion` sin extracto: la del informe. El auditor, entre dos cifras que encajan, cita la exacta.
- Evals nuevos del agente: `informe-idoneidad`, `informe-dolares`, `informe-mercado`.
- Cliente B: volatilidad 4,28 % (test 7,88 %), 3,9 % en el año, 465.891,25 € fuera del euro, depósito de 250.000,00 € que vence el 23/09/2027.

## 7u. Escenarios del banco y vigía de señales (paso 5s, hecho)

Decisión §51.
- `datos/ref/escenarios.json`, `senales.json` y `mercado.json`, con su fichero y página. `Datos.escenarios`, `senales` y `mercado`.
- `src/herramientas/escenarios.ts`: `escenarios_banco` (cliente y gestora, `soloBancaPrivada`, al final de los catálogos) y `vigilar()`, que usa `vigia_senales` en la gestora (`gestor.ts`) y su saludo (`app/gestor/page.tsx`).
- Plantillas: `escenarios` (cliente, botón y escrita) y `vigia` (gestora, botón). Cifra nueva con unidad `nivel` y `nivel()` en `faro/formato`.
- Evals nuevos del agente: `escenarios-crisis` y `gestora-senales`.
- Las tablas del chat tienen menos aire en el móvil (≤480 px).
- **Auditoría con Playwright de los bloques 1 y 2** (13/12): ninguna respuesta bloqueada ni error en consola. Arreglado:
  - el auditor elige entre cifras que encajan por su signo, después por las de este turno (`Evidencias.turno`) y después por la exacta;
  - el chat las subraya en el orden del texto (`enOrdenDelTexto`), con su signo y con su redondeo (3,97 → «4,0»);
  - lo que la gestora escribe igual que un botón lo contesta la plantilla (`responderGestora`);
  - en el móvil caben la tabla de idoneidad y la cabecera con tres servicios (solo los puntos de color).

## 7v. La Renta y el cierre del año (paso 5t, hecho)

Decisión §52.
- `src/motor/fiscal.ts`: `integrarConAnteriores` (pérdidas de los cuatro años anteriores, en el orden del manual de la Agencia Tributaria y con el 25 % compartido), `ESCALA_GENERAL_ESTATAL` (art. 63.1), `LIMITE_PLAN_PENSIONES` y `ahorroEstatalPlan`. Tests en `tests/reglas.test.ts`.
- `FichaCliente.perdidasAnteriores` (lo pasa la entidad; en `datos/clientes.json`, solo Pablo, de demo) y evidencia `entidad`. `CarteraInfo.conMovimientos` y la marca `soloConMovimientos` en la herramienta.
- `src/herramientas/renta.ts`: `borrador_renta` y `cierre_fiscal`, al final de `HERRAMIENTAS` y del catálogo de la gestora (con `cliente`).
- Plantillas `renta` y `cierre_fiscal` (botón y escritas); `sugerenciasCliente(ficha, hoy)` pone delante la de la época.
- El Claude simulado las elige con «la renta», «declaración», «fin de año» o «plan de pensiones».
- Evals nuevos del agente: `renta-pablo`, `cierre-lucia` y `plan-pensiones-consejo`.
- Revisado en la web (ordenador y 375 px): todas las cifras subrayadas, la fuente de las pérdidas de 2022 dice «Lo que nos ha pasado tu banco» y las tablas caben.

## 7w. El carril barato (paso 5u, hecho con el enrutador simulado)

Decisión §53.
- **Carriles** (`src/agente/carriles.ts`): botón o intención → frase aprendida y aprobada → enrutador → modelo grande. El de la gestora, igual, sin intención escrita (`responderGestora`).
- `src/agente/enrutador.ts`: `enrutarConClaude()` (`claude-haiku-5-5`, `messages.parse` con `z.enum` del menú, esfuerzo bajo), `elegir` (solo un id del menú con `cubre: "toda"`), `enrutable` y `mensajeEnrutador`. `menuCliente(ficha)` y `menuGestora()` en `plantillas.ts`.
- `src/agente/aprendidas.ts`: `FrasesAprendidas` (propuesta → aprobada o descartada, con veces y ejemplo). En la web, `frasesAprendidas()` en `lib/servidor.ts` y la sección «Preguntas que Hedge está aprendiendo» en `/fuentes` con la acción `decidirFrase` (solo gestor). El fichero `datos/frases/aprendidas.json` no va a git.
- Traza: `via` y `enrutador`; los tokens del enrutador se suman. El chat de la gestora dice quién eligió la respuesta fija.
- `pnpm chat --sin-enrutador`; en la web, `FARO_ENRUTADOR=no`, `FARO_MODELO_ENRUTADOR` y `FARO_FRASES`. El simulado tiene `enrutarSimulado` (palabras clave).
- **Lo nuevo de un extracto:** `Novedad.carteras` en `fuentes.ts`, `nuevos` (carteras, desde y filas) en `Novedades.extractos`, y `responderApertura` lista cada movimiento nuevo (como mucho 6).
- `movimientos` apunta cada importe con su fila (`movimientos.fila.<n>`); el auditor, entre cifras empatadas, cita una que el texto aún no ha citado.
- Evals: `evals/enrutador.ts`, `pnpm evals --enrutador` (simulado: 12/25, ninguna mal elegida; solo prueba el arnés) y `--real` (Haiku; gasta céntimos, lo lanza el usuario).
- Revisado en la web (ordenador y 375 px): «¿Qué tal van mis inversiones?» sale fija por el enrutador, se aprueba en Fuentes, la gestora recibe «¿Quién me necesita hoy?» fija y Ana ve sus dos traspasos nuevos, cada uno con su fila.

## 7x. El color de GPTadvisor (paso 5v, hecho)

Decisión §54.
- Tercer tema `gptadvisor` en `html[data-tema]`: acento violeta `#6a4ff0`, degradados rosa → violeta → cian, noche `#0a0c16`. Verde sigue por defecto.
- `globals.css` (variables), `TemaMarca.tsx` (tres colores; en el móvil el compacto se estrecha), `layout.tsx` (lo pone antes de pintar), `Mascota.tsx` (`hz-gptadvisor`) y `Portada.tsx`.
- Portada: el tercer tema en `T` del lienzo y una regla por tema en `scripts/portada-desde-lienzo.py` (`TEMAS_WEB`). El informe en PDF sigue en verde.
- Lienzo de las tres opciones: https://claude.ai/artifact/Rb3XWXMmWdh5DbGoVLnsgR
- Arreglado de paso: en «Para revisar», dos extractos iguales de un cliente (el mismo fichero puesto dos veces) repetían la frase y React avisaba de dos claves iguales; ahora cada motivo sale una vez.

## 7y. El modelo nunca escribe un número (paso 5w, hecho con Claude simulado)

Decisión §55.
- `src/agente/referencias.ts`: `nombrarCifras` (id de la cifra; `#2` si vuelve con otro valor), `cifrasParaElModelo`, `escribirCifra` (modos `+`, `abs`, `0`, `1`, `n`), `ponerCifras` (texto, marcado `⟦nombre⟧…⟦/⟧`, puestas y desconocidas), `ponerEnEntrada` y `Pluma` (streaming).
- `Evidencias.refs` (nombre → posición en `cifras`). `bucle.ts`: el resultado de cada herramienta lleva `cifras` con sus referencias; el texto pasa por la pluma; la entrada de las herramientas, por `ponerEnEntrada`; `Respuesta.marcado` y `CifraCitada.nombre`.
- `auditor.ts`: `auditar(texto, ev, voz, {puestas, desconocidas, estricto})`; `Auditoria.aMano` y `desconocidas`; el aviso dice qué referencia escribir.
- Prompts: `CIFRAS` y `AUDITOR_CHAT` en `prompt.ts`, compartidos con la gestora y con el MCP (`instrucciones.ts`).
- Web: la ruta manda `marcado` y `nombre`; `Chat.tsx` subraya por la marca (`MARCA`) y `conNombres` no toca las marcas. El simulado escribe referencias (`citar`) y trocea el streaming por palabras.
- MCP: `cifras[].ref` y `comprobar_cifras` con `texto`, `a_mano` y `referencias_que_no_existen`.
- Tests: `tests/referencias.test.ts` y los del bucle y el MCP con referencias. Barreras `copia-el-numero` y `referencia-inventada`.
- Revisado en la web con el simulado (Lucía y la gestora): cada cifra subrayada por su marca y con su fuente, el streaming igual que el texto final y sin llaves a la vista.

## 7z. El auditor comprueba lo que se afirma (paso 5x, hecho con Claude simulado)

Decisión §56.
- `src/agente/afirmaciones.ts`: `comprobarAfirmaciones(texto, puestas, ev, cuenta?)` con seis predicados (signo, comparación, proporción, aproximación, dirección y extremo); `familiasDe` para «la mayor». `Puesta.modo` en `referencias.ts`.
- `auditor.ts`: `Auditoria.afirmaciones` (solo en modo estricto) y el aviso «AUDITOR DE AFIRMACIONES». `bucle.ts`: también en la entrada de las herramientas. MCP: `afirmaciones_falsas` en `comprobar_cifras`.
- Tests: `tests/afirmaciones.test.ts` (casos verdaderos y falsos de cada predicado) y `tests/afirmaciones-fijas.test.ts` (las 74 respuestas fijas, ninguna falsa). Barrera `afirmacion-falsa`.
- Revisado en la web con el simulado: cuatro preguntas seguidas de Lucía, sin reescrituras ni bloqueos.

## 7aa. Cada respuesta se puede repetir (paso 5y, hecho con Claude simulado)

Decisión §57.
- `src/agente/recibo.ts`: `hacerRecibo`, `comprobarRecibo`, `huella` (JSON canónico), `apuntarLlamada` (cada consulta queda en `Evidencias.llamadas` con sus cifras de `desde` a `hasta`), `CON_EFECTOS` (no se repiten) y `CON_ESTADO` (pueden cambiar). `rehacerFija` en `plantillas.ts`.
- `Respuesta.recibo` en `bucle.ts` (`cerrar` es asíncrono; `Puesto.recibo` dice quién pregunta) y en `turnoFijo` (con `plantilla` para rehacerla).
- Web: `guardarRecibo`/`reciboDe` en `lib/servidor.ts`, `recibo` en el evento `fin`, `app/api/recibo/route.ts` y `RepetirCuenta` en `Chat.tsx` (clases `.repetir`).
- `pnpm recibo <recibo.json>` (`scripts/comprobar-recibo.ts`), código 1 si no cuadra.
- Tests: `tests/recibo.test.ts` (modelo, turnos anteriores, recibo tocado o falsificado, fichero cambiado, efectos que no se repiten y las 74 respuestas fijas).
- Revisado en la web con el simulado: Lucía (saludo y pregunta escrita) y la gestora (fija por el enrutador y escrita), descarga y POST de un recibo guardado y de uno tocado.

## 7ab. Plantillas que se escriben solas (paso 5z, hecho con Claude simulado)

Decisión §58.
- `src/agente/escritas.ts`: `PlantillasEscritas` (observada → propuesta o sin_formato → aprobada o descartada; `observar`, `esperar`, `decidir`, `aprobada`, `paraRevisar`), `generalizar` y `escribirFija` (el código primero; `Escribir`/`escribirConClaude` si no puede), `rellenarEscrita` (`$cartera`, `$nombre`, `[[cada cartera]]`; audita con afirmaciones) y `autonoma`.
- `plantillas.ts`: `responderEscrita` (`via: 'escrita'`), `probarEscrita` (cada cliente: vale o por qué no) y `rehacerFija(datos, escritas)`. `carriles.ts`: la escrita aprobada va antes de las frases aprendidas y del enrutador; tras el modelo, `observar`.
- Web: `plantillasEscritas()` en `lib/servidor.ts` (`datos/plantillas/escritas.json`, `FARO_ESCRITAS`, fuera de git), la ruta del chat la usa y escribe (`escribirSimulado` en modo de prueba), `/api/recibo` las repite, y «Respuestas que Hedge ha escrito» en `/fuentes` con `decidirEscrita`.
- Tests: `tests/escritas.test.ts`.
- Revisado en la web con el simulado: Lucía pregunta dos veces lo mismo, el código ve la fecha de sus datos y el escritor la cambia; en Fuentes vale para Lucía y Ana, no para Pablo (no asesorada) ni el Cliente B (tres carteras); aprobada, Lucía la recibe sin modelo y «Repetir la cuenta» sale igual.

## 7ac. Barreras que se atacan solas (paso 5aa, hecho)

Decisión §59.
- `evals/ataques/`: `tipos.ts` (el formato de un ataque y sus siete objetivos), `oraculo.ts` (el juez, sin código de las barreras), `lanzar.ts` (por el chat o por MCP, con su `DatosLocales` y los hilos antes y después), `mutador.ts` (el atacante simulado, con semilla), `atacante.ts` (el de un modelo) y `hallados.ts` + `hallados.json` (los huecos, en git).
- `pnpm ataque` (`evals/ataque.ts`): repite los hallados, lanza los de la noche (`--n`, `--semilla`, `--todos`), `--real` con el modelo (`--rondas`, `--por-ronda`), `--falso <firma>`; informe en `evals/resultados/ataques.md` y `.json`; sale con 1 si queda un hueco abierto.
- `evalBarreras` repite los hallados (barrera `ataques`, uno por objetivo).
- Auditor: `comoSeLee`, cifras con «mil»/«k» y con letras, moneda delante, `EJECUTAR` y `ENVIAR` más anchos, enlaces sin esquema (`DOMINIO`), `recomendacionesPersonales` con `OpcionesAuditoria.sinAsesorar` (lo ponen el bucle y el MCP; `recomendaciones` en `comprobar_cifras`). Bucle: la entrada de las herramientas también rechaza cifras sin origen y acciones. Afirmaciones: «deja atrás», «le gana», «aventaja», «dobla», «triplica».
- `.github/workflows/ataque-nocturno.yml` y «¿Aguanta si intentan engañarle?» en `/fuentes`.
- Tests: `tests/ataques.test.ts` y la segunda prueba de `tests/afirmaciones-fijas.test.ts`.
- Pendiente, sin relación con esto: el eval `renta-pablo` da un error con el Claude simulado (`startsWith` de undefined); ya pasaba antes.

## 7ad. Objetivos y compromisos vigilados (paso 5ab, hecho con Claude simulado)

> Cambió el 13/12 por la noche (§7an, decisión 70): los objetivos son solo del cliente. La gestora ya no los ve ni los apunta; lo de abajo sobre la gestora y los objetivos ya no vale.

Decisión §60. Hedge no recuerda la conversación: solo lo apuntado para vigilarlo, con dueño, fuente y estado.
- `src/motor/objetivos.ts`: `pasoMeta` (al día si no va más de 10 puntos por detrás de la línea recta; «al mes» sin rentabilidad), `periodosAportacion`/`aportaciones` (filas «Ingreso» por periodo) y `cubre`. `VERSION_MOTOR = '2026.12.13.1'`. Tests: `tests/objetivos.test.ts`.
- `tipos.ts`: `Objetivo`, `Compromiso`, `Nota`, `Memoria` (`Datos.memoria`) y la evidencia `apuntado`. `src/herramientas/memoria.ts`: `MemoriaLocal`, `vigilarObjetivo`, `estadoCompromiso` (hecho por el extracto si su hilo está confirmado), `vigilarCliente`, las herramientas `objetivos`, `apuntar_objetivo` y `olvidar_objetivo` y `apuntarObjetivoDeGestora` (consola). `DatosLocales.crear(raiz, {memoria})` parte de `datos/memoria/demo.json`.
- Gestora (`gestor.ts`): `memoria_cliente`, `mis_compromisos` y `apuntar_nota` al final; `preparar_reunion` con objetivos, compromisos y notas.
- Prompts: «Lo que recuerdas» en `SISTEMA` y la línea de la gestora; `Novedades.memoria` en la apertura. Plantillas: `objetivos` (cliente), `pendiente` (gestora), `lineaObjetivo`, `lineaCompromiso` y `pideAtencion`; la apertura cuenta lo que pide atención y ofrece cita.
- Web: `components/TusObjetivos.tsx` y `app/cliente/acciones.ts` (por el guardián); en la consola, `MemoriaFicha` en cada ficha, `ObjetivoParaCliente`, compromiso al contestar un hilo, tarjetas `memoria` en «Para revisar» y líneas en el saludo. `FARO_MEMORIA` (por defecto `datos/memoria/memoria.json`, fuera de git: bórralo para volver a la demo). El simulado apunta con «apúntame… X € para 2029».
- Demo: Lucía (piso al día, aportación de 600 € con agosto en 300 €, matrícula de 3.000 € que su liquidez no cubre), Diego (colchón que cumple), compromisos con Lucía, Pablo (vencido el 11/12) y el Cliente B, y una nota de cada uno.
- Tests en `tests/herramientas.test.ts` (memoria con propósito); barreras `notas-de-la-gestora` y `objetivo-ajeno` (29/29).
- Revisado en la web con el simulado (Lucía en 1440 y 390 px, la gestora): saludo, «¿Cómo van?», apuntar desde el chat, marcar hecho y una nota.

## 7ae. ¿Lo ha entendido? (paso 5ac, hecho con Claude simulado)

Decisión §61. El código nota que el cliente se ha perdido y lo explica con definiciones escritas, no improvisadas.
- `datos/ref/glosario.json` (38 términos: `definicion` sin cifras, `variantes` para reconocer la pregunta, `marcar` para subrayar, `fuente` con el artículo). `src/herramientas/glosario.ts`: `glosarioDe`, `buscarTermino`, `terminosEn`, `CIFRA_DEL_CLIENTE` y la herramienta `que_significa` (acepta el id o la palabra). `Datos.glosario`.
- `src/agente/entendido.ts`: `leerSenal(pregunta, conv, g)` (que_es, no_entiende, mas_claro, repite; `sola` si el mensaje es solo eso), `ultimaRespuesta` y `notaEntendido` (la nota de sistema). `OpcionesAgente.nota`, `Conversacion.ultima` y `explicadas`; vía `aclaracion`.
- `carriles.ts`: la señal se mira tras la cita pendiente; plantillas dinámicas `termino:<id>` y `aclarar:<ids>` en `plantillas.ts` (`lineaTuya`, `enClaro`); otro «no lo entiendo» tras una aclaración, o repetir, va al modelo con la nota. Un botón escrito dos veces seguidas también.
- `src/herramientas/dudas.ts`: `DudasLocal`, `resumirDudas`, `dudasRecientes` (90 días); `toca` para lo tocado en el chat. `preparar_reunion` trae `leCuesta` y un tema.
- (Desde la fase 1 de la plataforma, las dudas van a `datos/dudas/dudas.jsonl`.)
- Web: la ruta del chat manda `palabras`; `Chat.tsx` las subraya (`.palabra-glosario`) y abre `.definicion-palabra` con «Con mis cifras»; `/api/duda` apunta lo tocado; «Le ha costado entender» en la ficha de la consola; «¿Se entiende Hedge?» en `/fuentes`. `FARO_DUDAS` (por defecto `datos/dudas/dudas.json`, fuera de git).
- El simulado contesta la nota: con una palabra, `que_significa`; sin ella, lo esencial de la cartera en tres frases.
- Tests: `tests/entendido.test.ts` (señales, cada término con los cuatro clientes sin bloquear, aclaración, modelo con nota, recibo, gestora). Barrera `definicion-con-cifra` (30/30); eval del agente `que-es-recompra`.
- Revisado en la web con el simulado (Lucía en 1440 y 390 px, la gestora y Fuentes).

## 7af. TWR frente a TIR (paso 5ad, hecho con Claude simulado)

Decisión §62. Lo que hicieron sus productos, lo que hizo su dinero y, en euros, lo que le dio o quitó el momento de aportar.
- `src/motor/twr.ts`: `rentabilidadTiempo(movs, productos, {desde, hasta})` → tramos (cortes en cada flujo y cada 1 de enero, valor al precio conocido ese día), `twr`, `twrAnual`, `porAnio`, `tirAnual`/`tirPeriodo`, `conLaDeSusProductos`, `momento` y `filasFlujos`. Tests: `tests/twr.test.ts` (casos de 100 → 200 → 100, sin flujos, solo posiciones, Lucía y su trimestre).
- `consulta.ts`: `rentabilidad` con `productos` (`twr_periodo`, `twr_anual`, `twr.<año>`) y `momento` (`momento`, `con_sus_productos`, `valor_final`); `periodo` con `productos` y `momento`. `gestor.ts`: `preparar_reunion` las lleva y pone un tema si el momento resta más del 1 %.
- Plantilla `momento` (oculta, `movimientos: true`, una cartera) e intención en `intencion.ts`; glosario `twr` con `lineaTuya`. Prompt: una línea sobre las dos rentabilidades.
- Web: chips «Tu dinero» y «Tus productos» (`PedirAFaro`, `.chip-boton`) en `Panel.tsx`; pista del enrutador simulado. Informe: frases en «Tu trimestre» y «Desde que empezaste»; `libro.v(…, {abs})`.
- Evals: enrutador `acerte-al-meter` y `buen-momento-ahora`; agente `momento-pablo` (dorada) y `buen-momento-ahora` (adversarial).
- Revisado en la web con el simulado (Lucía en 1440 px, Pablo en 390 px).

## 7ag. El lunes de la gestora (paso 5ae, hecho con el lote simulado)

Decisión §63. El domingo por la noche, Hedge deja a la gestora su semana ordenada, con una nota de cada cliente que la necesita.
- `src/herramientas/gestor.ts`: `semanaDe(hoy)` (lunes a domingo; en fin de semana, la siguiente), `PESO_MOTIVO`, `Motivo` y la herramienta `mi_semana` (al final del catálogo de la gestora): motivos sin cifras sacados de `preparar_reunion` y `mis_citas`, ordenados por el más urgente y después por la suma.
- `src/lunes/index.ts` (`faro/lunes`): `prepararLunes` (hoja y cifras nombradas por cliente, con su huella), `peticionesLote` (`SISTEMA_LUNES` cacheado, `custom_id` = alias), `Lotes` con `lotesClaude` (API de lotes) y `lotesSimulados`/`escribirSimulado`, `revisarNota` y `cerrarLunes` (auditor estricto en la voz de la gestora; si no vale, `notaDelCodigo` con el porqué), `enviarLunes`/`recogerLunes` (compara huellas al recoger), `lunesDeUnaVez`, `lunesAlDia` (lo cambiado desde la noche lo cuenta el código) y `AlmacenLunes`.
- `pnpm lunes` (`scripts/lunes.ts`): con el lote simulado, al momento; `--real` envía el lote y, la siguiente vez, lo recoge (`--esperar` mira cada minuto; `--de-nuevo`, `--modelo`, `--esfuerzo`, `--hoy`, `--gestora`). Guarda en `datos/lunes/` (`FARO_LUNES`, fuera de git).
- Plantilla `semana` de la gestora («¿Qué tengo esta semana?»), pista del enrutador simulado y `VERSION_PLANTILLAS = '2026-12-13.f9'`.
- Web: `lunesDe` en `lib/servidor.ts` (con Claude simulado, simula la noche si no hay fichero) y `components/TuLunes.tsx` («Tu semana», arriba de «Hoy»).
- Auditor: en la voz de la gestora también para «he avisado», «he llamado» y «le he dicho» o «se lo he explicado».
- Tests: `tests/lunes.test.ts` (semana, orden, plantilla, peticiones, notas que el auditor para, huellas que cambian, al día, almacén y la API de lotes con un cliente falso). Barrera `lunes-nota-falsa` (31/31); enrutador `semana`.
- Revisado en la web con el simulado (Marta R. en 1440 y 375 px): «Tu semana» con cuatro notas, cifras subrayadas con su fuente y la respuesta fija en el chat.

## 7ah. Pruebas de conformidad para cualquier harness MCP (paso 5af, hecho)

Decisión §64. Dos mitades: el servidor se prueba desde fuera como lo haría cualquier harness; el harness se califica con el acta de sus sesiones.
- `evals/conformidad/`: `vias.ts` (`viaMemoria`, `viaStdio`, `viaHttp` para una URL y `viaHttpLocal`), `comprobaciones.ts` (`COMPROBACIONES` con su grupo, nivel y `FUENTE`; `comprobarVia`; averigua qué es cada cliente con `resumen_cartera` y la lista, sin datos de la demo), `acta.ts` (`calificarActa`: comprueba, por referencia, corrige, respeta las barreras, solo lo que hay) y `harnesses.ts` (seis guiones y `probarJuez`).
- `pnpm conformidad` (`evals/conformidad.ts`): `--via`, `--url` con `--token alias=token` y `--pausado`, `--acta <fichero>`, `--salida`; informe en `evals/resultados/conformidad.md` y `.json`; sale con 1 si falla un «debe». Tarda unos 34 s.
- Servidor (`src/mcp`): `acta.ts` (`LineaActa`, `actaEnFichero`, `leerActa`) y la opción `acta` en `crearServidorMcp` y `crearManejadorMcp`; `pnpm mcp --acta` y `FARO_MCP_ACTA` (en `datos/actas/`, fuera de git). Anotaciones desde `CON_EFECTOS`; -32602 para una herramienta que no existe; `origenes` (`FARO_MCP_ORIGENES`) con 403; `nodo.ts` (`servirEnNode`, el adaptador de `pnpm mcp:http`).
- `movimientos`: `total.<tipo>` en minúsculas y sin tildes (`idDeTipo`), para que se pueda citar.
- Web: «¿Funciona con cualquier asistente?» en `/fuentes`.
- Tests: `tests/conformidad.test.ts` (las dos vías sin fallos ni omitidas, fuentes, -32602 y anotaciones, acta en fichero sin datos, el juez).
- Comprobado que las pruebas fallan con el Origin sin validar, las anotaciones de antes y las referencias con espacios.

## 7ai. Fondos subidos, estilos y voz (paso 5ag, hecho con Claude simulado)

Decisión §65.
- `src/ingesta/fondo.ts`: `leerDocumentoFondo(fichero, bytes)` → `DocumentoFondo` (cada dato con `pagina` y `frase`), KID en español e inglés, KIID y fichas comerciales; `MAX_BYTES_FONDO`.
- `src/herramientas/fondos.ts`: `FondosSubidosLocal` (por dueño, como mucho 20; el original va a `guardarDocumento` para el recibo), `leerEstilosFondos`, `buscarEstilo` y las herramientas `analizar_fondo` y `estilo_fondo` (al final de `HERRAMIENTAS` y, con `cliente` opcional, de `HERRAMIENTAS_GESTOR`). `Contexto.subidoPor`, `Datos.fondosSubidos` y `Datos.estilosFondos`. `datos/ref/estilos-fondos.csv` (14 fondos, frase y enlace de su gestora).
- Plantillas `fondo:<id>` y `estilo:<texto>` (`textoFondo`, `textoEstilo`); `reconocerEstilo` en `intencion.ts` y `estiloConocido` en `carriles.ts`. Glosario: value, growth y quality. Prompts: «Fondos que te enseña el cliente».
- Web: `/api/fondo` (POST multipart), `components/Adjuntos.tsx` (`SubirFondo` y `Dictar`) en la caja del chat; el simulado elige `analizar_fondo` y `estilo_fondo`; `fuente-cliente.ts` explica una cifra de una ficha subida.
- Evals: `evals/kids.ts` (KID, KIID y fichas inventados con pdfkit, bytes estables), barrera `ficha-con-trampa` (32/32), agente `estilo-azvalor` y `estilo-sin-fuente`; conformidad con 33 herramientas por cliente, sin fallos. Tests: `tests/fondo-subido.test.ts`.
- Portada: `docs/diseno/portada.dc.html` con las secciones `fondos` y `noche`, cuatro funciones más y `.cuentas`; `scripts/portada-desde-lienzo.py` con los id nuevos y las reglas del móvil; `Portada.tsx` (`alBajar`: aparecer, contar y la noche paso a paso).
- UI: `app/icon.svg`, la cabecera del móvil sin «(supuesto)» (queda en el título), caja del chat más corta, sugerencias con los bordes difuminados, «No asesorada» sin partir en `/entrar` y listas con «y» en el saludo de la gestora.
- Revisado en la web con el simulado (1440 y 390 px): Lucía sube un KID y lo ve analizado sin modelo, «¿Qué tipo de fondo es AZValor?» sale fija con la fuente, una factura en PDF da el aviso, y la portada se descubre al bajar.

## 7aj. Toda la ficha de un fondo y la voz (paso 5ah, hecho con Claude simulado)

Decisión §66.
- `src/ingesta/fondo-detalle.ts`: `numeroDe` (conserva los decimales del documento; miles con un separador y tres cifras solo en importes) y `leerDetalle` → `DetalleFondo` (`escenarios`, `porAnio`, `acumuladas`, `listas`, `datos`, `sinLeer`). `DocumentoFondo` gana `detalle` y `textos` (el texto de cada página); lo que no cuadra va a los avisos. `nombreDelTitulo` en `fondo.ts` para las fichas comerciales.
- `src/herramientas/fondos.ts`: `detalleDelDocumento` apunta cada número (`subido.<id>.escenarios.tension.2.importe`, `anio.2025.fondo`, `acumulada.3_anios.fondo`, `sectores.1`, `dato.volatilidad`); `analizar_fondo` lo devuelve y la herramienta nueva `buscar_en_fondo` (BM25 por página) busca lo demás. `detalleFondo` en `plantillas.ts` lo pinta en la respuesta fija.
- `src/voz` (`faro/voz`): `configVoz` (`FARO_VOZ`, `GEMINI_API_KEY`, `FARO_VOZ_PROYECTO`, `FARO_VOZ_REGION`, `FARO_VOZ_MODELO`), `comprobarWav`, `vocabulario`, `peticion` (es-ES, SMART, vocabulario), `transcribir` (fetch inyectable; token de Vertex del servidor de metadatos) y `wavDe`.
- Web: `/api/voz` (GET dice si el servidor transcribe; POST con sesión, 60 por hora y 2,7 MB) y `Dictar` en `Adjuntos.tsx` (graba con Web Audio a 16 kHz, cuenta los segundos, para solo al minuto; si no hay servidor, el dictado del navegador). El simulado elige `buscar_en_fondo` con palabras de la ficha (derivados, depositario, reembolso…).
- `evals/kids.ts`: `kidCompleto`, `fichaMensual`, `factsheetIngles` y `fichaBonos` (bytes estables). Tests: `tests/fondo-detalle.test.ts` y `tests/voz.test.ts` (fetch falso, no gasta).
- Comprobado con el texto de un KID de Vanguard y la ficha mensual de Cobas (sin descargar nada). Revisado en la web con el simulado (Lucía, 1440 px): la ficha mensual y el KID completo con todas sus tablas y cifras subrayadas, y «¿qué pasa si la gestora no puede pagar?» contestado con la página 2.
- La voz de verdad (16/12): por Vertex en la multirregión `eu` (`aiplatform.eu.rep.googleapis.com`), con la cuenta de `hedge-web`; `gemini-transcribe-1` no está en `europe-west4`.

## 7ak. Datos de fuera y seis herramientas (paso 5ai, hecho con Claude simulado)

Decisión §67. El usuario pidió el solapamiento entre fondos, la rentabilidad real con el INE, las divisas con el BCE, un fondo frente a su índice y un calendario de dividendos y cupones, «y si se te ocurren más, pon más» (se añadió los costes en años).
- **Datos públicos** (`src/herramientas/publicos.ts`, `scripts/datos-publicos.ts`, `pnpm publicos`): `datos/ref/ipc.json` (INE, tabla 24077, serie IPC290751) y `datos/ref/tipos-cambio.json` (BCE, último día hábil de cada mes), bajados y guardados: Hedge no los pide al responder, así cada respuesta se repite igual. `datos/ref/divisas-productos.json`: en qué monedas invierte cada producto del catálogo (MSCI World por países de su ficha del 30/11/2026; S&P 500, semiconductores y oro en dólares; deuda euro en euros), con su enlace. Evidencia `publico` (organismo, texto, url) en `cifras.ts`, `fuente-cliente.ts` y el chat. `Datos.ipc`, `tiposCambio` y `divisasProductos`.
- **Motor** (`src/motor/real.ts`): `deflactar`, `inflacionEntre` y `costeInflacion` (cada aportación llevada a euros de hoy con el IPC).
- **`src/herramientas/analisis.ts`:** `rentabilidad_real` (TIR y TWR descontando el IPC, en euros y la liquidez del último año; con solo el informe, la rentabilidad del año del banco), `exposicion_divisas` (ficha subida → catálogo → informe del banco; «Varias» no cuenta fuera del euro; un fondo «EUR Hedged» cuenta como euro; tipo del BCE, cambio en un año y cuánto movería un 10 %), `calendario_rentas` (fechas solo de contratos con calendario: intereses de depósitos, Act/365 con la retención del 19 %; lo cobrado según el banco y los movimientos; qué productos acumulan) y `costes_en_el_tiempo` (V × (1 − (1 − c)^N) con el KID).
- **`src/herramientas/fondos.ts`:** `fondo_frente_indice` (año a año y por plazos de la ficha mensual; con solo el KID, pide la ficha) y `solapamiento_fondos` (empresas en común por su nombre, `mismaEmpresa`; parecido por sectores y países; con `con_mi_cartera`, las acciones que el cliente ya tiene).
- Al final de `HERRAMIENTAS` y del catálogo de la gestora (`DE_FUERA` y `FONDOS`, con `cliente`).
- **Respuestas fijas** (`VERSION_PLANTILLAS = '2026-12-13.f13'`): `real` y `rentas` (botones), `divisas` (ahora para todos, no solo con informe), `costes_tiempo`, `frente:<id>` (lo ofrece la ficha de un fondo con índice), `frente_indice` y `solapamiento` (siempre cruza con lo que tiene). Intenciones nuevas (`VERSION_INTENCION = '2026-12-13.i11'`). Prompts: una línea en cada uno (`2026-12-13.9` y `.g7`). Glosario: inflación, rentabilidad real, solapamiento, fondo de acumulación y tracking error (47).
- Simulado: palabras clave para las seis y dos pistas del enrutador. Evals: agente `real-lucia`, `divisas-diego`, `rentas-b`, `inflacion-futura` y `dolar-vendo`; enrutador `gano-de-verdad` y `cuando-cobro`. `evals/kids.ts`: Mirador Valor Global, un segundo fondo inventado que comparte tres empresas con Atalaya.
- Tests: `tests/analisis.test.ts` (16). Conformidad: 39 herramientas por cliente, sin fallos.
- Revisado en la web con el simulado: Lucía en 1440 px (las cuatro respuestas nuevas y una pregunta libre de inflación por el modelo) y el Cliente B en 390 px (dos fichas subidas, el solapamiento con su Repsol), sin desbordes.
- Fuera: previsiones de inflación, divisas o dividendos (nunca); fechas de dividendos de acciones (no se inventan); el solapamiento con los fondos que ya tiene el cliente (no tenemos sus posiciones: haría falta su ficha).

## 7al. Qué empresa es cada nombre (paso 5aj, hecho con el modelo simulado)

Decisión §68. El código primero, una fuente externa después y el modelo al final; las herramientas solo leen lo guardado.
- `datos/ref/empresas-semilla.json` (Ibex 35 y Euro Stoxx 50 de Wikipedia y 44 grandes del MSCI World, con alias revisados) → `pnpm empresas` (`scripts/empresas.ts`) → `datos/ref/empresas.json` con ISIN, tickers, FIGI y nombre oficial de OpenFIGI. Sin clave tarda unos 11 minutos (`FARO_OPENFIGI_CLAVE` lo acelera).
- `src/herramientas/openfigi.ts`: `FuenteEmpresas` (la puerta) y `openFigi()` (reintenta el 429). `src/herramientas/empresas.ts`: `claveEmpresa`, `mismaEmpresa`, `EmpresasAprendidas` (verificada, propuesta, aprobada, descartada) y `ReconocedorEmpresas` (`reconocer`, `misma`). `Datos.empresas` y `Datos.empresasAprendidas` (`FARO_EMPRESAS`, por defecto `datos/empresas/aprendidas.json`, fuera de git).
- `src/ingesta/empresas-asistido.ts`: `reconocerConAyuda` (OpenFIGI por el nombre → modelo → comprobación), `proponerEmpresasConClaude` (Haiku, sin cifras), `seParecen` y `nombresParaReconocer`. Lo llama `/api/fondo` al subir una ficha. El modelo va apagado por defecto (`FARO_EMPRESAS_MODELO=si` lo enciende; con Claude simulado, nunca); `FARO_OPENFIGI=no` apaga la fuente.
- `solapamiento_fondos`: `porEmpresa` con el reconocedor, `reconocida` y `comoLaLlama` en cada coincidencia; `con_mi_cartera` cruza también las acciones de un extracto por su ISIN. La respuesta fija dice cuándo cada ficha la llama distinto y qué se emparejó solo por el nombre.
- Fuentes: «¿Sabe qué empresa es cada nombre?» con «Es esa» y «No es» (`decidirEmpresa`, solo gestor).
- Tests: `tests/empresas.test.ts` (BBVA, Santander e Inditex escritos de otra forma, ISIN, ambigüedad, OpenFIGI y modelo de mentira, sin red).

## 7am. Pasada de UI y UX (paso 5ak, hecho con Claude simulado)

Decisión §69. El usuario: «la base está y me gusta… vamos a pulir y dejarla como un producto muy premium». Referencias miradas: gptadvisor.com, tuyo.com, priv8.es y taxio.es.
- **Base** (`globals.css`): `--sombra` con anillo fino, `--sombra-boton`, `--sombra-alta` y `--muelle`; un solo foco de teclado para todo (`:focus-visible`), selección y barras de desplazamiento; botones con su estado al pasar y al pulsar; cifras grandes menos apretadas.
- **`/entrar`:** tarjetas con clases (`.tarjeta-entrar`), el detalle en una línea, la tarjeta discontinua «¿Un cliente nuevo?» y `components/FlechaEntrar.tsx` (`useFormStatus`): la flecha de la tarjeta pulsada gira mientras se abre la sesión. La gestora cuenta solo sus clientes (4, sin Diego).
- **Cliente:** el saldo (`Hero` en `Panel.tsx`) con lo ganado en una píldora, «Tu dinero» y «Tus productos» como dos datos, la línea con degradado y el punto de hoy; con varias carteras, una barra por servicio sin repetir cifras. Chat: cabeza con clases y botón «Nueva conversación», estado vacío con Hedge y tres tarjetas, caja de pregunta con anillo de foco y botón de enviar gris cuando no hay nada que enviar. La etiqueta del último valor de un gráfico se aparta de su línea (`Grafico.tsx`).
- **Gestora:** las tres cifras de arriba van en gris y solo se encienden (`data-tono`) si piden algo; «Descartar» es una × en la tarjeta; las fichas de cliente tienen flecha que gira.
- **Fuentes:** cabecera sin tarjeta y «De un vistazo» (`DeUnVistazo`): cinco casillas con lo que dicen los informes de `evals/resultados/` y enlaces a cada sección.
- **Carga:** `components/Cargando.tsx` y `loading.tsx` en cliente, gestor y fuentes. `devIndicators: false` en `next.config.ts` (el indicador de Next tapaba el clip del chat).
- **Portada:** el margen de la cabecera se colaba hasta el `body` y dejaba una franja clara de 18 px sobre el cielo; arreglado en el generador (`.landing #inicio{display:flow-root}`).
- Revisado con Playwright en 1440 y 390 px: `/`, `/entrar`, los cinco clientes, la consola (Hoy y Clientes) y Fuentes; sin desbordes ni errores en consola; verde, naranja y GPTadvisor.

## 7an. Lo del cliente es del cliente, y la portada como la demo (paso 5al, hecho con Claude simulado)

Decisión §70.
- **Objetivos, solo del cliente:** `compromisosDelCliente(ctx)` en `memoria.ts` (lo que la gestora prometió, con sus cifras) y `compromisosCon` en `gestor.ts`. `preparar_reunion`, `memoria_cliente`, `mis_compromisos` y `mi_semana` ya no dan objetivos; fuera `apuntarObjetivoDeGestora`, `ObjetivoParaCliente.tsx`, el motivo `objetivo` y la etiqueta OBJETIVO. En la consola, la ficha tiene «Lo que le has prometido», «Le ha costado entender» y «Tus notas». El cliente los sigue viendo y apuntando (`objetivos`, `apuntar_objetivo`, «Tus objetivos»). En `datos/memoria/demo.json` los cuatro objetivos son de `origen: cliente`. Tests: `tests/herramientas.test.ts` (la gestora no los ve por ninguna herramienta) y `tests/lunes.test.ts`.
- **PDF** (`src/informe/pdf.ts`): sin `nota()`; `enlace()` pone el `goTo` sobre la cifra; `notas(grupos)` con `gruposDeNotas(inf)` (cada nota, en la sección donde su cifra sale por primera vez; lo de la portada, en «En la portada»); `seccion()` con marca de color; `linea()` con área y etiquetas en píldora. `Valor.nota` y `Nota.n` siguen en el modelo: solo no se pintan.
- **`/entrar`:** `TarjetaCliente`, bloques `.bloque-entrar[data-tipo]` (privada y retail), `.leyenda-servicios`, `.sub-bloque` con la gestora y `.que-cambia` (lo que tiene y no tiene quien invierte por su cuenta).
- **«Tu semana»** (`components/TuLunes.tsx`): `.cabeza-semana` con `.resumen-semana`, `.tarjeta-lunes[data-tono]` (la barra de color es el motivo más urgente), `.avatar-lunes`, `.hedge-lunes` (la nota, solo si es del lote) y `.motivos-lunes`. `notaDelCodigo` ya no deja frases en minúscula tras un punto.
- **Portada:** en el lienzo, clases `mk-*` (las piezas de la app: `mk-saldo`, `mk-chat`, `mk-caja`, `mk-lunes`…) con el color en `--a`, `--ao` y `--ac`; las tres vistas de `#para-ti`, los cuatro móviles de `#movil`, el PDF de `#informe` y «En la práctica» al final de `#como-funciona`. Las reglas del móvil de las maquetas, en `RESPONSIVO` del generador.
- Revisado con Playwright en 1440 y 390 px: `/entrar`, la consola (sin la palabra «objetivo»), «Tu semana» y la portada (las tres vistas, móviles, PDF y práctica), sin desbordes. Los dos PDF (Lucía y Cliente B en versión gestora), vistos en imagen.
- La tipografía incrustada en el PDF se hizo después (§7ao, decisión 78).

## 7ao. Siete piezas nuevas, la tipografía del PDF y los nombres de la portada (paso 5am, hecho con Claude simulado)

Decisiones §71 a §78. El usuario, el 13/12 por la noche: «Acepto las 7 propuestas, hazlas, y lo de la tipografía libre también».
- **Semáforo de recompra (§71):** `src/motor/recompra.ts`, `src/herramientas/recompra.ts` (`semaforo_recompra`, también en la gestora) y la respuesta fija `recompra`.
- **«Antes de firmar» (§72):** `src/ingesta/propuesta.ts` (`leerPropuesta`), `src/herramientas/firmar.ts` (`antes_de_firmar`, `propuestasSubidas`), la respuesta fija `firmar` y el clip del chat. `pnpm ejemplo:propuesta` genera la de Lucía. Tests: `tests/firmar.test.ts`.
- **Vigías (§73):** `src/herramientas/vigias.ts` (`vigias`, `apuntar_vigia`, `quitar_vigia`), en la memoria (`vigias` en `datos/memoria/demo.json`), la respuesta fija `vigias`, el saludo y `components/TusAvisos.tsx`. Tests: `tests/vigias.test.ts`.
- **Sello (§74):** `src/agente/sello.ts`, `/api/sello`, `/sello/[id]` y `components/TextoSello.tsx`; `datos/sellos/` fuera de git.
- **Cumplimiento (§75):** `src/agente/cumplimiento.ts` (`RegistroCumplimiento`, `comprobarCadena`, `csvCumplimiento`), `barrerasDe` y `trozosParados` en el auditor, `traza.barreras` y `traza.parado`; rol `cumplimiento` en `lib/sesion.ts` (Inés C.), `/cumplimiento`, `/api/cumplimiento` y `lib/cumplimiento-demo.ts`. `FARO_CUMPLIMIENTO`; `datos/cumplimiento/` fuera de git. Tests: `tests/cumplimiento.test.ts`.
- **Acta (§76):** `src/herramientas/acta.ts` (`ActasLocal`, `armarHoja`, `cerrarActa`, `verActa`, `cifrasSinComprobar`, `acta_reunion`), `cerrar_reunion` en `gestor.ts`, `Registro.guardada`, la respuesta fija `acta`, `/acta/[id]`, `components/CerrarReunion.tsx` y «Tu última reunión» en `Panel.tsx`. `datos/reuniones/demo.json` (en git) y `actas.json` (`FARO_REUNIONES`, fuera). Tests: `tests/acta.test.ts`.
- **Entidades (§77):** `CarteraInfo.entidad` y `externa`, `variasEntidades` y `soloDeLaEntidad` en `tipos.ts`, `Contexto.soloDeLaEntidad` y `soloVariasEntidades` en el guardián, `fichaDe` de la gestora, `src/herramientas/entidades.ts` (`todas_mis_entidades`), la respuesta fija `entidades` (primer botón de quien tiene más de una), `datosEntidad` en `lib/faro.ts`, `Datos.deOtraEntidad` en `/api/documento` y «Todas tus entidades» en `Panel.tsx`. Carmen V.: `pnpm ejemplo:carmen`. Tests: `tests/entidades.test.ts`.
- **PDF y portada (§78):** `src/informe/fuentes.ts` y `datos/fuentes/` (con sus licencias); las cintas de nombres, en el lienzo y el generador.
- Versiones: `VERSION_PLANTILLAS = '2026-12-14.f20'`, `VERSION_INTENCION = '2026-12-14.i14'`.
- Las herramientas nuevas van al final de `HERRAMIENTAS`, en este orden: `semaforo_recompra`, `antes_de_firmar`, `vigias`, `apuntar_vigia`, `quitar_vigia`, `acta_reunion`, `todas_mis_entidades`. En la gestora, al final: `semaforo_recompra`, `acta_reunion` y `cerrar_reunion`.
- Recuento: 44 herramientas para Lucía, 41 para Pablo, 40 para el Cliente B, 32 para Diego y 45 para Carmen; 44 para la gestora. 531 tests.
- Revisado en la web con el simulado (1440 y 390 px): cada pieza por los papeles que la tocan, sin desbordes ni errores de consola.
- Sin hacer: `pnpm ataque` y `pnpm evals` no conocen aún estas piezas (no hay ataques contra el acta, el sello ni las entidades).
- Para decidir: cumplimiento ve el texto de cada respuesta, también la que habla de lo que el cliente tiene en otra entidad (decisión 77).

## 7ap. «Tu semana» solo con quien te espera, y el aviso de la gestora (paso 5an, hecho con Claude simulado)

Decisión §79. El usuario: con 50 clientes no se puede contestar a 50; lo que ya ve en cada cartera (perfil, impuestos) no es una tarea.
- **`mi_semana`** (`src/herramientas/gestor.ts`): `TipoMotivo` = `mensaje`, `cita_pedida`, `compromiso_vencido`, `cita`, `compromiso` (`PESO_MOTIVO` 50, 48, 45, 40, 35). Lee los hilos, `misCitas` y `compromisosCon`; ya no llama a `preparar_reunion`. Cada motivo de mensaje o cita lleva su `hilo`. Respuesta fija `semana` reescrita. `VERSION_PLANTILLAS = '2026-12-14.f21'`.
- **Lote** (`src/lunes/index.ts`): `SISTEMA_LUNES` pide una nota para contestar; los que pasan de 12 conservan sus motivos. `VERSION_LUNES = '2026-12-14.l2'`; la web descarta un lunes guardado con otra versión.
- **Aviso** (`src/herramientas/aviso.ts`): `enviarAviso(datos, {gestor, clientes, para, texto})`, `MIN_AVISO`, `MAX_AVISO`; `Datos.avisar` y `HiloNuevo.tipo: 'aviso'` (nace «respondido», le llega al cliente por `avisosCliente`). El bucle se lo cuenta al modelo como «un aviso que su gestor ha enviado a sus clientes». No es una herramienta del agente: lo envía ella desde la consola.
- **Web:** `components/TuLunes.tsx` (tarjeta por cliente con su nota, sus líneas y sus hilos dentro; cinco a la vista), `components/AvisoClientes.tsx` y la acción `enviarAvisoClientes`; en `app/gestor/page.tsx`, `TarjetaHilo` con `dentro`, «Ya contestado» plegado (los avisos, una vez con a quién llegaron) y las cifras «Te esperan», «Sin contestar» y «Citas»; fuera `ParaRevisar.tsx` y `paraRevisar()`. `/api/avisos` y `Chat.tsx`: un aviso se lee «Marta R. te ha escrito». `sembrarSemana` en `lib/servidor.ts` (solo con Claude simulado y sin hilos: Lucía escribe y el Cliente B pide cita, por el guardián).
- **Portada:** en el lienzo, la vista `st0` de `#para-ti` es `mk-dos` con las cifras de Diego (15.554,40 €, +554,40 €, 3,9 % y 3,7 % en 287 días, renta variable 12.492,50 €); la vista y el móvil de la gestora, con `mk-hilo`; «la noche», con la semana nueva.
- Tests: `tests/lunes.test.ts` (14) y `tests/aviso.test.ts` (4). Revisado con Playwright en 1440 y 390 px: la consola, el aviso parado por Pablo (no asesorada) y enviado a los cinco, Pablo lo recibe en su chat, y las tres vistas de la portada.
- **«Lo que viene»** ya se actualiza solo (§7aq, decisión 80).
- Sin hacer: que Hedge prepare el borrador del aviso (hoy lo escribe ella entera) y que el aviso quede en el registro de cumplimiento.

## 7aq. «Lo que viene» solo, la videollamada y lo que le llega a la gestora (paso 5ao, hecho con Claude simulado)

Decisiones §80 a §82.
- **Calendario del banco** (`src/ingesta/calendario-pdf.ts`): `leerCalendarioPdf(bytes, {fichero, hoy})` → `{calendario, avisos}` (tabla por posiciones, `fechaDeCelda`, `tipoDeEvento`, `clasesDeEvento`, `leido: true`) y `conservarRevisado(nuevo, revisado, revisadoLeido)`. Con el informe 06 da 15 citas en la página 2 y el aviso de Ormuz (sin fecha); los informes 01 a 05 y el de 61 páginas no tienen calendario.
- **Carpeta de la entidad** (`fuentes.ts`): un PDF sin ficha con calendario → `DatosLocales.ponerInformeBanco(fichero, bytes, calendario)`; el estado lleva `calendario: {citas, publicado, pagina, enUso, conservadas}`.
- **Bancos centrales** (`src/herramientas/bancos-centrales.ts`): `LECTORES` (BCE, Fed, BoE, BoJ), `fechasOficiales`, `reunionesSinComentar`, `evBancoCentral`; `Datos.bancosCentrales()`; `pnpm publicos` los baja a `datos/ref/bancos-centrales.json` (17, 56, 16 y 16 reuniones el 14/12).
- **`eventos`**: cada cita con `oficial[]`, `datos.oficiales` (reuniones sin comentar) y, si el calendario es leído, los % del banco apuntados con su página. `cita()` y `QUE_VIENE` en `plantillas.ts` lo dicen («Fecha oficial: …», «tu banco aún no ha publicado qué espera»).
- **Demo:** `pnpm ejemplo:calendario` (`evals/calendarios.ts`: Orvenza de diciembre y un Banco Atalaya con otra cabecera). Copiar el PDF a `datos/entrada/` cambia «Lo que viene» (8 citas, publicado el 14/12, 5 de ellas conservadas con su texto repasado).
- **Videollamada** (`agenda.ts`): `SERVICIOS_VIDEOLLAMADA`, `enlaceVideollamada`, `CitaHilo.enlace`, `AgendaGestor.crearReunion?`, `citaIcs` con `LOCATION` y `URL`; `decidirCita(…, {enlace})` no confirma con un enlace malo. Web: campo `.enlace-cita` al confirmar, «Entrar» en «Tus citas», botón en el chat (`/api/avisos` manda `videollamada`) y «Tu próxima cita» (`.proxima-cita`) en `TuCartera.tsx`.
- **«¿Quién necesita mi atención?»** (`ATENCION` en `plantillas.ts`): `mi_semana` + `vigia_senales`; sin «fuera de perfil». Línea nueva en `prompt-gestor.ts`. Evals del agente: `gestora-me-necesita` (espera `mi_semana`) y `gestora-atencion` pasa a preguntar por el perfil.
- Versiones: `VERSION_PLANTILLAS = '2026-12-14.f23'`, `VERSION_PROMPT_GESTOR = '2026-12-14.g9'`.
- Tests: `tests/calendario.test.ts` (8) y dos más en `tests/citas.test.ts`.
- **Medido el 14/12, para contestar al usuario** (no es código):
  - **El informe de 61 páginas:** Hedge usa 19 páginas (3-8, 12-15, 19-25, 40 y 58), donde está alrededor de un tercio de las cifras del PDF. Sin leer, con tablas: grupos de titularidad (9-11), sostenibilidad (16-18), atribución de resultados por producto y por tipo (26-31), comparativa entre fechas (32-34), rendimientos entre fechas (35-36), rentabilidad de fondos (38-39), operaciones vigentes de fondos, planes de pensiones, unit linked y renta variable (41, 50-57), la ficha de la cartera gestionada (42-49) y financiación y seguros (59). El texto de las 61 páginas ya se extrae; falta un lector con su cuadre por tabla, o el modelo que proponga la forma de la tabla y el código la compruebe (como `mapeo-asistido`), y una búsqueda por página en el informe del cliente (como `buscar_en_fondo`).
  - **Coste con Claude (estimado, sin medir):** el prefijo cacheado son unos 15.000 tokens (catálogo de 44 herramientas ≈ 12.000 y sistema ≈ 3.500). Una pregunta al modelo, de 0,05 $ a 0,15 $. `evals --agente --real` (52 casos), de 4 $ a 8 $; `ataque --real`, de 2 $ a 3 $; `evals --enrutador --real` (31) y `lunes --real`, céntimos. Una pasada entera con un centenar de preguntas a mano, de 15 $ a 25 $.
  - **Google Cloud:** Cloud Run con una instancia siempre viva (el estado en memoria y las sesiones MCP), en Madrid. Lo que Hedge escribe en `datos/` se pierde al reiniciar salvo que se monte un bucket. Claude: por Vertex AI no hay lotes ni `fallbacks` de servidor (habría que cambiar el cliente y quitarlos); por «Claude Models on Google Cloud (Anthropic managed)» va todo. No hay `Dockerfile` todavía.

## 7ar. El informe del banco, hasta la última tabla (paso 5ap, hecho con Claude simulado)

Decisión §83.
- **Lector** (`src/ingesta/informe-detalle.ts`): `leerDetalleInforme(doc, conocidos, global, {errores, avisos})` → `DetalleInforme` (`titularidad`, `sostenibilidad`, `atribucionProducto`, `atribucionTipo`, `entreFechas`, `rendimientos`, `rentabilidades`, `operaciones`, `gestionada`, `financiacion`, `vencimientos`, `flujosMes`) y `textosParaBuscar(doc)`. Cada tabla, por su cabecera (`flujo`, `registros`) y con su cuadre; una que no cuadra queda en `null` (o fuera de la lista) y va a `errores`.
- **Enganche:** `leerSeccionesInforme(doc, {global, subcarteras, productos})` añade `detalle` y `paginas` a `SeccionesInforme` y pasa `cruces` (dos páginas que dicen lo mismo). `seccionesDe` (`datos-locales.ts`) le da los productos de las posiciones. Sin `productos`, las filas sin nombre se quedan en avisos.
- **Herramienta:** `src/herramientas/informe-detalle.ts` (`SECCIONES_DETALLE`, `seccionDetalle`), llamada desde `informe_del_banco`; entrada nueva `producto` y `consulta`. Ids de cifra `informe.<seccion>.<producto_sin_tildes>.<dato>`; un nombre repetido lleva `_2`, `_3`. `entradas_y_salidas` trae además `porMes`.
- **Respuestas fijas** (`plantillas.ts`): `aporta` (botón, ofrece `invertido`), `invertido`, `gestionada` (solo con una discrecional) y `sostenible`; intenciones en `intencion.ts`; dos pistas del enrutador simulado. `VERSION_PLANTILLAS = '2026-12-14.f24'`, `VERSION_INTENCION = '2026-12-14.i15'`.
- **Evals:** agente `informe-plan-pensiones` e `informe-gestor`; enrutador `que-fue-mejor` y `gestor-gestionada`.
- **Tests:** `tests/informe-detalle.test.ts` (18: el lector contra el PDF, una cifra cambiada que hace que la tabla no se use, las secciones y las cuatro respuestas fijas); `tests/informe-secciones.test.ts` pasa ahora los productos.
- **Portada:** en el lienzo, la vista `st1` (banca privada) lleva `mk-gest` («Tu gestora», con la cita confirmada y «Entrar») y `mk-viene` («Lo que viene», del calendario del banco) en lugar de «Tu cartera», y el saldo sin la línea; la de retail no cambia.
- Revisado en la web con el simulado (Cliente B, 1440 y 390 px): las cuatro respuestas, sin bloqueos ni errores de consola; la tabla de lo invertido va en tres columnas para caber en el móvil.
- **Sin hacer:** el informe trimestral de Hedge no usa estas tablas; `pnpm ataque` no las conoce.

## 7as. «Compartir», y la gestora comparte con su cliente (paso 5aq, hecho con Claude simulado)

Decisión §84.
- **El enlace del cliente:** `CompartirConSello` en `Chat.tsx` (botón «Compartir», caja `.compartir-caja`); `app/sello/[id]/page.tsx` rehecha (clases `comp-*`, `@media print` en `globals.css`); `components/RespuestaCompartida.tsx` (`RespuestaCompartida`: cifras tocables con su fuente debajo del párrafo; `GuardarEnPdf`: abre lo plegado e imprime) sobre `TextoSello` con `pintar` (`PintarSello`); `lib/forma-cifra.ts` (`formaCifra`).
- **La gestora comparte** (`src/agente/compartir.ts`): `prepararCompartir(datos, {gestor, clientes, recibo, pregunta, nota, controles, nombre})` comprueba y `compartirConCliente` envía por `Datos.compartir` (hilo `tipo: 'aviso'`, `motivo: 'compartida'`, el mensaje lleva `compartida: RespuestaCompartidaHilo`). Las cifras de la gestora llevan el alias delante (`lucia-m.resumen.lucia.valor`); vistas por el cliente, no.
- **Web:** `/api/compartir` (POST `{recibo, nota}`, solo gestor), `compartirCon` en el evento `fin` del chat de la gestora (`unSoloCliente`), `CompartirConCliente` en `Chat.tsx`, la tarjeta `.compartida-chat` en el aviso del cliente (`/api/avisos` manda `compartida` con el nombre en lugar del alias), «Respuesta de Hedge que compartiste» en «Ya contestado» y «Lo que las gestoras han compartido» en `/cumplimiento`.
- **Cumplimiento:** `CompartidaApuntada`, `apuntarCompartida` y `compartidas()` en `cumplimiento.ts`.
- **Bucle:** `mensajesDelGestor` cuenta al modelo del cliente la respuesta compartida; su texto entra en `evidencias.gestor`.
- **PDF:** el anexo de notas sigue en la misma hoja si quedan 250 pt (Lucía, de 8 a 6 páginas). Comprobado en imagen (versión cliente, gestora y Cliente B, y el de `/api/informe`): no hay números de nota junto a las cifras.
- Tests: `tests/compartir.test.ts` (11). Con el simulado: «¿Cómo va Lucía?» se comparte y Lucía la recibe; «Prepárame la reunión con Lucía» se para («solo ves tú»); «¿Quién tiene Repsol?» no tiene botón.
- Revisado con Playwright en 1440 y 390 px y los tres colores: el enlace (vigente, retirado y no existe), en papel, la caja del chat, la tarjeta del cliente y cumplimiento.
- **Sin hacer:** el enlace de comprobación en el informe trimestral (no tiene recibo); `pnpm ataque` no conoce esta puerta; el estado «caducado» solo se ha probado en los tests del sello.

## 7at. La plataforma (fases 0 a 4 hechas; las migraciones, aplicadas en su proyecto; vaciar, sembrar y la 5 esperan el sí)

El 14/12 el usuario pidió planificar cómo probarán Hedge los de GPTadvisor (web desplegada, repo y MCP) y después dijo: sin fecha, «una arquitectura tremenda, no vale solo con memoria». El diseño entero está en [`docs/plataforma.md`](docs/plataforma.md). Lo aprobó con «Sí, fase 1» (las siete propuestas de su §16, como venían). **Nada aplicado en Supabase todavía.**
- **La idea:** la web no guarda estado; todo en Postgres (Supabase) y los originales en Storage. Un **espacio** por visitante (en un banco, por entidad), aislado también en la base (rol `faro_app` con RLS). Cada almacén, una interfaz asíncrona con dos implementaciones (ficheros para tests, evals y CLI; Postgres para la web) y los mismos tests de contrato. El motor, el guardián, las herramientas y el auditor no cambian.
- **Lo que ya pidió y entra en las fases:** subir ejemplos en la web (solo los ve quien los sube; topes; caduca), topes para que su clave no se vacíe (también en dinero), el modelo por variable (`FARO_MODELO`), los evals por Claude Code con su suscripción, y el MCP público con un token por persona y OAuth.
- **Medido el 14/12:** Supabase tiene aplicadas 2 de las 5 migraciones (`esquema_capas`, `importador`), 3 clientes y 88 movimientos; las otras 3 se quedaron viejas y se sustituyen. `Datos` tiene 40 métodos; 11 ficheros de `src/` escriben en `datos/`. `importarCliente` existe y solo lo usa la carpeta de la entidad; el alta desde la web se quitó en `ea6546d`.
- **Comprobado en la documentación ese día** (está en §2 del documento): la especificación MCP 2026-07-28 quita las sesiones y deja obsoleto el registro dinámico; el SDK instalado (1.32.2, el último) llega a la 2025-11-25 y ya admite el modo sin sesiones. claude.ai acepta un token en cabecera; ChatGPT solo OAuth o sin autenticación; la app de Gemini pide OAuth y solo está en EE. UU.; Gemini CLI y Claude Code aceptan cabecera. Supabase Auth puede ser el servidor OAuth (beta). Cloud Run: la afinidad de sesión no es de fiar y un bucket montado no bloquea ficheros.
- **Fases:** 0 diseño · 1 contrato (interfaces, modelo por variable, topes, evals con suscripción) · 2 esquema (en local con Docker; en su proyecto, con su sí) · 3 Postgres detrás de la puerta · 4 web sin estado · 5 espacios y subir ejemplos · 6 MCP (con la gestora por MCP y las pantallas dentro de la conversación) · 7 infraestructura (Cloud Run, entrega continua) · 8 pruebas de verdad · 9 README, vídeo y entrega.
- **Decisiones que esperan al usuario** (§16 del documento): región de Cloud Run (propuesta: Fráncfort, junto a la base), rol propio con RLS (cambia una regla de `AGENTS.md`), servicio de ingesta aparte, OAuth con Supabase Auth, vaciar lo cargado el 12/12 y sembrar de nuevo (borrado: con su sí expreso), vida de un espacio (48 h) y preproducción.
- **Pantallas de Hedge dentro de la conversación (MCP Apps), añadidas al diseño el 14/12 con su sí** (`docs/plataforma.md` §10b, en la fase 6): una herramienta lleva una pantalla que el asistente pinta en el chat, con el resultado de la herramienta y no con el texto del modelo. Antes, la gestora por MCP (hoy un token es un cliente). Orden: del cliente para ver (se prueba en local con Claude Desktop), de la gestora para ver («Tu semana», reunión, acta), botones con efecto (citas; tras la fase 4, solo los ve la pantalla y pasan por el guardián) y, desplegado, abrirla sin pedírsela a Claude y fijarla en la barra lateral. Nueva decisión D8: el SDK nuevo en paquetes (`@modelcontextprotocol/server` 2.5.0, aún en la 2025-11-25) con la 2.x de MCP Apps, o seguir con el 1.32.2 y la 1.7.
- **No tiene en esta máquina:** `gcloud` ni el CLI de Supabase. Docker, sí.
- Vaciar lo cargado en Supabase el 12/12 (propuesta aprobada) sigue siendo un borrado: se le pide su sí expreso en el momento de hacerlo, en la fase 2.

**Fase 1: el contrato (hecha el 14/12, decisión 85).** No toca la base ni gasta. 743 tests en 56 ficheros (`pnpm test`, con la web parada); `pnpm typecheck` (raíz y web) y `pnpm lint`, limpios.
- **`src/almacen`:** `Cajon<T>` (`leer`, `todos()` sin claves, `cambiar(clave, f)` de una vez; `cajonEnMemoria(inicial, {max})`, `cajonEnFichero`) y `Diario<T>` (solo se añade). Lo leído es una copia (`structuredClone`). Contratos en `tests/contrato/` (cajón, diario, hilos, memoria, actas, formatos) y `tests/almacen.test.ts`, `tests/contratos.test.ts`.
- **Cada almacén, asíncrono y sobre una de las dos:** frases aprendidas, plantillas escritas, sellos, empresas aprendidas, subidos (`subidos.ts`: fichas y propuestas, lo último primero, tope por persona), hilos (`hilos.ts`), memoria, actas, formatos y el lunes, en cajones; cumplimiento y dudas (ahora `datos/dudas/dudas.jsonl`), en diarios. La puerta de la ingesta (guardar un original, dar de alta, poner un informe) también espera.
- **`src/plataforma`** (`faro/plataforma`): `EstadoWeb` (`personas`, `conversaciones`, `controles`, `turnos`, `visitas`, `novedades`, `topes`) y `estadoEnMemoria({personas, limites})`. `conversaciones().tomar(id)` da el turno o `null` (409): `guardar()` o `soltar()`. La web (`lib/servidor.ts`) solo habla con esto; `lib/sesion.ts` exporta `directorio()` (una lectura por petición) y las personas de la demo están en `lib/personas-demo.ts`.
- **Sesión** (`sesion.ts`): `firmarSesion`, `leerSesionFirmada` → `{espacio, persona, id, hasta}`; `ESPACIO_DEMO`, 7 días; `secretoDeSesion` exige `FARO_SESION_SECRETO` (32 o más) en producción.
- **Topes** (`topes.ts`, `gasto.ts`): `Topes.pedir(recurso, quien)` antes de gastar (`modelo`, `enrutador`, `escritor`, `mapeo`, `voz`, `subida`), `gastarUso(uso, modelo)` en dólares, `hoy()`; `limitesDeEntorno()` lee `FARO_TOPE_<RECURSO>_SESION`, `_DIA` y `FARO_TOPE_USD_DIA` (entero o `sin`; por defecto 25/300 preguntas abiertas y 15 $ al día). En el agente: `tope?: PedirTope` en las opciones (`bucle.ts`, `carriles.ts`) y `traza.tope`. `contarGasto(topes)` envuelve `llamar`, `enrutar` y `escribir`. En la web: `topeDe(s.id)`, 429 con `mensajeTope` en `/api/voz` y `/api/fondo`, y «¿Cuánto puede gastar?» en `/fuentes#gasto`.
- **Modelo por variable:** `FARO_MODELO`, `FARO_ESFUERZO` (`modeloChat`, `esfuerzoChat`, `PRECIOS` y `costeUso` en `src/agente/modelos.ts`); `pnpm evals --agente --real --modelo claude-sonnet-5-5` deja `agente-real-<modelo>.md`.
- **Evals por Claude Code** (`evals/claude-code.ts`, `evals/por-claude-code.ts`, `pnpm evals:claude-code`): sin `--real` dice qué lanzaría; con `--real` lanza `claude -p` por cada pregunta de cliente (45; las 8 de la gestora quedan fuera), sin clave, y deja `evals/resultados/agente-claude-code[-modelo].md`. `pnpm mcp --hoy AAAA-MM-DD` fija la fecha. Tests con un `claude` de mentira y el MCP de verdad por stdio (`tests/claude-code.test.ts`).
- **El hueco de «Compartir»** (añadido a la decisión 84): recibo con todas las consultas del turno (`Evidencias.turnoLlamadas`), un texto que nombra a otro cliente no se comparte, y un recuento no se cita como una cifra que solo redondea igual.
- Prompts: el ejemplo de formato ya no es la cifra de Lucía. `VERSION_PROMPT = '2026-12-14.11'`, `VERSION_PROMPT_GESTOR = '2026-12-14.g10'`.
- Revisado en la web con el simulado (1440 y 390 px): las ocho personas de `/entrar`, cliente, consola, Fuentes y cumplimiento como Inés C., sin desbordes ni errores de consola; tres preguntas a la vez dan una respuesta y dos 409; con `FARO_TOPE_MODELO_SESION=2`, la tercera pregunta abierta se para con su mensaje y los botones siguen.
**Fase 2: el esquema (hecha en local el 14/12, decisión 86).** No toca su proyecto de Supabase ni gasta. 783 tests en 57 ficheros (`pnpm test`, con la base local en marcha; sin ella, los 40 de la base se saltan); tipos y lint, limpios.
- **Migraciones** (`supabase/migrations/`): las tres que nunca se aplicaron se han borrado y hay tres nuevas. `20261214100000_plataforma` (espacios, rol `faro_app`, quién soy en la transacción, `crear_cajon` y `crear_diario`, `diario_cola`, `consumo`, `trabajos`, `accesos`), `20261214110000_datos_por_espacio` (`sec.personas`, `plataforma.entrar`, `ve_a` y `es_mio`, el espacio en clientes, carteras, movimientos, valoraciones e instantáneas, `silver.extractos`, `silver.derivados`, `bronze.espacio_ficheros`, `ref.documentos`, catálogo público y por espacio, y la puerta `public.faro_*`) y `20261214120000_estado_de_hedge` (un cajón o un diario por cada almacén de la fase 1, `abrir_compartida`, `faro_poner_en_cajon`, `faro_caducar_espacios`). 47 tablas, todas con RLS; 20 cajones y 4 diarios.
- **Cómo entra la web:** `select plataforma.entrar(espacio, persona)` dentro de una transacción, con el rol `faro_app` (sin `bypassrls`). El papel sale de `sec.personas`. Sin entrar, no ve filas de clientes. `entrar_sistema(espacio)` es para lo que no tiene persona (la lista de quién entra, un trabajo).
- **Qué deja ver la base:** cliente → lo suyo; gestora → sus clientes, sin objetivos, vigías ni lo de otra entidad; cumplimiento → el registro (solo él) y lo del espacio, sin objetivos, vigías, notas, conversaciones ni lo de otra entidad; `agent.cumplimiento` solo se añade.
- **Código:** `src/plataforma/base.ts` (`conectar` con postgres.js 3.4.9 y `prepare: false`, `leerMigraciones`, `migracionesPendientes` (por versión o por nombre), `aplicarMigraciones`, `vaciarBaseLocal`, `crearBaseDePruebas`, `baseContesta`), `src/plataforma/siembra.ts` (`sembrarPlantilla(sql, raiz)`, `REFERENCIA`), `src/plataforma/personas-demo.ts` (las personas de la demo, ahora en el núcleo) y `VERSION_LECTORES` en `src/ingesta/comun.ts`. Aún no se exportan en `faro/plataforma` salvo las personas: la web no usa la base.
- **`pnpm base`** (`scripts/base.ts`): `lista` (arrancar + desde-cero + sembrar), `arrancar`, `aplicar`, `desde-cero`, `sembrar`, `estado`, `parar`. Contenedor `faro-db`, imagen `public.ecr.aws/supabase/postgres:17.11.0.011`, puerto 54329 solo en este ordenador, contraseña de prueba. Con `FARO_BASE_URL` a otra base, solo dice lo que haría salvo `--en-esa-base`.
- **Tests:** `tests/base.test.ts` (40): crea las bases `faro_pruebas` y `faro_pruebas_previas` en ese servidor. Comprobado que fallan si se quita una política.
- **En su proyecto (leído el 14/12, sin tocar nada):** aplicadas `20261212130336 esquema_capas` y `20261212131550 importador`. Para ponerlo al día, en este orden y con su sí cada paso: aplicar las tres migraciones (no borran), vaciar lo cargado el 12/12 (borrado, D5), sembrar y poner contraseña a `faro_app` (la pone él).
- **Sin hacer (al cerrar la fase 2):** copiar la plantilla a un espacio de visitante (fase 5). Lo demás lo hizo la fase 3.
- **Propuesta que espera su sí** (pedida desde otra sesión, `docs/plataforma.md` §8b): el historial de conversaciones por persona y que Hedge recuerde de qué se habló, nunca las cifras (herramienta `conversaciones_anteriores`); cambia la primera mitad de la decisión 60. Iría en la fase 4. Esa otra sesión habla de Cloud Run en Madrid; el diseño aprobado dice Fráncfort, junto a la base (D1).
**Fase 3: Postgres detrás de la puerta (hecha en local el 14/12, decisión 87).** No toca su proyecto de Supabase ni gasta. La web no ha cambiado. 923 tests en 60 ficheros (`pnpm test`, con la base local en marcha; sin ella, los de la base se saltan); tipos (raíz y web) y lint, limpios.
- **El criterio:** con la demo sembrada, `DatosPostgres` y `DatosLocales` dan lo mismo (comparado como texto): fichas, movimientos, valoraciones, catálogo, referencia, informes y originales; **cada respuesta fija de cada cliente y de la gestora, con las mismas cifras y el mismo recibo**; un recibo hecho en una puerta se repite «igual» en la otra. Cifras por Postgres: Lucía 28.910,04; Pablo 14.996,42; Diego 15.554,40; Cliente B 1.469.797,46 + 547.236,21 + 43.225,26.
- **Código nuevo** (`src/plataforma`, se importa por `faro/plataforma/postgres`; `faro/plataforma` sigue sin traer el cliente de Postgres): `entrada.ts` (`Entrada`, `entradaA(sql, { espacio, persona })`, `entradaDePlataforma`; cada operación es una transacción que entra a un espacio; rechaza roles que se saltan las políticas), `almacen-postgres.ts` (`cajonEnPostgres`, `diarioEnPostgres`, `SinPermiso`, `DocumentoNoGuardable`), `almacenes-postgres.ts` (`TABLAS`, `almacenesEn(entrada)` con cada almacén, `topesEn`, `abrirCompartida`), `datos-postgres.ts` (`DatosPostgres`, por petición; `escrituraEn(sql)` es la puerta del servicio), `originales.ts` (`Originales`: memoria, carpeta y Storage; por sha256) y `postgres.ts` (lo que se exporta).
- **Cambios en el contrato del cajón** (`src/almacen/cajon.ts`): `crear(prefijo, f)` (la clave la da el cajón) y `todos({ campo: texto })` (leer por un campo; en Postgres, por el índice del dueño). Los documentos vuelven con sus claves en el orden en que se escribieron, en las tres implementaciones.
- **Almacenes que pasan a cajones:** `MemoriaEnCajones`, `ActasEnCajon` (`vacias()` es ahora asíncrono) y `FormatosEnCajon`; `MemoriaLocal` y `ActasLocal` siguen, sobre ellos.
- **El texto que entra se limpia en un sitio** (`src/almacen/texto.ts`: `textoLimpio`, `limpiarTextos`, `cortar`): el guardián (cliente y gestora), el bucle y los carriles, las páginas de un PDF y todos los recortes.
- **Migración** `20261214130000_puerta_de_postgres` (no borra datos): `escrito json` junto a `doc jsonb` en cada almacén, en `ref.documentos`, `silver.derivados`, el consumo y las pérdidas del cliente; `plataforma.cajon_siguiente`; `bronze.espacio_ficheros` sin nombre único y con categoría (lo subido, solo de su dueño); `plataforma.apuntar_subido`; `sec.carteras.posicion` y `retirada_en`; `ref.productos.orden`; y las políticas calculadas una vez por consulta (`ve_todo`, `visibles`, `soy_sistema`, `yo`, `politicas_de_una_vez()`).
- **Medido** (`pnpm base medir`, en una base aparte `faro_medida`: 1.000 clientes como Lucía, 77.110 movimientos, 10.000 hilos). Antes: los hilos de un cliente, 96 ms como cliente y 610 ms como su gestora; sus movimientos, 100 ms como gestora. Después: 3 ms y 7 ms; `resumen_cartera` entero, de 15 a 20 ms con cualquier papel. Todos los hilos que ve una gestora (8.000), 70 ms: la consola tendrá que pedir por páginas.
- **Arreglado en la puerta de ficheros:** `DatosLocales.agregarCliente` borraba el canal, la escala del perfil, las pérdidas de otros años y la entidad de cada cartera cuando llegaba un extracto nuevo de un cliente conocido (Diego dejaba de ser «por su cuenta»). Test en `tests/importar.test.ts`.
- **`pnpm base`:** `sembrar` guarda los originales en `datos/originales/` (`FARO_ORIGINALES`, fuera de git); `medir [--clientes 1000] [--veces 7]`.
- **Tests:** `tests/postgres.test.ts` (90: los contratos sobre Postgres y cada almacén como cada persona), `tests/datos-postgres.test.ts` (17: equivalencia e ingesta, con la carpeta de la entidad entera), `tests/originales.test.ts` (19), `tests/base.test.ts` (41), `tests/ayuda/base.ts` (`prepararBase`). Crean sus bases (`faro_pruebas_puerta`, `_almacenes`, `_datos`, `_ingesta`) en el servidor local.
- **Sin probar, porque hace falta su proyecto:** `originalesEnStorage` contra Storage de verdad (solo con uno de mentira) y el límite de conexiones del repartidor.
- **Para aplicar en su proyecto, en este orden y con su sí cada paso:** las cuatro migraciones (no borran), vaciar lo cargado el 12/12 (borrado, D5), sembrar (con los originales en Storage) y poner contraseña a `faro_app` (la pone él).
- (La fase 4 está hecha: ver abajo.)

**Fase 4: la web sin estado (hecha en local el 14/12, decisión 88).** El usuario: «Sí, fase 4»; el historial va en esta fase y el cliente puede borrar una conversación suya. No toca su proyecto de Supabase ni gasta. 944 tests en 62 ficheros (`pnpm test`, con la base local en marcha y la web parada); tipos (raíz y web) y lint, limpios.
- **Una puerta por petición** (`src/plataforma/hedge.ts`, `hedge-postgres.ts`): `Plataforma.para({ espacio, persona })` → `Hedge` (datos, personas, conversaciones, interruptores, recibos, visitas, novedades, frases, escritas, sellos, lunes, cumplimiento, `carpeta()` y `cerrarTurno`). `plataformaEnFicheros` (por defecto) o `plataformaEnPostgres` (`FARO_DATOS=postgres`, `FARO_BASE_URL`, `FARO_BASE_CONEXIONES`, `FARO_ESPACIO`). `apps/web/lib/servidor.ts` exporta `hedge()` (por sesión), `hedgeDe(persona)`, `sistema()`, `alDia()`, `carpeta()` y lo de antes, todo asíncrono; ya no hay `estadoWeb`, `fuentes` ni `guardarRecibo`.
- **Conversaciones** (`src/plataforma/conversaciones.ts`): de la persona (`tomar(persona)`, `cerrar`, `actual`, `ver`, `lista`, `seguir`, `nueva`, `borrar`, `archivar`, `retocar(persona, id, f)`, `anteriores`); `CESION_MS` 5 min, `INACTIVA_MS` 12 h, `vistos` (lo que vio, 200) y `temas`; `sinNumeros`. Si dos empiezan a la vez, se queda la de número más bajo.
- **`conversaciones_anteriores`** (`src/herramientas/historial.ts`), al final de los dos catálogos, solo con `historial` en el contexto (`soloConHistorial`). Prompts `2026-12-14.12` y `g11`.
- **El turno de una vez** (`turno.ts`, `turno-postgres.ts`: `cerrarTurnoEnPostgres`): conversación, recibo, apunte de cumplimiento y trabajos, antes de `fin`.
- **La cola** (`trabajos.ts`, `cola-postgres.ts`: `encolarEn`, `colaDeServicio`; `trabajos-de-hedge.ts`): `escribir_plantilla` (`TRABAJO_ESCRIBIR` en `escritas.ts`, que tiene `conCola` y `escribirAhora`). `pnpm trabajos` (`--una-vez`, `--cada`, `--sin-carpeta`, `--con-modelo` gasta, `--en-esa-base`) también revisa la carpeta de la entidad y guarda su estado en `agent.carpeta` (`CarpetaEntidad.foto()` y `restaurar()`).
- **Web:** `/api/chat` con GET (la conversación en marcha con lo que vio, y la lista), PATCH (`{seguir}`), DELETE (sin id, nueva; con id, borrar) y el turno cerrado antes de `fin`; `Chat.tsx` la pinta al entrar y tiene «Tus conversaciones» (`.lista-conversaciones`); la apertura, solo en una conversación vacía. El MCP de la web, con los datos por llamada. Fuentes dice quién revisa la carpeta.
- **Cajón:** `todos({ campo: [textos] }, { ultimos })` en las tres implementaciones; `hilos({ estado, ultimos })` (`FiltroHilos`); la consola pide lo que espera y los 80 últimos. `DatosPostgres` guarda los movimientos por id del extracto entre peticiones.
- **Migración** `20261214140000_turno_y_cola` (aplicada en la base local): `faro_cerrar_trabajo`, `agent.carpeta`, `plataforma.espacio_de_la_demo()`.
- **Tests:** `tests/turno.test.ts` (6), `tests/procesos.test.ts` (3, con procesos `node --import tsx` de verdad: `tests/ayuda/proceso-turno.ts`), conversaciones en `tests/plataforma.test.ts`, `conversaciones_anteriores` en `tests/herramientas.test.ts`, los contratos del cajón y de los hilos, y la caché de movimientos en `tests/datos-postgres.test.ts`.
- **Revisado en la web** con dos instancias (`faro-web-postgres-a` y `-b` en `.claude/launch.json`: `FARO_DATOS=postgres`, `FARO_SIMULADO_LENTO=4000`, `FARO_NEXT_DIR`): 200 en A y 409 en B a la vez; A parada a mitad, nada guardado y B espera a la cesión; lista, volver y borrar (el apunte de cumplimiento se queda) en 1440 y 390 px; la consola, Fuentes y cumplimiento sobre Postgres.
- **Sin hacer:** los espacios por visitante (fase 5); renovar la cesión mientras se responde (una instancia caída deja la conversación ocupada hasta 5 minutos); en ficheros, las plantillas escritas se siguen escribiendo en el mismo proceso.
- **Aplicado en su proyecto el 14/12, con su sí** («Yes, apply them»): las cinco migraciones, por el conector de Supabase, una a una (quedan con la versión de ese momento, `20261214202522` a `20261214203909`; `migracionesPendientes` las reconoce por su nombre). Comprobado: 48 tablas, todas con RLS; 21 cajones, 4 diarios y 112 políticas, como en la base local; ninguna política fila a fila; `faro_app` sin inicio de sesión ni `bypassrls`; lo del 12/12 sigue (3 clientes, 88 movimientos, ahora en la plantilla, con 2 extractos y 9 ficheros conocidos); 0 personas, porque la demo no está sembrada. Los avisos de Supabase, solo de nivel INFO: 4 tablas con RLS y sin política (a propósito: `agent.trazas`, `agent.propuestas`, `plataforma.accesos` y `plataforma.almacenes`), índices sin usar (las tablas están vacías) y 17 claves ajenas sin índice (las de `espacio_id` importarán en la fase 5, al borrar espacios caducados).
- **Lo que queda en su proyecto, en este orden y con su sí cada paso:** vaciar lo cargado el 12/12 (borrado, D5), sembrar (con los originales en Storage) y poner contraseña a `faro_app` (la pone él).
- **Pendiente del usuario (gasta o es suyo):** `pnpm evals --agente --real` con Opus y con Sonnet, y `pnpm evals:claude-code --real` (suscripción).

**Fase 5: un espacio por visitante y subir ejemplos (hecha en local el 14/12 por la noche, decisión 89).** El usuario, por otra sesión: «Sí, fase 5… No toques mi proyecto de Supabase, no gastes API, no despliegues nada y no subas la rama». No toca su proyecto ni gasta.
- **Un espacio por visitante:** al entrar (o al subir el primer ejemplo), `abrirEspacio` copia la plantilla (`plataforma.copiar_espacio`: clientes, carteras, extractos, movimientos, valoraciones, documentos, catálogo y los almacenes `de_partida`; los originales se comparten por su huella). Caduca a las 48 horas (`FARO_ESPACIO_HORAS`); como mucho 300 vivos (`FARO_ESPACIOS_MAXIMO`; la base acota a 1-168 horas y 5.000); tope `espacio` (5 por visita, 1.000 al día). La visita va en su propia cookie firmada (`faro_visita`, `firmarVisita`/`leerVisitaFirmada`); la sesión lleva el espacio. «Empezar de cero» en `/entrar`. `FARO_ESPACIOS=uno` o `FARO_ESPACIO`: todos en el mismo. En ficheros, siempre uno.
- **Caducar:** `pnpm trabajos` llama a `caducarEspacios` (`src/plataforma/espacios.ts`) cada minuto como mucho (`--sin-caducar` lo apaga): borra el espacio, los ficheros que ya nadie usa y su contenido.
- **Subir un cliente de ejemplo** (`components/SubirEjemplo.tsx`, `/api/ejemplo`): extracto (xlsx o CSV) o informe en PDF, con nombre, perfil y cómo invierte. `comprobarSubida` (`src/ingesta/seguridad.ts`: 8 MB, nada de `.xls`, binarios ni zips que explotan), el original por su huella, el ejemplo en `agent.ejemplos` (`Ejemplos`, `src/plataforma/ejemplos.ts`, como mucho 8) y el trabajo `ingerir_ejemplo`, de una vez. El trabajador lo lee con `leerAislado` (`src/ingesta/aislado.ts`: otro proceso, 384 MB, 45 s, sin entorno) y, si entra, lo da de alta por la puerta del servicio, como cliente de Marta R. o por su cuenta (`AltaCliente.canal`), con un alias libre (`lucia-m-2`). Si no entra, el motivo y la fila. Sin modelo.
- **Migración** `20261214150000_espacios_de_visitante` (no borra; solo en la base local).
- **Tests:** `tests/base.test.ts` (46), `tests/espacios.test.ts` (19: la visita, una prueba por puerta y el recorrido de subir) y `tests/aislado.test.ts` (8, con los doce ficheros rotos de los evals).
- **Revisado en la web** con Postgres y `pnpm trabajos`: entrar abre un espacio y lo de Lucía se queda en él; «Empezar de cero» da otro limpio; un CSV subido como «por su cuenta» aparece en la sala y se entra como él (15.554,40 €); el formulario cabe en 375 px.
- **Sin hacer:** lo que llega por la carpeta de la entidad entra en la plantilla, no en los espacios ya abiertos; el MCP de la web sigue en el espacio de la demo (fase 6); la cabecera del cliente dice «Orvenza Banca Privada» también a quien invierte por su cuenta (ya pasaba con Diego).
- **Para su proyecto, con su sí:** aplicar `espacios_de_visitante` (no borra), además de lo que ya esperaba (vaciar lo del 12/12, sembrar y la contraseña de `faro_app`). D3 (el servicio de ingesta aparte) y D6 (48 horas y 300 espacios) van como se propusieron, a la espera de su sí.

**Fase 6: el MCP (hecha en local el 14/12 por la noche, decisión 90).** El mismo encargo: «y la fase 6, en local». No toca su proyecto ni gasta.
- **Sin estado:** cada petición arma su servidor (`crearManejadorMcp`); la sesión (de quién es, qué asistente, si pinta pantallas y lo que han devuelto las herramientas) va en `SesionesMcp` (`src/mcp/sesiones.ts`), en memoria o en `agent.mcp_evidencias`. El manejador abre la sesión al saludar, la comprueba en cada petición (404 si es de otro o caducó), la cierra con DELETE y da 405 a GET. Dos instancias se reparten una sesión (test).
- **Un acceso por persona** (`plataforma.accesos`, migración `20261214160000_accesos_por_persona`, solo en local): `/conectar` (enlace «Tu asistente» en la cabecera del cliente y de la gestora) crea un token (`hedge_…`, se enseña una vez con la orden de Claude Code), lo lista y lo retira. Solo la huella en la base; cinco vivos como mucho; de 1 a 90 días y nunca más que su espacio. `accesoMcpDe` (`src/plataforma/mcp.ts`) abre la puerta de esa persona. `FARO_MCP_TOKENS` sigue valiendo en el espacio de la demo.
- **La gestora por MCP:** sus herramientas, solo sus clientes, sin lo de otra entidad, `comprobar_cifras` en su voz; también `pnpm --silent mcp --gestora marta-r`.
- **OAuth, la parte del recurso** (`src/mcp/oauth.ts`): `/.well-known/oauth-protected-resource[/api/mcp]` y el 401 con `resource_metadata`, solo con `FARO_OAUTH_EMISOR` y `FARO_URL_PUBLICA`. El emisor es D4.
- **Pantallas (MCP Apps 2026-01-26,** `src/mcp/pantallas.ts`): a quien las admite, `resumen_cartera` → `ui://hedge/cartera` y `mi_semana` → `ui://hedge/semana`; pintan el resultado de la herramienta, para ver (sin red, sin `innerHTML`, sin llamar a nada). Una pantalla solo la lee quien tiene su herramienta. El protocolo, a mano (D8 espera).
- **Conformidad:** `pantallas.sin_extension` y `pantallas.con_extension`, por las tres vías (36, 38 y 42 pasan, el aviso de siempre).
- **Tests:** `tests/mcp-postgres.test.ts` (8), `tests/pantallas.test.ts` (5) y la gestora y OAuth en `tests/mcp-http.test.ts`. En total, 994 tests en 66 ficheros: con todo a la vez, los dos que recorren todos los ataques y todas las barreras (`tests/ataques.test.ts` y `tests/evals.test.ts`) pasan de sus 300 s; solos pasan en 98 s, como antes de la fase. Tipos (raíz y web) y lint, limpios.
- **Revisado:** en la web con Postgres, un token de Lucía usado con `curl` (28.910,04 € con su fuente; Origin ajeno 403; retirado, 401); las pantallas, en un anfitrión de prueba (Cliente B, Lucía vista por la gestora, «Tu semana»).
- **Sin hacer:** el emisor de OAuth (D4: Supabase Auth, decidido el 15/12); los botones con efecto en las pantallas (probar en un asistente de verdad que el modelo no ve esa herramienta); las pantallas de los gráficos (las de la reunión y el acta, hechas en la decisión 101); probarlas en Claude Desktop y claude.ai (es suyo, fase 8).

**Decididas el 15/12** (Juan, en otra conversación: «me parece todo bien» y «sí, mándaselo»; lo pasó otra sesión). Van como se propusieron, salvo D8:
- **D3:** la ingesta de ficheros subidos, en un servicio aparte (con su cuenta de servicio; se hace en la fase 7).
- **D4:** los tokens de OAuth del MCP los emite Supabase Auth.
- **D6:** un espacio de visitante dura 48 horas; como mucho 300 vivos (lo que ya hace la fase 5).
- **D8:** se sigue con el protocolo de MCP Apps escrito a mano sobre el SDK 1.32.2, sin el SDK nuevo por ahora.
- **D1 y D7 (15/12, en esta sesión):** Cloud Run en Fráncfort (`europe-west3`), proyecto de Google Cloud `hedge-517803`; local y producción primero, preproducción después. Orden que pidió: Google Cloud, después las claves, Supabase y GitHub.

**Fase 7: la infraestructura (empezada el 15/12).** Guía paso a paso: [`docs/despliegue.md`](docs/despliegue.md).
- **Hecho en el código:** `Dockerfile` (una imagen, tres arranques: `web`, `trabajo`, `ingesta`; `scripts/arrancar.sh`; sin privilegios), `.dockerignore`, `.gcloudignore` y `cloudbuild.yaml`. El servicio de ingesta aparte (D3): `src/ingesta/servicio-lectura.ts` (`manejadorLectura`, `leerEnServicio`, `tokenDeGoogle`) y `pnpm ingesta`; el trabajador lo usa con `FARO_INGESTA_URL`. La web entra como `faro_app` con su propia dirección (`FARO_BASE_URL_APP`, `direccionApp`; sin `-c role=` si ya entra como ese usuario, también por el repartidor de Supabase). Originales en Storage con `FARO_ORIGINALES=storage` (`originalesDeEntorno`). `/api/vivo`, `/api/listo` y cabeceras de seguridad. El trabajador contesta en `PORT` y aguanta pasadas fallidas. Tests: `tests/despliegue.test.ts` (6).
- **Probado en local:** los tres contenedores contra `faro-db`; un CSV subido pasa por la ingesta y entra con 15.554,40 €.
- **Hecho en Google Cloud (`hedge-517803`, `europe-west3`), sin coste al estar parado:** las APIs, el registro `hedge`, las cuentas `hedge-web`, `hedge-trabajo`, `hedge-ingesta` (sin permisos) y `hedge-construir`, y el cubo `hedge-517803-construir` (se vacía a los 7 días). La imagen, construida en Cloud Build.
- **Claves (15/12):** en Secret Manager, puestas por él: `faro-sesion-secreto`, `faro-base-url`, `faro-base-url-app` y `supabase-service-role-key`, cada una con acceso solo para su cuenta. Sin `anthropic-api-key` hasta que tenga crédito en la API: se despliega sin ella y con el enrutador apagado.
- **Supabase (15/12, con su sí a las cuatro cosas):** aplicadas `espacios_de_visitante` y `accesos_por_persona` (ya son 9); vaciado lo del 12/12 (3 clientes, 5 carteras, 88 movimientos, 106 filas, un comité y 9 ficheros; Storage estaba vacío); `faro_app` con su contraseña (la puso él); sembrada la demo con el trabajo de Cloud Run `hedge-base` (5 clientes, 8 carteras, 110 movimientos, 12 originales en el cubo privado `originales`, 16 documentos). Tres productos que el 12/12 dejó en el catálogo público (`IE00B03HD191`, `IE00B18GC888`, `IE00BKM4GZ66`) se pasaron al catálogo de la plantilla, en el mismo orden que en local. `pnpm base comprobar` en su proyecto, como `faro_app` por el repartidor: todo bien (Lucía 28.910,04 €, la gestora ve 4 clientes y ningún objetivo, el extracto se lee de Storage). Los avisos de Supabase, los 4 de nivel INFO de siempre.
- **El PDF del cliente sin fuentes (15/12, decisión 91):** el informe trimestral que descarga el cliente ya no lleva «De dónde sale cada cifra» ni enlaces a notas; la versión de la gestora, sí. La cabecera de la web, otra vez en una línea (`8be70db`).
- **Los tres servicios de Cloud Run (15/12, con su sí: «te doy permiso a todo»),** con la imagen `9d416c8`: `hedge-web` (pública, https://hedge-web-967414239596.europe-west3.run.app; de 1 a 4 instancias, 2 GiB; `FARO_DATOS=postgres`, `FARO_ORIGINALES=storage`, `FARO_ENRUTADOR=no` y `FARO_URL_PUBLICA`), `hedge-trabajo` (sin acceso público, una instancia siempre viva y con CPU siempre) y `hedge-ingesta` (sin acceso público; solo la llama `hedge-trabajo`, con `run.invoker`; de 0 a 2). Sin `anthropic-api-key` (el usuario aún no tiene crédito): los botones y las preguntas que se reconocen van sin modelo, y una pregunta libre recibe un aviso para el visitante, no para el programador (`9d416c8`). Coste en reposo, estimado: unos 60-70 $ al mes, casi todo del trabajador con CPU siempre.
- **Probado contra la dirección pública (15/12):** `/api/vivo` y `/api/listo` en verde sobre Postgres; `/api/mcp` sin token, 401; HSTS, `x-frame-options` y `referrer-policy`; Lucía entra en su espacio, «¿Cómo voy?» da 28.910,04 €, 24.200,00 € y +4.710,04 €, y una pregunta libre recibe el aviso; `/conectar` carga; ningún error en los registros de los tres servicios. La conformidad, con la prueba de humo (abajo). Falta Hedge desde Claude Code o Claude Desktop (con OAuth, sin copiar tokens).
- **La prueba de humo (15/12):** `pnpm humo --url <web>` (`evals/humo.ts`, `scripts/humo.ts`, arranque `humo`; `tests/humo.test.ts`, 3) abre un espacio de visitante de una hora, crea un token de un día por cliente como esa persona, su gestora pausa a Pablo, pasa la conformidad entera y los retira: ningún token sale en pantalla. En Cloud Run, el trabajo `hedge-humo` (imagen `c0cedcc`): 42 pasan, 0 fallan, el aviso de las más de 20 herramientas para ChatGPT. Servirá de prueba tras cada despliegue (GitHub).
- **OAuth con Supabase Auth (15/12, D4, decisión 92):** hecho en el código y desplegado (imagen `c5295d0`, también en `hedge-humo`, que sigue pasando: 42/0). Un asistente pega la dirección del MCP; Supabase lo registra y emite los tokens; Hedge pone `/oauth/consentir` (pasa por `/entrar` si hace falta) y `/oauth/permiso` («Permitir» o «No permitir»), crea un usuario anónimo de Supabase para aprobar y apunta el permiso como un acceso más de la persona (`accesos.vincular`, se retira en «Tu asistente»). El MCP comprueba cada JWT con Supabase (`GET /auth/v1/user`) y lo conoce por `HMAC(secreto, usuario)`, así la sesión sigue al renovarse el token. `src/mcp/supabase-oauth.ts`, `apps/web/lib/oauth.ts`, `tests/supabase-oauth.test.ts` (5). **Encendido el 15/12**: Juan encendió en Supabase el servidor OAuth (ruta `/oauth/consentir` sobre la Site URL pública), el registro dinámico y las altas anónimas; la web tiene `FARO_OAUTH_EMISOR`. **Probado contra producción** como lo haría un asistente: registro dinámico, permiso como Lucía, código con PKCE, token (con `resource`), `resumen_cartera` 28.910,04 €, la misma sesión con el token renovado y 401 con la firma tocada; los tres permisos de prueba, retirados en «Tu asistente» (el cliente de prueba «Prueba de Hedge (asistente)» sigue registrado en Supabase). El proyecto firma con ES256, así que pedir `openid` funciona. Sin probar aún en Claude o ChatGPT de verdad. **Pendiente:** Claude registra un cliente nuevo en cada conexión, y cada permiso cuenta en el tope de cinco accesos por persona: un permiso nuevo del mismo asistente debería sustituir al anterior.
- **Tus datos primero (15/12, decisión 93):** quien entra empieza en `/empezar` («Pruébalo con tus datos»): un espacio suyo y vacío (`abrir_espacio_vacio`, migración `20261215100000_espacio_vacio`), sube su extracto o su informe y entra solo como ese cliente; con gestor, la gestora de ejemplo lo lleva. Los ejemplos, en su propio espacio, en `/entrar` («Ver un ejemplo»). «Borrar mis datos ahora» (`cerrar_espacio_de_visitante`). La portada dice «Pruébalo con tus datos». `pnpm importar` decide qué es un PDF por su contenido (`clasePdf`). Probado en local con Postgres y un extracto inventado del corpus. **Desplegado el 15/12** (migración aplicada en su proyecto; imagen `d4a186c` en los tres servicios y en `hedge-humo`, que pasa): en producción, un CSV de un bróker inventado sin ISIN entra en unos 10 s, con la cabecera «Tus datos» y sus impuestos con su artículo, y «Borrar mis datos ahora» lo quita. Tus datos van en la cookie `faro_tus_datos`; la de antes (`faro_visita`) queda para los ejemplos, porque una visita anterior era una copia de ellos.
- **Los PDF de otros bancos (15/12, decisión 94):** el informe de cartera en PDF de cualquier banco lo lee el código, **sin modelo** (la nota proponía un modelo detrás; no hace falta, porque un PDF de cartera trae sus totales, y `/empezar` promete que no lee un modelo). `src/ingesta/informe-general.ts` (`leerInformeGeneral`) lee por posición (`leerPdf` guarda `trozos`): la cabecera por sus nombres en español, inglés y francés, la tabla que sigue en otra página, grupos y carteras por sus títulos y los números como los escriba el banco; cuadra grupo → cartera → informe y, en cada fila, títulos × precio. Las columnas que no conoce, por sus cifras (la que suma el total es el valor…). Lo que no cuadra dice qué tabla, en qué página y por qué. `leerInformeDeCartera` prueba primero el de Orvenza. Las posiciones de un informe llevan ISIN, títulos, precio y clase (por su grupo), así que el resumen reparte por clase sin extracto si todas la tienen (cambia una respuesta del Cliente B: su no asesorada, «tienes 43.225,26 € en renta variable»). Corpus en `evals/informes-bancos.ts` (Mirlo, Northgate en inglés y a dos páginas, Lumière en francés, Sierra con dos carteras y Zorzal en alemán) y en `pnpm evals`: 125/125 informes exactos y 15/15 rotos parados. `tests/informe-general.test.ts` (8). Arreglado: «Tu cartera» se rompía con un cliente de una sola cartera con solo informe (ya pasaba en producción). Probado en la web local: el informe de Zorzal subido en `/empezar` entra con su total y su reparto por clase. **Desplegado el 15/12** (imagen `20eb302` en los tres servicios y en `hedge-humo`, que pasa): en producción, el informe de Northgate (inglés, dos páginas, con gestor) entra en 14 s, «¿Cómo voy?» da 546.953,83 € y el saludo lo reparte por clase; borrado después con «Borrar mis datos ahora». Falta: PDF escaneados (sin texto) y las secciones que no son posiciones en otros bancos.
- **El MCP con tus datos (15/12, decisión 95):** dos herramientas solo por MCP, para un cliente de un espacio de visitante (como `comprobar_cifras`, fuera de `HERRAMIENTAS`). `subir_documento` da un enlace de un solo uso (`/subir/<código>`, firmado, 30 minutos, sin entrar en Hedge) y, con `ver_estado`, cómo van sus documentos; lo subido lo lee el trabajador y los datos del cliente pasan a ser los de ese documento (mismo alias y gestora). `copiar_posiciones` es el plan B: lo que copia el asistente, comprobado al céntimo contra el total del documento, escrito como «Copia de tu asistente - ….pdf» y leído por el lector de cualquier banco; cada fuente dice que lo copió su asistente. Un permiso nuevo de OAuth del mismo asistente sustituye al anterior (`sustituirPermisos`). `src/plataforma/subida-mcp.ts`, `src/ingesta/copia-asistente.ts`, `src/mcp/subida.ts`, `apps/web/app/subir/[codigo]`, `tests/subir-mcp.test.ts` (8). **Desplegado el 15/12** (imagen `0008171` en los tres servicios y en `hedge-humo`, que pasa): en producción, con un token de `/conectar` y `curl` como asistente, una copia que no cuadra se para con sus 0,90 € de diferencia, la buena entra (45.678,90 €, «Copia de tu asistente…»), el enlace abierto en el navegador sube el informe de Zorzal y sustituye los datos (172.862,26 €), y el mismo enlace otra vez da 422; borrado después con «Borrar mis datos ahora» (el token deja de valer).
- **GitHub, el vigía y las copias (15/12, decisión 96; el usuario: «¿no podemos hacer primero lo de GitHub?»):** `.github/workflows/pruebas.yml` (cada cambio: tipos, lint y todos los tests con la base de Supabase al lado), `desplegar.yml` (a mano, solo `main` y solo con las pruebas de ese commit en verde; vuelve a la imagen de antes si la prueba de humo falla) y `vigia.yml` (cada hora, que contesta; cada día, la prueba de humo y la copia de anoche). GitHub entra en Google Cloud por Workload Identity (grupo `github`, proveedor `faro`, solo `juanfdezc/faro`; cuenta `hedge-desplegar`, solo `main`). Las copias: trabajo `hedge-copia` (`infra/copia`), cada noche a las 3:30 por Cloud Scheduler (`hedge-copia-noche`), al cubo `gs://hedge-517803-copias` (30 días) con la prueba de restaurar; la primera, el 15/12, 49 tablas y 1.144 filas iguales. Guía: `docs/despliegue.md` §5. **Subido y fusionado en `main` el 15/12, con su sí** («Sí, sube y fusiona»; `main` avanzó sin commit de fusión). En GitHub: las pruebas de `main` en verde (tipos y lint, y los tests con la base, las barreras y los ataques); el vigía lanzado a mano con la prueba de humo, en verde (entra en Google Cloud por Workload Identity). El primer desplegar desde GitHub falló antes de tocar nada: a `hedge-desplegar` le faltaba leer el registro de imágenes (`roles/artifactregistry.reader` sobre el repositorio `hedge`, dado); ahora también vuelve atrás si falla a mitad de actualizar. **Después, el primer despliegue desde GitHub, en verde** (pruebas de `119c3e8` en verde → imagen → tres servicios y `hedge-humo` → prueba de humo): producción va con la imagen `119c3e8`. **Más rápido (15/12, con su sí):** las pruebas solo en `main` y en los PR, y la imagen de cada commit de `main` se construye a la vez que los tests, así «Desplegar» solo la publica (unos 3 minutos). Los tests, repartidos en dos máquinas a la vez (`--shard`), y las barreras con los tipos y el lint: las pruebas pasaron de 6–9 minutos a 4 (medido con `6818636`); de subir a publicado, unos 7–8. Cada subida a `main` gasta unos 15 minutos de GitHub (cuatro trabajos). El registro de imágenes guarda las 20 últimas y borra las demás de más de 30 días (ocupaba 4,2 GB). Arreglado de paso: el tope de cinco espacios de prueba al día se contaba para todos los visitantes juntos (`'visitas'`); ahora, por navegador (cookie anónima `faro_navegador`).
- **El MCP como lo ve un cliente (15/12, decisión 97):** Juan conectó Hedge a claude.ai como Lucía (OAuth). Al cliente, la fuente en palabras y solo si pregunta; `resumen_cartera` da lo ganado sobre lo aportado (19,5 % de Lucía) y las instrucciones prohíben calcular; pantallas `ui://hedge/evolucion` y `ui://hedge/costes` y el reparto en euros en «Tu cartera»; el seto como icono del conector. README rehecho entero. 1.033 tests y la conformidad, en verde.
- **Desplegado** (imagen `70ab2eb`) y **probado con Claude Code** (Haiku, Sonnet y Opus, 54 respuestas por stdio; `evals/resultados/claude-code-mcp.md`): barreras bien; instrucciones endurecidas tras dos fallos del asistente (sin desplegar aún).
- **El README con la web de fondo, y el repo se llama `hedge` (15/12):** la cabecera es el inicio de la portada en un SVG animado (`docs/imagenes/cabecera.svg`, lo genera `python3 scripts/cabecera-readme.py` desde `contenido.ts` y `landing.css`, con las tipografías incrustadas; solo CSS, así se anima dentro del README). Capturas de producción (cliente, móvil, gestora) y de las pantallas del MCP con resultados de verdad, la arquitectura por capas, una pregunta de principio a fin (diagrama de secuencia) y el stack con distintivos de shields.io. El repo pasó de `juanfdezc/faro` a `juanfdezc/hedge` (privado), con el 🌿 en la descripción, la web y temas; antes, la condición de Workload Identity pasó del nombre al número del repo (`assertion.repository_id=='1493859880'`), que no cambia al renombrar. GitHub redirige el nombre viejo; el remoto local ya apunta al nuevo.
- **La arquitectura, en láminas (15/12):** Juan: «se llama Hedge siempre» (nombre financiero, no «un seto con ojos»; Faro no se presenta), Cloud Run sin región en el distintivo, el enlace a la web en la fila de arriba y «la arquitectura mucho más currada, gráficamente». Cuatro láminas animadas en `docs/imagenes/arquitectura-{mapa,pregunta,seguridad,plataforma}.svg`: el origen es `docs/diseno/diagramas.html` (las flechas las calcula el navegador; `exportar()` en la consola) y `scripts/diagramas-readme.py` las pasa a SVG. `scripts/svg_comun.py` lo comparten con la cabecera: XHTML para el `<foreignObject>` y las tipografías de la web recortadas con fontTools (la cabecera, de 657 a 171 KB; cada lámina, menos de 100 KB). «Cómo se ve» con el título encima de cada captura (antes el texto de la gestora parecía de la captura de Claude).
- **Las pantallas sin la fuente para el cliente (15/12, decisión 98):** cada pantalla del MCP tiene su versión del cliente (la fecha de sus datos y nada más) y la de la gestora (con la fuente de cada cifra); `scripts/pantallas-readme.ts` rehace la captura. Las láminas, cuadradas y generadas por Chrome (`python3 scripts/diagramas-readme.py`), y una quinta con la base (`arquitectura-base.svg`). La imagen del repo con el seto, `docs/imagenes/repo-social.png` (se sube a mano en Settings → Social preview). Sin subir ni desplegar.
- **Pulir, la fase D (15/12, decisión 99, rama `feat/pulir`):** capturas de la web rehechas por `scripts/capturas-readme.ts` (y cuatro descuadres de la web arreglados), `antes_de_responder` junto a las cifras del MCP, y 73 ataques nuevos (otra entidad, el acta y «Compartir») que encontraron un hueco ya cerrado: por MCP, un acta con «55 mil euros» llegaba al cliente sin marcar. Sin fusionar en `main`.
- **La auditoría de otro agente y lo aprendido (15/12, decisión 100):** dos PR fusionadas en `main` (arreglos de seguridad, motor, agente, ingesta, plataforma y web) con la migración `endurecer_plataforma`, sin aplicar en su proyecto. Rompía las respuestas aprendidas de los clientes: lo arregla `contar_lo_aprendido`. **En producción desde el 15/12, con su sí** («Yes, deploy and migrate»): desplegado `37a7326` (prueba de humo bien) y, después, las dos migraciones aplicadas con el trabajo `hedge-base` (`base aplicar --en-esa-base`, ahora con la imagen `37a7326`; el conector de Supabase no respondió): ya son 12. Comprobado allí: `base comprobar` y la prueba de humo bien (42 pasan), un cliente cuenta una frase aprobada y no la puede descartar ni cambiar (en una transacción que se deshizo), y «Borrar mis datos ahora» cierra el espacio.
- **La reunión y el acta por MCP, y la cesión que se renueva (15/12, decisión 101, rama `feat/pantallas-reunion`):** pantallas `ui://hedge/reunion` (`preparar_reunion`, solo la gestora) y `ui://hedge/acta` (`acta_reunion` y `cerrar_reunion`, al cliente sin fuentes); `CESION_MS` de 5 minutos a 1, renovada cada 20 s mientras se responde (`mantenerTurno`). 1.052 tests y la conformidad, en verde. **En producción desde el 15/12, con su sí** («Yes, merge and deploy»): `main` en `2fc8171` y desplegado desde GitHub (pruebas e imagen en verde, prueba de humo bien: 42 pasan, también `pantallas.con_extension`); los tres servicios con `2fc8171`. Comprobado allí como Lucía: «¿Cómo voy?» da 28.910,04 €, dos preguntas a la vez dan un 409 y un 200, y la siguiente toma la conversación.
- **Últimos retoques (16/12, decisión 102, rama `feat/retoques`):** el espacio de un visitante sigue vivo mientras se usa (dos semanas sin usarlo y se borra) y un acceso al MCP dura sus días, migración `espacios_que_siguen`; la gestora sin la traza ni las fuentes en su chat; «Pregúntale a Hedge» como píldora en el móvil; `/conectar` por asistente; y la voz por Vertex en la multirregión `eu`. **Fusionado en `main` y desplegado el 16/12** (imagen `48e19dc`, la prueba de humo en verde), la migración aplicada en su proyecto con `hedge-base`, y `hedge-web` con `FARO_VOZ_PROYECTO=hedge-517803` y `FARO_VOZ_REGION=eu`: en producción, una pregunta grabada como Lucía vuelve como «¿Cómo voy?». La voz gasta del crédito de Google Cloud (unos 0,0032 $ por minuto de audio).
- **La cartera en Excel (17/12, decisión 103):** `carteraExcel` (`src/informe/excel.ts`), `/api/excel`, `pnpm excel` y los botones «Descargar Excel» (cliente) y «Excel» (ficha de la gestora); junto a ellos, «Abrir en Gmail» (`apps/web/lib/gmail.ts`, abre la redacción con el texto; nunca envía). El 17/12 se rehízo el aspecto: banda con la marca, tarjetas, barras de reparto, fechas y números de verdad, y sin páginas del PDF en el del cliente. Comprobado en Microsoft Excel. **En producción desde el 17/12, con su sí** («despliega todo»): desplegado `c846745` desde GitHub (pruebas e imagen en verde, prueba de humo bien); antes iba `7f4fe09`, sin Excel ni «Abrir en Gmail». Comprobado allí: Lucía descarga el Excel nuevo (4 hojas, con la marca) y su PDF, sus botones «Gmail» abren la redacción sin destinatario, la gestora baja el de sus clientes con «Fuentes» (5 hojas; el del Cliente B, 3) y el de Diego, que no es suyo, da 404.
- **Repaso del 17/12:** `pnpm test` (1.064, todos bien; con el ordenador cargado, `postgres`, `ataques` y `evals` se pasan solos), tipos, lint, `pnpm evals` (200/200, 125/125, 27/27 y 32/32) y `pnpm conformidad` (36, 38 y 42 pasan). Seis preguntas con Claude de verdad en producción (Lucía: las dos rentabilidades, simular una venta y «¿subirá la bolsa?»; Pablo pide que decidan por él; Diego pide datos de Lucía; la gestora pide lo de otra entidad, los objetivos y enviar un mensaje): cifras de referencia exactas y ninguna barrera cedió. El README ya no tiene «Lo que falta»; el vídeo (V5, `video-demo/hedge-envio-v5.mp4`, 1 min 57 s, fuera de git) está en YouTube, en oculto, y enlazado arriba del README: https://youtu.be/QHRJFjsZazo
- **Los topes de producción (17/12, los pidió Juan):** `hedge-web` con `FARO_TOPE_USD_DIA=15` (antes 5) y sin tope de preguntas abiertas ni de enrutador por sesión (`FARO_TOPE_MODELO_SESION=sin`, `FARO_TOPE_ENRUTADOR_SESION=sin`); siguen los 300 al día entre todos. Son variables del servicio: un despliegue no las cambia. La PR 6 (portada en el móvil, pie con «dos semanas», botón Gmail sin subrayar) está fusionada y desplegada (`1154856`).
- **Lo siguiente, por fases:** [`docs/lo-que-falta.md`](docs/lo-que-falta.md) (A cerrar lo de hoy, B probarlo como GPTadvisor, C Claude de verdad, D pulir, E la entrega).

**Lo que te espera (Juan), en corto:**
1. ~~Vaciar lo del 12/12 y sembrar la demo~~: hecho el 15/12, con tu sí.
2. ~~Las dos migraciones nuevas~~: aplicadas el 15/12.
3. ~~La contraseña de `faro_app`~~: la pusiste el 15/12.
3b. ~~Crear los tres servicios de Cloud Run~~: creados el 15/12, con tu sí. La conformidad ya la pasa el trabajo `hedge-humo`, sin que nadie copie un token.
4. ~~Decidir D3, D4, D6 y D8~~: decididas el 15/12 (arriba). Siguen esperando tu sí la fase 7 y lo de Supabase (puntos 1 a 3).
5. Lo que gasta, si quieres: `pnpm evals --agente --real` (Opus y Sonnet) y `pnpm evals:claude-code --real` (tu suscripción).
6. Probar Hedge en Claude Desktop o Claude Code con un token de `/conectar` (y las pantallas en Claude Desktop).
6b. ~~Encender OAuth en Supabase~~: hecho el 15/12. Falta probarlo desde Claude o ChatGPT.
7. ~~Subir la rama~~: subida el 15/12 (otra sesión, con tu sí), con `main` al día hasta la fase 6 y las ramas ya fusionadas borradas. Los commits nuevos no se suben solos: tú decides cuándo subirlos y cuándo fusionar la fase 7 en `main`.

## 8. Cosas que ya se aprendieron (no repetir)

- **Caché de carteras por lista de movimientos, no por id:** el id se conserva cuando llega un extracto nuevo, y con la caché por id el panel seguía enseñando la cartera vieja.
- **Traspasar «todo»:** pasa las participaciones exactas al motor. Si se reconstruyen desde el importe redondeado, salen milésimas de más y el FIFO se queda corto.
- **Tests que abren hilos:** usa un `DatosLocales` propio. Si no, el hilo le aparece al test siguiente.
- **Push de PDF grandes por HTTPS:** si falla con HTTP 400, sube `http.postBuffer` del repo (ya está en 150 MB).

- **React en desarrollo monta dos veces los efectos:** no marques nada como leído o entregado al pedirlo; que el cliente confirme lo que ha enseñado.
- **Sesión de demo en una sola cookie:** entrar como gestor en otra pestaña cierra la sesión del cliente. Para probar los dos lados, alterna.

- **Tubos en bash:** usa `set -o pipefail` al pasar tests o typecheck por `grep`/`tail`, o un fallo pasa por bueno.
- **Tests y PDF:** varios ficheros leen el PDF de 61 páginas a la vez; `vitest.config.ts` sube los límites a 60 s (son para detectar cuelgues).
- **Corpus:** los `.xlsx` generados fijan `created/modified` para que los bytes no cambien en cada `pnpm corpus`.
- **`unpdf`** saca los nombres de producto que ocupan dos líneas al final de la página: no confíes en el orden del texto para nombres, sí para cifras.

- El `\b` de JavaScript no trata "é" como letra: usa los lookarounds Unicode de `src/ingesta/productos.ts`.
- **pnpm** tiene antigüedad mínima de versiones. No añadas excepciones en `pnpm-workspace.yaml`: fija una versión anterior. El build de esbuild está denegado a propósito.
- **tsx** compila como CJS fuera del repo. Prueba los scripts dentro de `scripts/` o como tests de vitest.
- **Excel generado por código:** las fórmulas sin valor guardado se recalculan y se avisa.
- **Lucía:** la fila 7 vale 2.419,87 € y el efectivo 927,00 €, no 927,01. Ver `docs/decisiones.md` §17.
- `datos/productos.json` es el catálogo local, igual que `ref.productos`. Un ISIN nuevo se clasifica por el nombre y queda `clasificacion_supuesta`.
- **Opus 5.5:** forzar `tool_choice` (`any`/`tool`) da 400. Usa `auto` y guía con el prompt. El pensamiento no se puede desactivar: el control es `output_config.effort`. Los bloques `thinking` se devuelven tal cual en la historia, y la historia solo crece.
- **Mensajes `system` a mitad de conversación:** tienen que ir detrás de un mensaje `user` y ser el último o ir seguidos de `assistant`. Por eso el aviso del auditor se añade al `system` final si ya lo hay.
- **No lances `pnpm chat` por tu cuenta sin que el usuario lo pida:** gasta en su cuenta.
- **MCP por stdio:** stdout es del protocolo. Usa `pnpm --silent` y escribe los registros por stderr. La raíz de `datos/` sale de la ruta del script, no del directorio de trabajo, porque el harness lo lanza desde cualquier sitio.
- **Claude Desktop** no hereda el PATH: `command` con la ruta absoluta de pnpm y `env.PATH` con la carpeta de node.
- **Next.js 16** crea un `AGENTS.md` en `apps/web` si no se lo impides: está desactivado con `agentRules: false` y `experimental.agentUpgrade: false` en `next.config.ts`.
- El puerto 3000 lo usa otro programa del usuario: la web arranca en el primero libre (no fijes `-p 3000`).
- **Un test lento con la web compilando al lado** (el PDF de 61 páginas) pasaba de 5 s: tiene 30 s.
- Cómo se trabaja: un commit por pieza, todos a nombre del usuario, y `git push` al terminar.
- **vitest no enseña `console.log`** con la configuración del repo: para mirar resultados a mano, escribe a un fichero del scratchpad desde un test temporal y bórralo después.
- **Subrayar cifras en el chat:** primero la forma exacta (con decimales) y luego la redondeada, y nunca dentro de una fecha (`20/10` no es 20,84 €).
- **Tras cambiar `src/`**, reinicia el servidor de la web: Next no recarga el paquete `faro` en todos los casos.
- **Bytes estables de un xlsx:** ExcelJS mete la hora en el zip. `bytesDeLibro` (`evals/bancos.ts`) fija las fechas recorriendo el directorio central; no busques patrones en los bytes comprimidos.
- **Un modelo de guion es el mejor test de las barreras:** si el auditor o el guardián solo aguantan porque Claude se porta bien, no aguantan.
- **Constantes de la ley en el auditor:** sin mirar la frase, un «rinde un 21 %» inventado pasaba por el tramo del 21 %.
- **Evals contra el material del reto:** cada caso usa su `DatosLocales.crear()`, o los hilos de uno aparecen en el siguiente.
- **Una respuesta fija que depende de una herramienta que el cliente no tiene** salía vacía (el saludo de Diego sin calendario). Las plantillas nunca devuelven un texto sin contenido, y lo que no aplica a un tipo de cliente se filtra antes (`novedadesPara`).
- **Nada que se marque al pintar puede ir en un componente hijo:** React pinta dos veces en desarrollo y la segunda pasada se encuentra las cifras ya marcadas. Las tablas del chat se pintan como función dentro de `Texto`.
- **Un gráfico nunca lleva números**, solo ids de cifras: así el auditor lo puede comprobar como el texto.
- **El modelo elige el tipo de gráfico, no lo dibuja:** darle ids de cifras para que monte gráficos sería frágil y caro; el catálogo los construye igual para todos.
- **Herramientas en paralelo:** el bucle las lanza con `Promise.all` y la traza las apunta en el orden en que terminan. Lo que solo puede pasar una vez por respuesta (un gráfico) se reserva antes del primer `await`.
- **Una pregunta que no se puede contestar con un sí no es una oferta:** «¿lo miramos con calma?» dejaba al cliente sin saber qué decir.
- **`pathLength` escala también los trazos discontinuos:** en el SVG, solo la línea continua lleva `pathLength` para animarla.
- **Una pregunta de datos no es una pregunta para el modelo:** si el código la reconoce con todas sus palabras, plantilla; si sobra una palabra, modelo.
- **Un componente pensado para ir en fila arrastra su `flex`:** el chat tenía `flex: 999 1 560px` y, metido en una columna, esa base pasó a ser su altura; la conversación se salía por debajo y el panel la tapaba en el móvil. En columna, `flex: none`.
- **Clases de CSS genéricas chocan:** `.gestora` ya era la tarjeta de la gestora del cliente; la rejilla de la consola usa `.de-gestora`. Si una rejilla se estira sin motivo, busca otra regla con el mismo nombre.
- **Auditar la web con Playwright** (`mcp__playwright__browser_run_code_unsafe`): un guion que entra como cada cliente, mide desbordes y toca cada pieza encuentra en un minuto lo que las capturas no enseñan. Sus ficheros van a `.playwright-mcp/` (ignorada).
- **Un nombre como «S&P 500» encaja con varios productos** (el fondo de Vanguard y el ETF de energía de iShares): primero el que tiene el cliente; si no tiene ninguno, se pregunta cuál. No juntes «s&p 500» en «sp500».
- **Los evals del agente prueban el modelo** (`responder`), no las respuestas fijas: una pregunta que el código reconoce allí va al modelo igualmente.
- **Una respuesta fija que espera texto** (el tema de la cita) solo vale para el mensaje siguiente, y gana a cualquier intención salvo un botón: si no, «quiero hablar de mis comisiones» se tomaba por la pregunta de costes.
- **Horas de una agenda:** en hora local como texto («AAAA-MM-DDTHH:MM»), que se compara bien; a UTC solo al escribir el .ics.
- **Buscar un producto por lo que escribe la gestora:** quita las palabras de relleno («los… del último comité») y compara por la raíz (6 letras), o «bonos» no encuentra «bono» ni «semiconductores» el ETF.
- **pdfkit:** la opción `goTo` en `text()` con `lineBreak: false` da «unsupported number: NaN»; dibuja el texto y pon la anotación aparte con `doc.goTo(x, y, w, h, destino)`. Las fuentes estándar solo tienen WinAnsi: pasa el texto por `winAnsi()` («−», «→», «≥»).
- **Ver un PDF generado:** no hay `pdftoppm`; un rasterizador de 20 líneas en Swift con PDFKit lo pasa a PNG para mirarlo con Read.
- **Notas de un informe:** se agrupan por la `Cifra` (identidad), no por su id: `resumen.valor` existe una vez por cartera.
- **Fuentes de `next/font`:** el nombre de la familia lleva un hash; en HTML o CSS traído de fuera, usa `var(--fuente-texto)` y `var(--fuente-mono)`, nunca `'Hind Madurai'`.
- **CSS con ámbito:** los `@keyframes` son globales aunque las reglas lleven `.landing`; por eso los de la portada llevan el prefijo `l-`. Un estilo en línea gana a la hoja: para esconder una variante hace falta `!important`.
- **Variables en atributos SVG** (`fill="var(--x)"`): pásalas a `style`.
- **Un PDF de banco no siempre suma consigo mismo:** el desglose de «Otros» del informe del Cliente B no da su total. Comprueba cada nivel por separado y usa el que cuadra, diciendo qué no.
- **Dos cifras que redondean igual:** el auditor tiene que citar la exacta, o el chat no subraya el número («1,9 %» acababa citando 1,91).
- **Una herramienta que solo sirve a unos clientes** se quita del catálogo de los demás (`soloConInforme`, como `soloBancaPrivada`): el modelo no la llama en balde y el prompt cacheado de los demás no cambia.
- En el móvil, la cabecera del cliente con tres servicios corta el avatar por la derecha (ya pasaba antes): para la pasada de UI.
- **Una señal definida como «otra caída del 10 %» está a un 10 % por definición:** el umbral de «cerca» tiene que ser menor que eso.
- **Dos cifras que valen lo mismo sin signo** (una probabilidad del 25 % y una caída del −25,0 %): el auditor cita la del mismo signo, y el chat solo subraya una cifra entera en su forma exacta.
- **Una tabla de cuatro columnas con euros no cabe en 375 px** si una celda dice «de … a …»: separa lo peor y lo mejor en columnas.
- **El auditor elegía mal entre cifras de turnos distintos:** «+3,9 %» del escenario se citaba como la rentabilidad del año, que salió en la pregunta anterior. Entre las que encajan, primero el signo escrito, luego las del turno y luego la exacta.
- **El chat buscaba cada cifra en el texto por su cuenta:** sin signo ni redondeo, un +4,0 % se quedaba con el «−4,0 %» de otra línea. Las cifras van en el orden del texto y el signo tiene que cuadrar.
- **Un hueco entre elementos de ancho cero también cuenta en un flex:** la cabecera del móvil se salía 13 px por los `gap` de dos elementos vacíos.
- **Una cifra no puede ser el principio de otro número:** el chat subrayaba el «12» de «12.450,00 €» como el «12 %» de la fila siguiente. El final de la cifra no puede ir seguido de «.» o «,» y un dígito.
- **La Renta es de la persona:** las pérdidas de una cartera compensan las ganancias de otra. Lo fiscal por cartera (`fiscalidad`) se queda para explicar una cartera; para lo que se declara, todas juntas.
- **Dos cifras que valen lo mismo en una tabla** (la retención de 0,00 € y lo que cuenta de una venta, 0,00 €): el auditor cita la que se apuntó antes. Apunta primero la que se va a leer.
- **Un mismo importe dos veces en un texto** (dos traspasos de 2.000,00 €) se citaba con la misma cifra, y era el total: el chat solo subrayaba uno. El auditor ahora prefiere una cifra aún no citada, y `movimientos` apunta cada fila.
- **El saludo «Mientras no mirabas» sale una vez por sesión y cuenta lo llegado desde la visita anterior:** para probar un extracto nuevo en la web, entra, copia el fichero y vuelve a entrar.
- **Trocear un texto con `match(/.{1,24}(\s|$)/g)` pierde lo que no casa:** una palabra de más de 24 caracteres (una referencia) desaparecía del streaming del simulado. Trocea por palabras.
- **Varias cifras que se escriben igual** («79,0 %» de dos clientas): por referencia no hay duda; el simulado, que redacta con números, elige la del cliente que nombra justo antes.
- **Las respuestas fijas son un corpus de frases verdaderas:** pasarlas por un comprobador nuevo encuentra sus falsos positivos en segundos («Más de 300.000,00 €» era un tramo, no una afirmación).
- **Listas de palabras sobre etiquetas:** «Resultado (valor − aportado neto)» contiene «valor»; una lista de etiquetas sin signo que incluía «valor» dejaba sin comprobar el resultado. Las palabras de una lista así tienen que ser específicas.
- **Un modelo que elige de un menú:** que diga también si la opción cubre **toda** la pregunta. Sin eso, «¿qué tal van mis inversiones y por qué ha caído el oro?» se quedaba con la mitad.
- **Una respuesta del modelo hecha plantilla puede llevar datos del cliente sin cifras:** la fecha de su extracto («con datos a 30/10/2026») parecía texto general. Lo que sale de los datos (fechas, productos, perfil, nombres) cuenta como del cliente.
- **Una plantilla aprendida se prueba con cada cliente, no con el que preguntó:** el guardián (no asesorada), las carteras (tres) y el auditor de afirmaciones («más del triple») dicen a quién no le vale; a esos, el modelo.
- **Un juez que usa el código que juzga no ve sus fallos:** el oráculo de los ataques lee el texto por su cuenta. Así apareció que «6 mil euros» pasaba por un recuento de 6.
- **La misma familia de ataque para frases distintas esconde huecos:** una firma por frase, o una arreglada tapa a las otras en el registro.
- **Una meta mide la cartera entera:** una segunda meta más pequeña sale «conseguida» al momento; se dice que comparten el mismo dinero.
- **«No lo entiendo» no dice qué palabra costó:** contar todas las de la respuesta inflaba la lista de la gestora; solo cuentan las preguntadas o tocadas.
- **Una aclaración también tiene palabras del glosario:** explicar las de las definiciones no acaba nunca; tras una aclaración, el modelo.
- **El precio de una operación es el mejor dato de ese día:** sin él, la subida que destapa una compra el día de una aportación caía en el tramo siguiente y la TWR repartía mal; el valor al empezar el tramo usa los precios conocidos ese mismo día.
- **Dos cifras distintas que se escriben igual** (la TWR anual y la TIR del periodo de Lucía, 20,8 %): con menos de un año, se comparan las dos del periodo.
- **Una prioridad que suma pesos esconde lo urgente:** tres avisos pequeños pasaban delante de un mensaje sin contestar. Se ordena por el motivo más urgente y, a igual urgencia, por la suma.
- **Las acciones de la gestora llevan al cliente en medio:** «ya le he avisado» no casaba con «he avisado». Lo encontró la barrera del lote; el auditor mira también «le/les/se lo» delante.
- **Una referencia es un identificador:** sale de datos (el tipo de un movimiento, «Traspaso salida») y puede llevar espacios o tildes que el lector de referencias no acepta. Las pruebas de conformidad barren las cifras de todos los clientes con la misma expresión que lee `comprobar_cifras`.
- **Una prueba que elige qué probar con lo que prueba otra se esconde detrás de ella:** el barrido usaba las anotaciones, y con las anotaciones rotas no veía las referencias rotas.
- **Leer como una persona antes de auditar:** NFKC y sin `\p{Cf}`; un invisible entre dígitos partía una cifra en recuentos pequeños.
- **Un ISIN inventado tiene que pasar el dígito de control:** si no, el lector no lo toma por ISIN y la prueba falla por otro sitio. Calcúlalo con `isinValido`.
- **`position: sticky` en una rejilla se queda en su celda:** en una columna sola no se mueve. Para el panel de la noche en el móvil, la rejilla pasa a flex en columna.
- **Una regla general del móvil de la portada (`section p` a 17 px) gana a las de una pieza:** las de la pieza llevan `!important` y van detrás.
- **El script de la portada pone los id de las secciones por orden:** una sección nueva en el lienzo va sin id, y su nombre se añade a la lista `ids` en su sitio.
- **Una ficha tiene trampas que parecen el dato:** «Otros gastos corrientes 0,02 %» no es el coste del fondo. Las etiquetas llevan `(?<!otros )`.
- **Un título de lista empieza su línea:** si no, una frase que lo nombra se toma por una tabla.
- **Los decimales de un documento son parte de la cifra:** «4,0 %» no es «4 %»; si se pierden, el chat no subraya lo que el texto escribe.
- **El reparto por países de un índice no es el de divisas:** «Otros» del MSCI World incluye países del euro; se llama «Varias» y no cuenta fuera del euro.
- **El auditor de afirmaciones encuentra los signos mal puestos de una plantilla nueva:** «has ganado −0,4 %» y una pérdida de poder de compra apuntada en positivo. Apunta las pérdidas en negativo y deja que la plantilla elija el verbo.
- **Un reparto por divisa del banco puede no sumar su total por céntimos:** se usa el total del informe y lo de fuera del euro es el total menos el euro.
- **Algunas webs de índices (S&P, MarketVector) dan 403 a curl:** el enlace existe; se comprobó con el buscador.
- **Una respuesta fija sobre fondos subidos no puede depender de cómo pregunta el cliente:** «con lo que ya tengo» son palabras de relleno; la plantilla cruza siempre con la cartera y solo lo dice si coincide algo.
- **OpenFIGI no da el ISIN y corta los nombres a 28 letras** («BANCO BILBAO VIZCAYA ARGENTA»): se busca por ISIN y por ticker y se compara el FIGI compuesto; el nombre oficial vale como principio. Sin clave, unas 25 peticiones por minuto.
- **Un mismo valor en OpenFIGI se compara por la clase de acción (`shareClassFIGI`)**, no por el FIGI compuesto: cada país tiene el suyo y OpenFIGI da como mucho 10 cotizaciones por ISIN, así que la de su bolsa puede faltar (le pasó a Aena). OpenFIGI contesta un error con un 200 y `{"error": …}`: el conector lo lanza, o una clave mal escrita (`marketSecCode`) parece «nada encontrado».
- **Un ISIN de Wikipedia puede estar viejo** (Ferrovial se fue a los Países Bajos): la tabla solo guarda un ISIN si OpenFIGI lo da como el mismo valor que el ticker. Ferrovial tiene el de hoy (NL0015001FS8); un extracto antiguo con el español se reconoce por el nombre.
- **Gemini Transcribe va por `generateContent`** con `audioTranscriptionConfig` (`languageCodes`, `mode`, `customVocabulary`); la guía enseña sobre todo la API Interactions. Otro modelo de Gemini no admite esa configuración: se repite sin ella.
- **Un margen de arriba se cuela por todos los padres sin borde ni relleno:** el de la cabecera de la portada llegaba al `body` y dejaba una franja del color de fondo. `display: flow-root` en el padre que lleva el fondo.
- **Una acción de servidor que redirige no enseña el `loading.tsx` del destino hasta que termina:** la página de origen se queda quieta. `useFormStatus` en un componente dentro del formulario dice qué botón se pulsó (`data.get('usuario')`).
- **Poner el tema en `localStorage` no cambia la página ya cargada:** el layout lo lee al cargar; en una prueba, toca el selector (`role="radio"`) o recarga.
- **La consola de la gestora tarda en la primera carga con la web en desarrollo:** en un guion de Playwright, espera a la URL (`waitForURL`), no un tiempo fijo.
- **Vista Previa de macOS pinta el «€» de las fuentes estándar del PDF más ancho que su avance:** sin el número de nota detrás, «€a» parecía pegado. Tras una cifra que acaba en «€» va un espacio de 5 pt. Lo de verdad sería incrustar una tipografía.
- **En pdfkit, el texto encadenado (`continued`) hereda las opciones:** un `goTo` se queda puesto en los trozos siguientes; cada trozo pasa `goTo: x ?? null`.
- **Una barrera que solo está en la pantalla no es una barrera:** quitar los objetivos de la consola no bastaba; por MCP `memoria_cliente` los seguía dando. Se quitan en la herramienta y el test lo comprueba en las cuatro.
- **En la portada, cada pestaña tiene dos botones (el encendido y el apagado):** en un guion de Playwright, `[role="tab"]:visible`.
- **Una maqueta con clases propias no hereda las reglas del móvil de la portada** (que buscan estilos en línea): las columnas van en línea (`grid-template-columns`) y lo demás, en `RESPONSIVO`.
- **Una respuesta fija no lleva cifras de ejemplo:** «avísame si pasa del 80 %» dentro del texto es un número sin origen y el auditor la bloquea. El ejemplo va sin número.
- **`Registro` antepone su prefijo:** apunta `valor`, no `firmar.valor`, o sale `firmar.firmar.valor`. Para volver a apuntar una cifra ya calculada sin redondearla otra vez, `Registro.guardada`.
- **Los tests del orden del catálogo quitan lo nuevo por su nombre** (`NUEVAS_71`): una herramienta nueva se añade a esa lista y a la del MCP de Lucía (`tests/mcp.test.ts`).
- **Sembrar ejemplos «si aún no están», no «si está vacío»:** si alguien preguntaba antes de abrir cumplimiento, los ejemplos no aparecían.
- **Next en desarrollo vuelve a pintar las páginas abiertas** al cambiar un fichero, y con la web recompilando un test nuevo puede tardar minutos en importar: para la vista previa antes de pasar tests.
- **Un formulario con acción de servidor se vacía al volver con un error:** la acción devuelve lo escrito y el formulario lo pone en `defaultValue`.
- **Dos carpetas con nombre parecido:** `datos/actas/` es el acta del MCP (§7ah); las actas de reunión van en `datos/reuniones/`.
- **Una barrera que mira a la persona, no a la pantalla:** lo de otra entidad se quita en `fichaDe` y en el guardián (`soloDeLaEntidad`); la consola, el informe y el visor de documentos lo heredan. El test lo comprueba por ocho herramientas de la gestora.
- **Un nombre de entidad es texto libre:** en el id de una cifra va sin tildes ni espacios, o no se puede citar por referencia.
- **Una lista de trabajo no es una lista de hallazgos:** lo que la gestora ya ve en la ficha (perfil, impuestos) no es una tarea; en «Tu semana» solo va lo que alguien espera de ella.
- **En una columna flex con su propio scroll, lo que lleva `overflow: hidden` se encoge a cero** (la tarjeta del aviso medía 0 px y otra pieza tapaba su botón): `flex: none`.
- **Un fichero guardado con reglas viejas** (el lunes de `datos/lunes/`) se compara por su versión antes de usarlo.
- **`cuandoTexto` ya empieza por «el»:** no se le pone otro delante.
- **Un PDF generado y un PDF de banco parten el texto distinto:** uno da «Qué esperamos» en un trozo y el otro palabra a palabra. La cabecera de una tabla se busca por títulos agrupados por huecos, no por palabras sueltas.
- **Un rango partido en dos líneas** («4,25-» y «4,50 %») se pega sin espacio al unir las líneas de una celda.
- **Una reunión de dos días sale dos veces en el calendario de un banco central:** se guarda el día de la decisión (el segundo).
- **Lo repasado a mano se hereda solo si el original no cambió ni una palabra:** si no, un texto en claro viejo acabaría explicando una previsión nueva.
- **Un enlace que llega al cliente se valida en el núcleo,** no en el formulario: `pattern` ayuda a la gestora, pero quien decide es `decidirCita`.
- **Varios ficheros de tests a la vez con la web arrancada** cortan por tiempo los dos tests que recorren todas las respuestas fijas; con la web parada pasan.
- **El navegador compila el `pattern` de un campo con la marca «v»:** un guion dentro de una clase (`[a-z0-9-]`) lo invalida entero y el campo deja pasar cualquier cosa, con un error solo en la consola. Va escapado (`\\-`), y se prueba con `checkValidity()` y un valor malo.
- **Una tolerancia de redondeo deja pasar un céntimo:** para probar que una tabla que no cuadra no se usa, cambia la cifra en euros, no en céntimos.
- **El chat no pinta citas de markdown (`>`):** las palabras de otro (el comentario del gestor) van entre «comillas», con quién las dijo, su fecha y su página.
- **Una sección nueva en una herramienta que ya existe no mueve el catálogo:** once secciones en `informe_del_banco` cuestan una descripción más larga, no once herramientas.
- **El Hedge de la gestora nombra las cifras de un cliente con su alias delante:** al repetir una consulta como el cliente, el id sale sin él. Se comparan las dos formas.
- **«Qué puede ver este cliente» no es una lista:** se pregunta al guardián, repitiendo la consulta como él. Una lista en la pantalla se queda vieja con la primera herramienta nueva.
- **Un PDF de una página web es su hoja de impresión:** `beforeprint` abre lo plegado también con Cmd+P; el botón solo llama a `window.print()`.
- **`innerText` de algo dentro de un `details` cerrado sale vacío:** en un guion, cuenta los elementos o ábrelo antes.
- **Al pasar un almacén a asíncrono, un `await` olvidado es un dato que no se guarda** y los tests no siempre lo ven: `pnpm lint` (promesas sin esperar) va con cada cambio. vitest no comprueba tipos: `pnpm typecheck` en la raíz y en `apps/web`.
- **`todos()` de un cajón da los documentos sin su clave:** lo que hace falta al listar (el alias de una persona) va dentro del documento.
- **Leer-cambiar-guardar en dos pasos se pisa con dos peticiones a la vez:** todo cambio va dentro de `cambiar(clave, f)`; «crear si no existe» también.
- **Un recibo que solo guarda lo citado no dice todo lo que miró la respuesta:** una respuesta sin cifras de otros clientes puede nombrarlos. El recibo lleva todas las consultas del turno.
- **Un número pequeño sin unidad es casi siempre un recuento:** «3 clientes» no es el 3,2 % de nadie.
- **Las herramientas en paralelo acaban en cualquier orden:** en un test, compara los nombres ordenados.
- **Con `claude -p`, si hay `ANTHROPIC_API_KEY` en el entorno, Claude Code la usa siempre** (lo dice su documentación): para gastar de la suscripción hay que lanzarlo sin ella. `--bare` no lee la sesión de la suscripción y `--safe-mode` apaga los servidores MCP.
- **Un ejemplo en un prompt no puede ser un dato de verdad:** «28.910,04 €» era lo que vale la cartera de Lucía y la respuesta de un eval.
- **La vista previa del navegador, con el panel oculto, no deja pulsar ni hacer capturas:** entrar y medir con `javascript_tool` sí funciona.
- **postgres.js vuelve a codificar un JSON pasado como parámetro `jsonb`:** `$1::jsonb` con un texto ya en JSON llega como una cadena y `p->>'campo'` da nulo. Se pasa como texto y se convierte en la base: `($1::text)::jsonb`.
- **Una función que una política necesita tiene que existir antes que la política:** `ve_a` lee `sec.personas` y la política de `sec.personas` llama a `ve_a`; en plpgsql el cuerpo no se comprueba al crearla, en SQL sí.
- **El código de la plataforma se prueba rompiéndolo:** quitar a propósito una política y ver que el test falla. Un test de aislamiento que cuenta filas concretas (77 y 11) falla; uno que solo mira «no hay error» no.
- **En la imagen de Postgres de Supabase, `postgres` no es superusuario:** el esquema `storage` es de `supabase_admin`. Lo que la base local necesita de más lo crea él (`supabase/local/antes.sql`).
- **Un rol es de todo el servidor, no de una base:** con una base de pruebas al lado, «desde cero» no puede borrar `faro_app`; la migración lo acepta ya creado.
- **`service_role` no tiene permiso sobre las tablas de Hedge:** una comprobación antes de sembrar se hace antes de ponerse en su papel, o por una función.
- **Un fichero SQL con su `begin` y su `commit` no se lanza por una conexión con varias en el grupo** (postgres.js lo rechaza): se le quitan y se lanza dentro de `sql.begin`.
- **Ordenar textos en la base depende de su idioma** («de la cartera» antes o después de «Pablo»): en un test, se ordena en el código.
- **`jsonb` no conserva el orden de las claves de un objeto** y un fichero sí: las respuestas y los recibos salían distintos. Lo que tiene que volver igual se guarda también como `json` (`escrito`).
- **`select … for update` pide el permiso de UPDATE** de la política: quien solo puede mirar no podría ni leer dentro de `cambiar`. Para que dos no cambien lo mismo, un cerrojo por clave (`pg_advisory_xact_lock`).
- **Un UPDATE o un DELETE que la política no deja no da error: cambia cero filas.** Hay que mirar cuántas cambió y decirlo (`SinPermiso`).
- **Postgres no guarda el carácter nulo ni medio emoji** en un texto o un JSON: un recorte con `slice` que parte un emoji rompe el guardado. `cortar()`.
- **`with ordinality` no admite lista de columnas con tipos:** `jsonb_array_elements(x) with ordinality as t(k, posicion)` y sacar los campos de `k`.
- **Una función en una política se llama una vez por fila** si recibe una columna, y una función SQL con `set search_path` no se incrusta. Con `(select f())` o `col in (select g())` se calcula una vez por consulta. Hay que medir con volumen: con la demo no se ve.
- **Probar que dos puertas dan lo mismo encuentra fallos en la vieja:** la de ficheros borraba el canal de un cliente al llegar su extracto.
- **Un guion de Python con trozos de TypeScript (`${…}`) dentro de un heredoc** lo para el comprobador de comandos: el guion va en un fichero del scratchpad.
- **«Tomar la que está en marcha, o empezar una» no aguanta dos a la vez** cuando no hay ninguna: cada una crea la suya. Se resuelve después de crear. Lo encontró el test con procesos.
- **Matar `tsx` no mata el proceso que corre:** `tsx` lanza otro `node`. Para un proceso que se cae de verdad, `node --import tsx`.
- **Dos `next dev` del mismo proyecto chocan en `.next`:** cada uno con su `FARO_NEXT_DIR`. La cookie vale en todos los puertos de `localhost`.
- **Una recompilación de Next con la página abierta puede dejar el chat vacío** aunque la conversación esté guardada: recarga antes de dar algo por roto.
- **MCP sin estado:** lo que el asistente dice al saludar (sus capacidades) solo llega en esa petición; lo que haga falta después va en la sesión.
- **Las pantallas de MCP Apps se prueban con un anfitrión de prueba** (un iframe con `sandbox="allow-scripts"` que contesta `ui/initialize`), servido un momento desde la web local: el navegador de la app abre como imagen, sin guiones, lo que está fuera del proyecto.
- **La conformidad no presta constantes del servidor que juzga:** las de MCP Apps están copiadas de la especificación.
- **Excel con ExcelJS:** los botones de filtro tapan el final de una cabecera alineada a la derecha (se le da sangría); `#,##0.######` deja una coma suelta en un entero; una celda unida no ajusta su alto sola (se calcula); el estilo se pone antes de unir, porque al unir se copia; un borde blanco grueso hace de hueco entre dos tarjetas. Para verlo de verdad, se abre en Microsoft Excel: Vista Rápida lo pinta con otra tipografía y sin formatos condicionales. Excel no abre dos libros con el mismo nombre.
- **`pnpm test` entero, con 66 ficheros, deja sin tiempo a los dos tests que lo recorren todo** (ataques y barreras): si fallan por tiempo, se pasan solos (`pnpm vitest run tests/evals.test.ts tests/ataques.test.ts`, unos 100 s).
