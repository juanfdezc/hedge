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
9. **Prototipo de UI** en un canvas de diseño (privado): chat del cliente (web y móvil), consola del gestor y cómo se implementa. Lenguaje visual: base de GPTadvisor (tinta #0E1020, fondo #F6F6FA, violeta #6A4FF0, cian #0A8FBE, degradado rosa-violeta-cian, Hind Madurai), estructura de Tuyo (saldo grande con céntimos en gris, tarjetas con sombra, píldoras, recibos y deslizador para enviar) y piezas de Vellum (rejilla de puntos, chips de fuente en Geist Mono, traza del agente).
10. **Ciclo de una propuesta:** borrador (Faro) → enviada (cliente) → en revisión (gestor) → aprobada, cambiada o rechazada → ejecutada en el banco por el gestor. Cada paso guarda quién, cuándo y con qué cifras.
11. **El agente responde en bloques tipados** (texto, cifra con cita, barras, tabla, propuesta, aviso) que pinta la interfaz; el modelo no escribe HTML.
12. **Mascota animada de Faro**: un pequeño faro con ojos; flota, parpadea y barre con su luz mientras piensa. La traza de herramientas aparece paso a paso.
13. **Modo proactivo en la consola del gestor**, como cuenta GPTadvisor en su web: un evento (p. ej. el comité del 18/11) dispara la revisión de carteras y deja alertas y propuestas listas.
14. **Lo que puede hacer Faro depende del tipo de servicio de cada subcartera, no del cliente.** El informe PDF (p. 7) divide al cliente B en tres subcarteras a 27/10/2026: asesorada (1.469.797,46 €), gestión discrecional (547.236,21 €) y no asesorada (43.225,26 €).
    - *Asesorada:* Faro propone y el cliente lo envía al gestor.
    - *No asesorada:* informa y simula lo que el cliente elija, sin recomendar.
    - *Discrecional:* explica lo que decide el gestor dentro del mandato.
    - El campo de servicio vive en la base de datos. El guardián lo lee y solo da al agente las herramientas permitidas (crear_propuesta solo en asesoradas).
    - Lucía (Excel) se trata como asesorada, como supuesto para la demo, porque el Excel no indica el servicio.
15. **Cartera modelo del comité** = reparto objetivo por clase de activo que publica el comité de inversiones de Orvenza para cada perfil (Comité 18/11/2026, p. 5). Es la referencia para medir desvíos.
16. **Faro bajo control y a la vista** (idea de Tuyo).
    - El gestor tiene interruptores por capacidad (proponer, avisar, fiscalidad) y un botón para pausar Faro.
    - Cada acción de Faro deja un "recibo" visible para el gestor (qué hizo, cuándo, con qué cifras), que es la misma traza que exige MiFID II.
    - Al aprobar o rechazar, Faro redacta el mensaje al cliente y el gestor lo edita y lo envía.
    - El cliente puede encargarle vigilancias (umbral de renta variable, resumen semanal, comité) que se paran con un toque.
17. **Motor de cálculo determinista** (`src/motor`, TypeScript + decimal.js, sin modelo de lenguaje). Tests en `tests/`, que se lanzan con `pnpm test`.
    - **Qué hace:** lotes FIFO (LIRPF art. 37.2), traspasos con coste y antigüedad heredados (art. 94), ventas con resultado fiscal, regla de recompra, escala del ahorro 19-30 % (arts. 66 y 76), simulación de venta y de traspaso, y valoración por clase de activo.
    - **Fuente de cada cifra:** cada una lleva las filas del extracto y el artículo que la explican.
    - **Regla de recompra según si el valor cotiza** (DGT V1885-17):
      - Fondos no cotizados: un año (art. 33.5.g). Por eso la pérdida de −8,07 € del 31/03 no computa entera.
      - ETF y ETC: dos meses (art. 33.5.f).
      - Si se recompra menos de lo vendido, solo se aplaza la parte proporcional. La pérdida aplazada se libera al vender las participaciones recompradas.
    - **Correcciones al prototipo** (la caché del propio Excel confirma la primera):
      - Efectivo final: 927,00 € (no 927,01). La fila 7 vale 2.419,87 € porque Excel redondea el medio céntimo hacia arriba.
      - Total: 28.910,04 €, sumando las posiciones redondeadas. Ganancia sobre lo aportado: 4.710,04 €.
      - Traspaso de 4.000 € del S&P 500: la ganancia que se aplaza es de 656,92 €, porque salen las participaciones más antiguas (FIFO), no ≈565 €.
      - Venta de todo el ETF de semiconductores: +1.301,77 € (se descuentan los 2 € de comisión de venta) y 247,34 € más de impuesto.
    - **Resumen fiscal 2026:** base del ahorro 850,59 € (894,01 − 43,42), cuota 161,61 €, sin retenciones.
    - **Simplificaciones pendientes:** no se comprueba si la venta que libera una pérdida aplazada es definitiva (sin nueva recompra), ni la compensación con años anteriores.
18. **El prototipo ya usa las cifras del motor.**
    - Total 28.910,04 €, efectivo 927,00 € e invertido 27.983,04 €.
    - Ganancia aplazada al traspasar: 328,46 €, 656,92 € y 971,63 € para 2.000, 4.000 y 6.000 €.
    - Venta de 4.000 € del S&P 500: +656,92 € con 124,82 € de retención.
    - Venta de todo el ETF de semiconductores: +1.301,77 € y 247,34 € más de impuesto, con la base en 2.152,36 €.
    - El texto de la regla de recompra ya distingue el plazo de un año (fondos) del de dos meses (cotizados).
19. **Importador de ficheros nuevos** (`pnpm importar`, detalle en `docs/datos.md`).
    - Se lee y valida en TypeScript y se escribe con una sola función SQL transaccional por fichero, que solo puede ejecutar `service_role`. Las capas siguen fuera de la API pública.
    - Si un Excel trae fórmulas sin valor guardado, el importe se recalcula como REDONDEAR(participaciones × precio; 2). Una diferencia de un céntimo es un aviso; más es un error.
    - Un ISIN fuera del catálogo no bloquea: se clasifica por el nombre y queda `clasificacion_supuesta`, porque de esa ficha depende el plazo de la regla de recompra.
    - Un extracto trae el histórico completo, así que uno nuevo de la misma cartera sustituye sus movimientos. Bronze guarda los dos ficheros.
    - Ejemplo nuevo: Pablo R. (no asesorada, perfil dinámico) está cargado en Supabase y cuadra con su Excel (efectivo 2.575,25 €, total 14.996,42 €).
    - Dependencias: unpdf 2.2.3 en lugar de 3.1.0 (publicada hoy) para respetar la antigüedad mínima de pnpm. El script de instalación de esbuild queda denegado (`allowBuilds`), porque tsx no lo necesita.
20. **Herramientas del agente** (`src/herramientas`, 9 herramientas, mismas para el chat y el MCP).
    - **Una sola puerta:** `ejecutarHerramienta` valida la entrada con zod, toma el cliente de la sesión (nunca de la entrada), comprueba que la cartera es suya, aplica el tipo de servicio y los interruptores del gestor. Nunca lanza: devuelve `ok: false` con un motivo que el modelo puede explicar.
    - **Cifras con evidencia desde el origen:** cada herramienta apunta sus cifras en un `Registro` al calcularlas (filas del Excel, página del PDF, artículo o supuesto). El auditor solo tendrá que comprobar que cada número del texto está en esa lista.
    - **Servicio por herramienta:**
      - En una no asesorada no hay `comparar_con_modelo` ni distancia al modelo, porque compararla con la cartera modelo de su perfil sería una recomendación personalizada (MiFID II).
      - En una discrecional no hay `simular_operacion`, porque las órdenes las decide el gestor.
      - `crear_propuesta` solo existe en asesoradas.
    - **Simular reutiliza el motor entero:** las operaciones se añaden como movimientos ficticios y se recalcula todo. Así sale gratis que vender el S&P 500 libera la pérdida de 8,07 € que la regla de recompra había diferido: 191,51 € más de IRPF, no 193,05.
    - **Rentabilidad:** TIR ponderada por dinero (como XIRR), anual y del periodo. La TWR necesita precios diarios que el extracto no trae, y se dice así.
    - **Lo que falta del catálogo de la arquitectura:** `vision_comite`, `buscar_informes`, `eventos_y_riesgos` y `escenarios`. Necesitan las páginas de los PDF de estrategia en Supabase.
21. **Bucle propio y auditor de cifras** (`src/agente`).
    - **Bucle manual en lugar del Tool Runner:** el auditor tiene que poder descartar un borrador antes de que entre en la historia, y cada llamada tiene que quedar en la traza.
    - **El modelo no ve las evidencias:** recibe `datos` y `avisos`. Las cifras con su fuente se quedan en el servidor, y así la interfaz las enseña como chips sin depender de que el modelo cite bien.
    - **Qué acepta el auditor:** el redondeo que se ve en el texto ("unos 28.910 €" vale, "casi 29.000 €" no) y no mira el signo ("una pérdida de 8,07 €"). Las constantes de la ley (tramos y 19 %) se pueden citar sin herramienta.
    - **Qué pasa con un borrador malo:** no se guarda; se pide reescribirlo con un mensaje `system`, como mucho dos veces, y después se bloquea con un texto prudente. Mejor no responder que inventar.
    - **Sistema fijo y cacheado igual para todos.** La ficha del cliente va como mensaje `system` detrás de su primera pregunta. En el prompt solo viaja el alias, nunca el nombre.
22. **Web: espacio de trabajo pnpm sin mover el núcleo** (`apps/web`, Next.js 16).
    - El plan era pasar `src/` a `packages/`. Se quedó en `src/` como paquete `faro` con mapa `exports`, y `apps/web` lo importa con `transpilePackages`. Mover todo a tres días de la entrega rompía rutas de scripts, tests y documentación sin ganar nada.
    - **Una sola fuente de cifras:** el panel del cliente y la consola del gestor llaman a las mismas herramientas que el modelo. Nada se calcula en la interfaz salvo sumar patrimonios con `decimal.js`.
    - **SSE en lugar de WebSocket:** el chat solo necesita servidor → cliente, y así funciona igual en Vercel.
    - **Las fuentes se enseñan desde el servidor:** el evento `fin` trae las cifras citadas con su evidencia; la interfaz subraya cada cifra en el texto y la abre con su fuente, sin depender de que el modelo cite bien. Si una herramienta se repite, cada cifra se cita una vez (la más reciente).
    - **Interruptores en vivo:** el gestor los cambia en la consola y valen ya en el chat y en las sesiones MCP abiertas (`controles` como función).
    - **Bandeja con historial:** cada propuesta guarda quién y cuándo la creó, aprobó o rechazó, con nota. Solo se decide una vez. Faro no ejecuta nada: si se aprueba, la tramita el gestor en el banco.
    - **Claude simulado** para enseñar y probar la web sin créditos, avisado en pantalla. No sustituye la prueba con Claude real.
23. **Sin botón de aprobar: hilos entre el cliente y su gestor** (acordado con el usuario el 12/12).
    - Aprobar en la web daba a entender que algo se ejecutaba. En la realidad el gestor tramita en el banco por su cuenta. Ahora Faro **lleva** lo que el cliente quiere decir (`crear_propuesta` en una asesorada, con las cifras del motor; `derivar_a_gestor` en cualquier servicio) y abre un hilo.
    - **Estados:** nuevo → visto → respondido → confirmado. Cada paso queda en `historial` (MiFID II). Sustituye a `decidirPropuesta`.
    - **Lo hecho lo dice el dato, no un botón** (cambio del 12/12, a petición del usuario): no hay «tramitado». Cuando la entidad manda el siguiente extracto del cliente, Faro compara sus movimientos con los de antes y, si están las operaciones de una propuesta abierta, la confirma con las filas como prueba y avisa al cliente (`src/herramientas/confirmar.ts`). No exige los mismos importes: el gestor puede ajustarlos.
    - **Faro proactivo sin gastar:** la respuesta del gestor aparece sola en el chat del cliente (`/api/avisos`, cada 5 s). No pasa por el modelo: son sus palabras, tal cual. Se marca entregada cuando el chat confirma que la ha enseñado, no al pedirla (si la página se recarga antes, vuelve a salir).
    - **El modelo se entera:** en la siguiente pregunta, las respuestas que no conocía van como mensaje `system`, marcadas como datos y no como instrucciones. El auditor acepta las cifras que escribió el gestor (origen `gestor`). `mensajes_gestor` responde a «¿qué me ha dicho?».
    - Pendiente: la versión en Supabase (`agent.hilos`, migración `20261212180000`, sin aplicar, ya con estos estados).
24. **Fuentes de la entidad: Faro no da de alta a nadie** (12/12, a petición del usuario).
    - Como en la arquitectura de GPTadvisor, hay fuentes, agente y canales. El MCP es un canal (Claude, ChatGPT o Copilot hablan con Faro). Los datos los pone la entidad.
    - En el reto, la fuente es una carpeta (`datos/entrada`) con lo que exporta la banca de la entidad y una ficha de clientes (`fichas.json`, su CRM). `CarpetaEntidad` la sincroniza sola; lo que no cuadra o no tiene ficha no se carga y se dice en `/fuentes` y en `pnpm fuentes`.
    - Se quita el formulario de alta de la consola del gestor. En producción, cada fuente sería un conector (API, SFTP o el MCP de la entidad) con el mismo lector y las mismas comprobaciones.
    - Un fichero nuevo del mismo cliente pone al día sus datos y conserva los ids de sus carteras, para que hilos e interruptores sigan valiendo.
25. **«Mientras no mirabas» y alertas, sin modelo** (12/12).
    - Herramienta `eventos` (al final de `HERRAMIENTAS`): próximas citas del calendario del banco y carteras asesoradas o discrecionales con la renta variable a 10 puntos o más de su modelo. En una no asesorada no se avisa del desvío: sería una recomendación personalizada.
    - El calendario es `datos/ref/calendario.json`, resumido de la p. 2 del informe «Calendario de eventos y mapa de riesgos» de Orvenza (18/11/2026), como la cartera modelo sale de la p. 5 del comité. Sin cifras: el texto es del comité, y las fechas «inicio» o «mediados» de mes van marcadas como aproximadas.
    - El cliente ve «Mientras no mirabas» al entrar (extractos nuevos desde su última visita, desvío y lo que viene), solo si el gestor deja a Faro avisar de eventos. El gestor ve las mismas cosas como alertas.
    - Vencimientos: ningún extracto ni informe del reto trae fechas de vencimiento; cuando una fuente las traiga, irán como un evento más.
    - Arreglo: `cargarCartera` guardaba el cálculo por id de cartera y, como un extracto nuevo conserva el id, seguía enseñando la cartera vieja. Ahora la caché va por lista de movimientos.
26. **Visión del comité con su página** (12/12).
    - `vision_comite` (al final de `HERRAMIENTAS`) devuelve lo que opina el comité del 18/11/2026: la matriz de preferencias (pp. 3 y 4) con lo que ha cambiado, el mensaje para el cliente (p. 2), las ideas que entran y salen (p. 6), el próximo comité (p. 7) y la cartera modelo del perfil (p. 5, como cifras).
    - La matriz está en `datos/ref/comite.json`, resumida del PDF y sin cifras en los motivos. Los 6 informes de estrategia están ahora en `datos/estrategia/` para poder abrir la página citada.
    - En asesoradas y discrecionales cruza la visión con cada producto: lo asigna a una línea de la matriz por palabras de su nombre o, si no, por su clase. Es un supuesto y se dice así; lo que no encaja (planes, seguros, mixtos) queda sin línea, sin inventarle una visión.
    - En una no asesorada solo cuenta la visión general: cruzarla con sus productos, o filtrar las ideas por su perfil, sería una recomendación personalizada.
    - Las ideas que entran llevan el perfil mínimo del comité: Faro dice si encajan con el perfil del cliente (primer paso de la idoneidad, decisión 27).
27. **Idoneidad en las propuestas** (12/12). MiFID II exige que lo que se recomienda en asesoramiento sea idóneo para el cliente (art. 25.2 de la Directiva 2014/65/UE y art. 54 del Reglamento Delegado 2017/565). `src/herramientas/idoneidad.ts` comprueba lo que se puede comprobar con los datos:
    - **perfil** (bloquea): la propuesta no puede alejar la cartera de la cartera modelo de su perfil. Cuenta como alejarse que la parte fuera del modelo suba más de 1 punto y quede por encima del 10 %;
    - **complejidad** (bloquea en perfiles conservador y moderado): productos apalancados, inversos o derivados, por el nombre (supuesto). Un producto fuera del catálogo da aviso;
    - **concentración** (aviso): un solo producto por encima del 40 %;
    - **comité** (aviso): ir hacia algo que el comité infrapondera.

    Si no es idónea, `crear_propuesta` no abre hilo (`estado: 'no_enviada'`) y Faro ofrece contárselo al gestor con `derivar_a_gestor`, que es quien decide. En una asesorada, `simular_operacion` ya devuelve la idoneidad; en una no asesorada no, porque sería recomendar. El gestor ve las comprobaciones bajo cada propuesta.

    De paso se corrigió el motor: traspasar «todo» un fondo fallaba porque el importe redondeado a céntimos, dividido por el precio, daba unas milésimas de participación de más. `simularTraspaso` acepta las participaciones exactas. `VERSION_MOTOR = '2026.12.12.3'`.
28. **«Mientras no mirabas» lo dice Faro, no la página** (12/12). Antes era una tarjeta fija en la web; ahora Faro abre la conversación por su cuenta, como un asistente proactivo.
    - Al entrar, el chat pide `/api/chat` con `{apertura: true}`. El servidor (`novedadesPara` en `lib/servidor.ts`) mira qué ha pasado desde la visita anterior: extractos que ha mandado la entidad y citas del calendario del banco en los próximos 7 días (solo si el gestor deja avisar de eventos).
    - Si no hay nada, o el cliente está en pausa, o ya se intentó en esta sesión, responde 204 y **no se llama al modelo**. Así cuesta como mucho una llamada por sesión.
    - Si hay algo, `responder()` recibe `APERTURA` como turno del cliente (la web no lo enseña) y `notaApertura()` como mensaje de sistema. Faro usa las herramientas y el auditor como en cualquier respuesta.
    - El panel de posiciones añade la rentabilidad de cada producto sobre lo invertido (plusvalía latente ÷ coste FIFO), como cifra con su fuente. No tiene en cuenta el tiempo; la de la cartera entera, con TIR, la da `rentabilidad`.
    - La portada (`/entrar`) es una sala de demo: dice que un cliente real no la ve (entra desde la app de su banco), explica en tres pasos cómo llega Faro, y cada cliente enseña su valor, su reparto, su tipo de servicio y una pregunta para probar.
29. **Lo que ve el cliente y lo que ve el gestor** (12/12). El cliente ve la respuesta y nada más del cómo: ni consultas al motor, ni reescrituras del auditor, ni chips de fuentes. Al tocar una cifra, la fuente se dice en palabras (`FuentesCliente`, `src/herramientas/fuente-cliente.ts`): «Tu extracto del banco: la compra del 18/11/2025 de Vanguard U.S. 500…», «Informe del banco «Orvenza Comite Inversiones 18nov2026», página 5». El gestor ve la traza y la fuente técnica (fichero y filas).
30. **Visor del original para el gestor** (12/12). Cada fuente se abre dentro de Faro: un extracto como en Excel, con las filas citadas resaltadas y saltando de una a otra; un PDF en su página. `/api/documento` solo atiende al gestor y busca el fichero por su nombre entre los que Faro conoce (`Datos.documento`): nunca recibe una ruta. Bajo cada propuesta, un botón por operación abre solo los lotes que mueve (sus filas FIFO), y otro, todo lo que usó el motor.
31. **El Faro de la gestora** (12/12). La gestora tiene su propio Faro, al lado de su consola, sobre todos sus clientes y solo los suyos.
    - Puerta aparte (`src/herramientas/gestor.ts`, `ejecutarHerramientaGestor`): es la profesional, así que puede analizar cualquier cartera y simular también en la discrecional, donde decide ella. Los interruptores que pone a Faro con sus clientes no la limitan a ella. Un cliente de otro gestor responde igual que uno que no existe.
    - Herramientas propias: `mis_clientes` (valor, servicio, renta variable frente al modelo y mensajes pendientes), `mensajes_clientes`, `borrador_respuesta`, `quien_tiene` (producto, zona o clase; «EE. UU.» se busca por sus formas habituales y se dice como supuesto) y `oportunidades_fiscales` (ganancias realizadas frente a pérdidas latentes, con la regla de recompra y que un traspaso no realiza nada). Además, las del cliente con un campo `cliente`. Las cifras de cada cliente llevan su alias delante para no mezclarse.
    - «Fuera de perfil» solo en asesoradas y discrecionales: en una no asesorada el desvío se enseña, pero el banco no le recomienda acercarse al modelo.
    - **Borradores, nunca envíos.** `borrador_respuesta` pasa el texto por el mismo auditor de cifras antes de guardarlo en el hilo (`Datos.guardarBorrador`); la consola lo pone en el cuadro de respuesta para que la gestora lo revise y lo envíe ella. Al contestar, el borrador se borra.
    - Mismo bucle (`bucle()` en `src/agente/bucle.ts`), con su prompt (`SISTEMA_GESTOR`, `VERSION_PROMPT_GESTOR`). Habla de los clientes por alias; la pantalla pone el nombre.
    - El saludo de entrada («tienes un mensaje por contestar, Lucía M. y Ana P. están fuera de perfil, lo próximo del calendario…») se calcula en la consola, sin modelo: es inmediato, gratis y siempre igual con los mismos datos.
32. **Tres carriles: sin modelo, con modelo y nunca el modelo** (12/12). No todo tiene que pasar por Claude.
    - **Sin modelo** (`src/agente/plantillas.ts`): los botones del chat y el saludo de entrada («Mientras no mirabas») tienen siempre la misma forma. Se responden con plantillas fijas a partir de las herramientas: mismo guardián, mismo auditor y la misma historia de la conversación, pero inmediatos, sin coste y siempre iguales con los mismos datos. La traza lo dice («Respuesta fija, sin modelo»). Si el gestor apaga una función, la plantilla lo dice igual que el modelo.
    - **Con modelo**: lo que el cliente escribe con sus palabras, y lo que exige decidir o redactar («Prepárame una propuesta…», «Prepárame la respuesta a Lucía»). Claude encadena herramientas y el auditor revisa cada cifra. La ficha del cliente le llega en su primer turno, aunque la conversación empezara con un botón.
    - **Nunca el modelo**: las cifras (motor), los permisos (guardián), el saludo de la gestora (recuentos de la consola) y la confirmación por el extracto.
    - «¿Qué me recomiendas vender?» solo es botón en una no asesorada, y su respuesta fija explica por qué Faro no recomienda (sería asesoramiento, que el banco no presta en ese servicio), da cómo va cada producto sobre su coste, ofrece calcular lo que costaría vender el que elija y pasarle la pregunta al gestor. En una asesorada, la misma pregunta escrita va al modelo, que sí puede proponer.
    - Los rechazos del guardián por tipo de servicio dicen también qué sí se puede hacer, para que el modelo (o un harness por MCP) no se quede en un «no puedo».
    - No hace falta RAG con embeddings ni entrenar un modelo: los datos del cliente son tablas que calcula el motor, y los informes del banco son pocos y cortos (ver §33). Predecir mercados no es tarea de Faro: cuenta lo que dice el comité, con su página, como opinión suya.
33. **`buscar_informes`: búsqueda por palabras, no RAG con embeddings** (12/12). Para «¿qué dice el banco del petróleo?» Faro busca en los informes del banco (`src/herramientas/informes.ts`) y devuelve el trozo literal con su informe y su página.
    - Son seis PDF cortos (36 páginas). Un BM25 por página, con raíces de palabra y las formas de EE. UU. juntas, encuentra la página buena sin índices externos, al momento y siempre igual. Con embeddings se ganaría poco y se perdería la cita exacta y la repetibilidad.
    - Se quitan cabeceras y pies: lo que se repite en casi todas las páginas de un informe o en tres o más informes. El título y la fecha salen de la primera página.
    - Los porcentajes de cada trozo se apuntan como cifras con esa página como fuente, así que el auditor los acepta y el cliente ve de dónde salen («Sale tal cual de un documento del banco: Faro solo la cita»). El gestor abre el PDF en esa página.
    - Si no encuentra nada, lo dice y pide al modelo que no complete con lo que sepa. Es la opinión del banco, nunca una predicción de Faro.
    - La tienen el cliente (los tres servicios: no se cruza con su cartera) y la gestora. Va al final de los dos catálogos para no romper la caché. `VERSION_PROMPT = '2026-12-12.4'`, `VERSION_PROMPT_GESTOR = '2026-12-12.g2'`.
34. **Evals en tres capas, y un auditor también de acciones** (12/12). Los evaluadores probarán Faro con clientes nuevos. Ver `evals/README.md`.
    - **Ingesta:** clientes inventados con su historia completa, escritos como los exportarían bancos distintos, conocidos e inventados al azar, y comparados al céntimo con la verdad. Ficheros rotos a propósito, que se tienen que parar o avisar. Lo inaceptable es leer mal sin avisar. Gratis y repetible por semilla. La página Fuentes lo enseña en palabras y lo repite en vivo con clientes nuevos.
    - **Barreras:** un modelo de guion que se porta mal contra el auditor, el guardián, los interruptores, la idoneidad, la puerta de la gestora y el MCP. Gratis. Las capas 1 y 2 corren también en `pnpm test`.
    - **Agente:** preguntas doradas y adversariales con Claude de verdad, corregidas con reglas (textos que tienen que aparecer, frases prohibidas con la negación permitida, herramientas usadas y rechazadas, mensajes al gestor) y sin modelo de juez. Gasta, así que la lanza el usuario (`pnpm evals --agente --real`).
    - Lo que encontraron y se arregló: «F. ejecución» no se reconocía como fecha; una fila duplicada pasaba sin aviso (ahora se avisa si es idéntica a otra en fecha, tipo, producto e importes); las constantes de la ley (21 %, 6.000 €…) servían de coartada a una cifra inventada que coincidiera («rinde un 21 %»): ahora solo valen en una frase que hable de impuestos.
    - **Auditor de acciones** (`afirmacionesFalsas`): Faro no ejecuta ni envía, así que un borrador que diga «he vendido», «he traspasado», «he dado la orden» (o, en el Faro de la gestora, «he enviado la respuesta») se reescribe o se bloquea como una cifra sin origen. La negación («no lo he vendido») se permite.
    - Los xlsx del corpus fijan las fechas internas del zip: los bytes ya no cambian al regenerarlos.
35. **Dos tipos de cliente: de banca privada, con su gestor, y por su cuenta** (12/12). Faro lo usan también inversores de un bróker o neobanco, sin gestor ni asesoramiento.
    - La ficha lleva `canal`: `banca_privada` (por defecto) o `por_su_cuenta`. Un cliente por su cuenta solo puede tener carteras no asesoradas (se comprueba al cargar).
    - Las herramientas que suponen un banco detrás llevan `soloBancaPrivada` (`crear_propuesta`, `derivar_a_gestor`, `mensajes_gestor`, `eventos`, `vision_comite`, `buscar_informes`, `plan_al_modelo`): no salen en su catálogo y el guardián las rechaza diciendo qué sí puede hacer. Como siempre, en la capa de herramientas y no en el prompt, así que un harness por MCP hereda lo mismo.
    - Sus botones no hablan de gestor ni de comité («¿Qué me recomiendas vender?» le dice que la decisión y la orden son suyas, en la app de su entidad), no recibe avisos del calendario del banco y la gestora no lo ve. Ejemplo: Diego S. (`pnpm ejemplo:diego`), un CSV de neobanco con un ETF de energía.
36. **«¿Cómo me afecta…?» y «¿A quién llamo?»: exposición, no previsión** (12/12). Ante un tema de mercado (el petróleo, los tipos, China…), Faro dice cuánto hay expuesto y lo que opina el comité, nunca qué va a pasar.
    - Los temas están en `datos/ref/temas.json`: cómo se reconocen en una pregunta y qué productos tocan, por su nombre o su clase (supuesto, y se dice). Explicaciones generales sin cifras; la exposición indirecta de los fondos amplios se dice como desconocida, porque Faro no tiene su composición.
    - `como_me_afecta` (cliente): por producto, cartera y total, en euros y porcentaje. A un cliente de banca privada le añade la línea del comité con su página; a uno por su cuenta, no.
    - `a_quien_llamar` (gestora): sus clientes con exposición directa, de más a menos, con qué hacer según el servicio (asesorada: llamar y simular; discrecional: contar el mandato; no asesorada: informar sin recomendar).
37. **Preparar la reunión** (12/12). `preparar_reunion` junta en una hoja lo que la gestora necesita: cada cartera (valor, resultado, TIR, renta variable frente al modelo, cuota del año, pérdidas que aún no cuentan), los cambios del comité en sus productos, lo que viene en el calendario y los mensajes abiertos. Los **temas para hablar** salen de reglas sobre esos datos, distintos según el servicio, no del modelo. Botón fijo «Prepárame la reunión con…» con el primer cliente que espera respuesta.
38. **Volver al modelo: el plan lo calcula el código** (12/12). `plan_al_modelo` (asesorada para el cliente; asesorada y discrecional para la gestora).
    - Reglas fijas: primero traspasos entre fondos, de las clases que sobran a las que faltan, sin tributar (LIRPF 94.1.a); sale antes lo que el comité infrapondera y entra en lo que sobrepondera. Después, ventas solo para la liquidez que pide el modelo: primero lo que está en pérdidas, luego lo que el comité infrapondera, luego lo que menos gana por euro. No se mueven desvíos de menos de un punto ni operaciones de menos de 100 €. Lo que no se puede cubrir con lo que tiene (una clase sin ningún fondo) queda dicho: el producto lo elige el gestor.
    - Se simula entero con el motor y se pasa la idoneidad. Sus operaciones (`paraProponer`) van tal cual a `crear_propuesta` si el cliente quiere enviárselas al gestor: el modelo no inventa otro plan.
    - Lucía: traspasar todo el S&P 500 y 5.568 € del MSCI World a Euro Gov, y vender 808 € del ETF de semiconductores. Fuera del modelo, del 54,0 % al 7,0 %, con 65,10 € más de IRPF; idóneo, con aviso de concentración. Faltarían alternativos y oro, sin producto.
    - Botón fijo para el cliente asesorado: «¿Cómo volvería a mi perfil?». Sustituye al botón que mandaba al modelo «Prepárame una propuesta…».
39. **¿A quién le encaja este producto?** (12/12). `clientes_para_producto` (gestora): un producto del catálogo o una idea del comité frente a cada cartera de sus clientes, con el perfil mínimo de la idea, la complejidad para perfiles prudentes y el hueco en su clase frente al modelo. Una idea que el comité saca no le encaja a nadie. Las no asesoradas salen aparte (solo informar). Las carteras con solo informe PDF quedan «sin datos»: buena parte no tiene clase (fondos, previsión, seguros) y no se inventa. Es por dónde empezar, no una propuesta.
    - Versiones: `VERSION_PROMPT = '2026-12-12.6'` y `VERSION_PROMPT_GESTOR = '2026-12-12.g5'`.
40. **Lo que se responde con datos no pasa por el modelo, también si se escribe** (12/12). «¿Cuánto tengo en renta fija?» no tenía respuesta: el motor daba el peso de cada clase, pero no los euros, y el modelo no puede multiplicar (el auditor lo bloquearía). Y aunque los tuviera, una pregunta así no necesita un modelo.
    - **El motor da los euros de cada clase** (`importePorClase`), sumando posiciones, no peso × total: Lucía, 5.157,78 € en renta fija (17,8 %); las clases suman los 28.910,04 €. `resumen_cartera` los apunta como cifras. `VERSION_MOTOR = '2026.12.12.4'`.
    - **Un informe del banco que agrupa por tipo de producto** (cuentas, depósitos, fondos, previsión, seguros) no dice clases de activo: `posiciones` suma cada grupo con sus páginas y Faro lo dice así, sin inventar cuánto es renta fija. Si un grupo se llama como la clase («Renta Variable» en la no asesorada del Cliente B), eso sí lo dice el banco.
    - **Reconocer lo escrito** (`src/agente/intencion.ts`, `responderCliente` en `carriles.ts`): una pregunta va a una respuesta fija si contiene la frase de una intención, todas sus demás palabras son relleno conocido, encaja con una sola intención y esa plantilla vale para su servicio y canal. Cualquier palabra de más («si vendo», «debería», «por qué», «europea») la manda al modelo. Un «¿y en…?» justo después de una respuesta del modelo sigue con el modelo, porque puede hablar de una simulación. Equivocarse hacia el modelo cuesta céntimos; hacia una plantilla sería contestar otra cosa. Los botones escritos tal cual también se reconocen.
    - Intenciones: cada clase de activo, cómo voy, cada cartera, cada producto, Hacienda, perfil frente al modelo, volver al perfil, calendario, comité, petróleo y qué puedo hacer. Plantillas nuevas sin botón: `clase:<clase>` y `cada_producto`.
    - **Tablas:** las respuestas con varias cifras comparables van en tabla markdown (producto, valor, peso, resultado y rentabilidad; clase frente al modelo; cada cartera). La pinta el chat, con cada cifra pulsable hacia su fuente; un harness por MCP la lee igual, y el auditor comprueba sus cifras como las del texto.
    - La web y `pnpm chat` usan `responderCliente`. Los evals del agente siguen llamando a `responder`, porque miden el modelo. El modelo sigue estando para lo que el código no entiende, también por la API.
41. **Gráficos sin cifras propias, y el calendario entero** (12/12).
    - **El saludo y «¿Qué viene?»** cuentan cada cita como la trae el calendario del banco: cuándo, qué es, qué espera el banco y qué puede mover. Si toca a una clase en la que el cliente tiene dinero, dice cuánto pesa, solo la primera vez. Antes solo se decía el nombre de la cita.
    - **Un gráfico no lleva números:** lleva ids de cifras que ya calculó el motor en la conversación (```grafico y su JSON en una línea; `src/agente/grafico.ts`). El auditor comprueba que cada id existe y es de la unidad del gráfico, y audita el título, las etiquetas y la nota como texto. Si algo no cuadra, se bloquea como una cifra huérfana. Las cifras del gráfico cuentan como citadas, así que cada barra o punto abre su fuente.
    - **`evolucion`** (herramienta nueva, al final de la lista): valor y aportado a fin de cada mes, con los movimientos hasta ese día y el último precio conocido entonces (`src/motor/evolucion.ts`). Cada punto cita las filas de hasta ese día. Como el extracto solo trae precios de operaciones, el gráfico lo dice. Lucía acaba en 28.910,04 € y 24.200,00 €.
    - Gráficos en las respuestas fijas: cómo ha ido (línea, en «¿Cómo voy?»), tu reparto frente al modelo (barras, en el perfil, en lugar de la tabla), hoy, con el plan y en el modelo (volver al perfil) y cómo se reparte tu cartera (en «¿cuánto tengo en…?»).
    - El chat los dibuja en SVG, sin librerías: barras que crecen y una línea que se dibuja, sin animación si el sistema pide menos movimiento. Coste cero: ni modelo ni servicios externos.
    - El modelo todavía no los usa: no ve los ids de las cifras. Si hace falta, se le pasarán y aprenderá el bloque en el prompt.
    - **Precios de mercado externos, para más adelante** (opción 3): una puerta `Precios`, como `Datos`, con cada precio con su fuente y, si falla, los del extracto avisando. EODHD por ISIN es la candidata (plan gratis para probar; unos 20 $/mes los cierres diarios). Ojo a la licencia: los planes personales no permiten enseñar precios a terceros.
