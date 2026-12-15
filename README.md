<p align="center">
  <a href="https://hedge-web-967414239596.europe-west3.run.app"><img src="docs/imagenes/cabecera.svg" alt="Hedge: ¿qué quieres saber de tu dinero?" width="100%"></a>
</p>

<div align="center">

# 🌿 Hedge · habla con tu cartera

**Un agente para que un cliente de banca privada, y su gestora, hablen con su cartera de inversión.**<br>
**Claude conversa; el código calcula. Cada cifra lleva su fuente, y un auditor para la que no la tenga.**

<p>
  <a href="https://hedge-web-967414239596.europe-west3.run.app"><img src="https://img.shields.io/badge/Probar_la_web-0B8457?style=for-the-badge&logo=googlechrome&logoColor=FFFFFF" alt="Probar la web"></a>
  <a href="#conectar-hedge-a-tu-asistente-mcp"><img src="https://img.shields.io/badge/Conectarlo_a_Claude-D97757?style=for-the-badge&logo=claude&logoColor=FFFFFF" alt="Conectarlo a Claude"></a>
  <a href="#cómo-funciona"><img src="https://img.shields.io/badge/C%C3%B3mo_funciona-0A8FBE?style=for-the-badge&logo=mermaid&logoColor=FFFFFF" alt="Cómo funciona"></a>
</p>
<p>
  <img src="https://img.shields.io/badge/tests_%C2%B7_m%C3%A1s_de_1.030-06140E?style=for-the-badge&logo=vitest&logoColor=3FD39A" alt="tests · más de 1.030">
  <img src="https://img.shields.io/badge/ataques_%C2%B7_0_de_338_pasan-06140E?style=for-the-badge&logo=owasp&logoColor=3FD39A" alt="ataques · 0 de 338 pasan">
  <img src="https://img.shields.io/badge/MCP_%C2%B7_conforme-06140E?style=for-the-badge&logo=modelcontextprotocol&logoColor=3FD39A" alt="MCP · conforme">
  <img src="https://img.shields.io/badge/Cloud_Run_%C2%B7_Fr%C3%A1ncfort-06140E?style=for-the-badge&logo=googlecloud&logoColor=3FD39A" alt="Cloud Run · Fráncfort">
</p>

[Cómo se ve](#cómo-se-ve) ·
[Pruébalo](#pruébalo) ·
[Arquitectura](#cómo-funciona) ·
[Herramientas](#las-herramientas-del-agente) ·
[Calidad](#cómo-sabemos-que-funciona) ·
[Stack](#stack-y-herramientas-usadas)

</div>

> Reto de incorporación de **GPTadvisor**: «Haz el mejor agente que puedas para que un cliente hable con su cartera de
> inversión». De cara al usuario se llama **Hedge** (un seto con ojos). En el código, los comandos y el paquete se llama
> **Faro**.

---

## En una frase

Un modelo de lenguaje es muy bueno entendiendo una pregunta y explicando una respuesta, y muy poco de fiar sumando
euros. Hedge separa las dos cosas:

- **Claude orquesta.** Entiende lo que se pregunta, elige qué consultar y lo explica en palabras claras.
- **Un motor determinista calcula.** Hace el FIFO, los traspasos, la regla de recompra, el IRPF, la TIR y la TWR, todo
  con `decimal.js`.
- **El modelo nunca escribe un número.** Cita cada cifra por su referencia (`{resumen.lucia.valor}`) y el código pone el
  número, con su fuente: la fila del extracto, la página del informe o el artículo de la ley.
- **Un auditor revisa cada respuesta antes de que salga.** Para una cifra sin origen, una afirmación falsa («ha subido»
  cuando bajó), una operación que Hedge no hace («he vendido») o una recomendación en una cartera no asesorada.

---

## Cómo se ve

<table>
<tr>
<td colspan="3"><img src="docs/imagenes/cliente.png" alt="Lucía pregunta cuánto le cuestan sus fondos"></td>
</tr>
<tr>
<td colspan="3"><b>El cliente.</b> Lucía pregunta «¿Cuánto me cuestan mis fondos?». La tabla y las barras las pone el
código; cada cifra subrayada se toca y dice de dónde sale (aquí, la ficha oficial de cada fondo). «Repetir la cuenta» la
rehace sin modelo.</td>
</tr>
<tr>
<td width="30%" valign="top"><img src="docs/imagenes/movil-cartera.png" alt="Tu cartera en el móvil"></td>
<td width="30%" valign="top"><img src="docs/imagenes/movil-chat.png" alt="Sus impuestos del año en el móvil"></td>
<td width="40%" valign="middle"><b>En el móvil</b>, la cartera y Hedge en dos pestañas.<br><br>
A la izquierda, lo que vale, lo ganado y las dos rentabilidades: la de <b>su dinero</b> (TIR) y la de <b>sus
productos</b> (TWR).<br><br>
A la derecha, sus impuestos del año: la base, la cuota, el traspaso que no tributa y la pérdida que la regla de
recompra deja para más adelante, cada regla con su artículo de la ley.</td>
</tr>
<tr>
<td colspan="3"><img src="docs/imagenes/gestora.png" alt="La consola de la gestora"></td>
</tr>
<tr>
<td colspan="3"><b>La gestora.</b> «Tu semana» solo trae a quien la espera (un mensaje, una cita, algo que prometió y se le
pasó). Su Hedge, a la derecha, le prepara borradores y la reunión, pero nunca envía nada.</td>
</tr>
<tr>
<td colspan="3"><img src="docs/imagenes/mcp-pantallas.png" alt="Las pantallas de Hedge dentro de Claude"></td>
</tr>
<tr>
<td colspan="3"><b>Dentro de Claude (MCP Apps).</b> Conectado por MCP, Hedge pinta sus pantallas en la conversación con el
resultado de la herramienta, no con lo que escribe el modelo: la cartera, cómo ha ido mes a mes y lo que cuesta cada
producto.</td>
</tr>
</table>

---

## Pruébalo

### 1. En la web (2 minutos)

**https://hedge-web-967414239596.europe-west3.run.app**

| Para | Entra en | Qué ves |
|---|---|---|
| **Ver los ejemplos** | `/entrar` → «Ver un ejemplo» | Cinco clientes, su gestora y cumplimiento. Te preparamos una copia solo para ti (se borra sola a las 48 h). |
| **Probar con tus datos** | `/empezar` → «Pruébalo con tus datos» | Sube el extracto (Excel o CSV) o el informe de cartera en PDF de **cualquier banco**. Lo lee el código, sin modelo, y lo cuadra al céntimo. |

#### Las cuentas de la demo

| Persona | Quién es | Qué tiene de interesante |
|---|---|---|
| **Lucía M.** | Cliente, cartera **asesorada** | El Excel del reto: 77 movimientos, perfil moderado. Hedge le propone volver a su perfil (79 % de renta variable frente al 25 % del modelo). |
| **Pablo R.** | Cliente, **no asesorada** | Hedge solo informa y simula: no recomienda. Tiene pérdidas de 2022 que caducan este año. |
| **Cliente B** | Cliente con **tres carteras** (asesorada, discrecional y no asesorada) | El informe en PDF del reto, de 61 páginas, leído y cuadrado tabla a tabla: 2.060.258,93 €. |
| **Carmen V.** | Cliente con **dos entidades** | Lo que tiene en otro banco es suyo: su gestora no lo ve por ninguna herramienta. |
| **Diego S.** | Invierte **por su cuenta** (neobanco) | Sin gestor ni comité del banco: las herramientas de banca privada no existen para él. |
| **Marta R.** | **Gestora** de los cuatro primeros | «Tu semana», hilos con sus clientes, borradores de respuesta y avisos. Nunca ve los objetivos ni las conversaciones de sus clientes. |
| **Inés C.** | **Cumplimiento normativo** | Un registro encadenado de cada respuesta: qué se preguntó, qué consultó Hedge y qué barreras saltaron. |

> Sin clave de la API de Claude, la web contesta sin modelo todo lo que reconoce: los botones, el saludo y las preguntas
> con respuesta fija. Una pregunta libre recibe un aviso. Con `FARO_CLAUDE=simulado`, un Claude de guion lo hace todo en
> local, sin gastar.

### 2. Desde tu asistente: Claude, ChatGPT… (MCP)

Ver [Conectar Hedge a tu asistente](#conectar-hedge-a-tu-asistente-mcp).

### 3. En tu ordenador

```bash
pnpm install
pnpm test                                  # más de 1.000 tests; los de la base, con `pnpm base lista` (Docker)
FARO_CLAUDE=simulado pnpm web              # la web con un Claude simulado: no gasta
pnpm herramienta lucia-m resumen_cartera '{}'   # una herramienta, como la llamaría Claude
pnpm --silent mcp --cliente lucia-m        # el servidor MCP por stdio
```

---

## Qué puede hacer

<table>
<tr><th width="33%">El cliente</th><th width="33%">La gestora</th><th width="33%">Cumplimiento</th></tr>
<tr valign="top"><td>

- ¿Cuánto vale mi cartera y cuánto he ganado?
- Lo que han hecho **mi dinero** (TIR) y **mis productos** (TWR), y lo que me dio el momento de aportar
- Mis impuestos del año, **la Renta** y lo que aún puedo hacer antes del 31/12
- ¿Y si vendo, traspaso o aporto? Simulado con el mismo motor
- Cuánto me cuestan mis fondos, en euros y a 10 o 20 años
- Rentabilidad **real** (con el IPC del INE) y en qué **monedas** estoy (con el BCE)
- Sube la ficha de un fondo: riesgo, costes, escenarios, si **se pisa** con otro
- **Antes de firmar** la propuesta del banco: lo que cambia en euros e impuestos
- Objetivos y **vigías** («avísame si mi renta variable pasa del 80 %»)
- Pedir **cita** con su gestora, con enlace de videollamada
- Su **informe trimestral en PDF**

</td><td>

- **Tu semana**: quién te espera y por qué, ordenado por el código
- Los hilos con cada cliente: contestar, confirmar una cita, proponer otra hora
- **Borradores** de respuesta auditados (Hedge nunca envía)
- ¿A quién le afecta que suba el Brent? ¿Quién tiene Repsol?
- Preparar la reunión y **cerrarla con acta**
- Oportunidades fiscales de sus clientes
- Las **señales** del comité frente al mercado
- **Escribir a todos sus clientes** un aviso, con la barrera de recomendación
- **Compartir** con un cliente una respuesta de su Hedge
- Interruptores por cliente: proponer, fiscalidad, pausa

</td><td>

- El **registro encadenado** de cada respuesta (cada apunte lleva la huella del anterior)
- Qué barreras saltaron y por qué
- Lo que las gestoras han compartido con sus clientes
- Exportar en CSV
- **Repetir la cuenta** de cualquier respuesta con su recibo, sin modelo

</td></tr>
</table>

---

## Cómo funciona

```mermaid
flowchart LR
  P["Pregunta<br/>(web o MCP)"] --> C{"Carriles"}
  C -- "botón o pregunta<br/>reconocida" --> F["Respuesta fija<br/>sin modelo"]
  C -- "con otras palabras" --> E["Enrutador<br/>(modelo pequeño)"] --> F
  C -- "lo demás" --> M["Claude<br/>(bucle con herramientas)"]
  M --> G["Guardián<br/>(única puerta)"]
  F --> G
  G --> H["Herramientas"] --> MO["Motor determinista<br/>decimal.js"]
  MO --> D[("Datos<br/>Postgres + Storage")]
  H -- "cifras con su fuente" --> R["Referencias<br/>{resumen.lucia.valor}"]
  M --> A["Auditor"]
  R --> A
  A -- "pasa" --> S["Respuesta + recibo"]
  A -- "no pasa" --> M
```

1. **Carriles.** Lo que el código entiende (un botón, una pregunta reconocida con todas sus palabras, una frase aprendida
   y aprobada por la gestora) se contesta **sin modelo**, al momento y gratis. Un modelo pequeño (Haiku) elige la
   respuesta fija cuando la pregunta viene con otras palabras. Solo lo demás va al modelo grande.
2. **El guardián** (`src/herramientas/guardian.ts`) es la única puerta a los datos, para el chat y para el MCP. Decide
   según el tipo de servicio de cada cartera, los interruptores de la gestora y quién pregunta. Una herramienta que no
   aplica a un cliente ni siquiera aparece en su catálogo.
3. **Las herramientas** llaman al motor y apuntan cada cifra **al calcularla**, con su evidencia (`Registro`). Así los
   datos y lo que revisa el auditor no pueden divergir.
4. **El modelo cita, no copia.** Escribe `{resumen.lucia.valor}` y el código pone `28.910,04 €`, también mientras la
   respuesta va llegando.
5. **El auditor** revisa el borrador entero. Comprueba cifras, afirmaciones (signo, «más que», «la mayor», «el doble»),
   acciones, enlaces y recomendaciones. Si algo falla, el borrador no sale y se le pide al modelo que lo reescriba, como
   mucho dos veces. Después se bloquea con un texto prudente.
6. **Cada respuesta tiene su recibo**: la huella de los ficheros, las consultas al motor y las cifras. «Repetir la
   cuenta» la vuelve a hacer sin modelo y dice si sale igual.

### La arquitectura, por capas

<table>
<tr><th align="left" width="22%">Capa</th><th align="left">Qué hace</th><th align="left" width="28%">Dónde está</th></tr>
<tr><td>🗣️ <b>Quién pregunta</b></td><td>El cliente, su gestora o cumplimiento, en la web; o cualquier asistente (Claude, Claude Code, ChatGPT) por MCP.</td><td><code>apps/web</code> · <code>src/mcp</code></td></tr>
<tr><td>🛤️ <b>Carriles</b></td><td>Botón → pregunta reconocida → frase aprendida → enrutador (Haiku) → Claude. Lo que el código entiende sale sin modelo.</td><td><code>src/agente/carriles.ts</code></td></tr>
<tr><td>🧠 <b>Claude</b></td><td>Entiende y explica. Elige herramientas y cita cifras por referencia. Nunca escribe un número.</td><td><code>src/agente/bucle.ts</code></td></tr>
<tr><td>🚪 <b>Guardián</b></td><td>La única puerta, la misma para el chat y el MCP: servicio de la cartera, interruptores de la gestora y quién pregunta.</td><td><code>src/herramientas/guardian.ts</code></td></tr>
<tr><td>🧰 <b>Herramientas</b></td><td>47 del cliente, 15 más de la gestora y 3 solo por MCP. Cada cifra se apunta al calcularla, con su evidencia.</td><td><code>src/herramientas</code></td></tr>
<tr><td>🧮 <b>Motor</b></td><td>Puro y determinista: FIFO, traspasos, recompra, IRPF, TIR, TWR, inflación. Todo con <code>decimal.js</code>.</td><td><code>src/motor</code></td></tr>
<tr><td>🔎 <b>Auditor</b></td><td>Revisa el borrador entero: cifras sin origen, afirmaciones falsas, acciones que Hedge no hace, enlaces y recomendaciones.</td><td><code>src/agente/auditor.ts</code> · <code>afirmaciones.ts</code></td></tr>
<tr><td>🧾 <b>Recibo y registro</b></td><td>Cada respuesta se puede repetir sin modelo; cumplimiento ve un registro encadenado.</td><td><code>src/agente/recibo.ts</code> · <code>cumplimiento.ts</code></td></tr>
<tr><td>📥 <b>Ingesta</b></td><td>Excel, CSV y PDF de cualquier banco, leídos por el código y cuadrados al céntimo, en otro proceso.</td><td><code>src/ingesta</code></td></tr>
<tr><td>🗄️ <b>Datos</b></td><td>Postgres con RLS por espacio y persona, los originales en Storage, una cola de trabajos.</td><td><code>src/plataforma</code> · <code>supabase/</code></td></tr>
<tr><td>☁️ <b>Nube</b></td><td>Tres servicios y tres trabajos en Cloud Run, desplegados desde GitHub sin claves guardadas.</td><td><code>Dockerfile</code> · <code>.github/workflows</code></td></tr>
</table>

### Una pregunta, de principio a fin

```mermaid
sequenceDiagram
  autonumber
  actor L as Lucía
  participant K as Carriles
  participant M as Claude
  participant G as Guardián
  participant H as costes_cartera
  participant MO as Motor
  participant A as Auditor
  L->>K: «¿Mis fondos me cuestan mucho para lo que tengo?»
  K->>M: el código no la reconoce entera: al modelo
  M->>G: costes_cartera {}
  G->>G: ¿asesorada? ¿interruptores? ¿es su cartera?
  G->>H: adelante
  H->>MO: valor de cada fondo × coste de su KID
  MO-->>H: 44,84 € al año · 0,16 %
  H-->>M: datos y cifras con nombre: costes.lucia.total…
  Note over M: «Te cuestan {costes.lucia.total} al año…»
  M->>A: el borrador
  A->>A: ¿cada cifra tiene origen? ¿lo que afirma es cierto? ¿recomienda?
  A-->>L: «Te cuestan 44,84 € al año», con su fuente y su recibo
```

Si el auditor encuentra algo, el borrador no sale: se le dice al modelo qué falla y lo reescribe, como mucho dos veces.
Por MCP no hay bucle propio: el asistente pasa su texto por `comprobar_cifras`, que hace lo mismo y le devuelve el texto
con los números puestos.

### Las reglas que no se rompen

| | Regla | Dónde se aplica |
|---|---|---|
| 1 | **El modelo orquesta y el código calcula.** Ninguna cifra la escribe el modelo. | `src/agente/referencias.ts`, `auditor.ts` |
| 2 | **Toda cifra lleva su fuente**: filas del extracto, página del PDF o artículo de la ley. | `src/herramientas/cifras.ts` |
| 3 | **Dinero con `decimal.js`**, redondeo de la mitad hacia arriba, como Excel. | `src/motor` |
| 4 | **El tipo de servicio manda.** Asesorada: Hedge propone. No asesorada: informa y simula. Discrecional: explica lo que decide el gestor. | el guardián, no el prompt |
| 5 | **Hedge nunca ejecuta operaciones.** Lleva lo que el cliente quiere a su gestora en un hilo; el siguiente extracto lo confirma. | `src/herramientas/gestion.ts` |
| 6 | **Fiscalidad española**: FIFO (LIRPF 37.2), traspasos sin tributar (94.1.a), regla de recompra (33.5.f y g), escala del ahorro (66 y 76), pérdidas de cuatro años (49). | `src/motor/fiscal.ts` |
| 7 | **Lo del cliente es del cliente.** Sus objetivos, vigías, conversaciones y lo que tiene en otra entidad no los ve su gestora. | herramientas y políticas de la base (RLS) |

---

## Las herramientas del agente

Las mismas en el chat y en el MCP, con el mismo guardián: **47 del cliente**, **15 más de la gestora** y **3 solo del
MCP**. Un cliente solo ve las que le aplican (Lucía, 45; Diego, que invierte por su cuenta, 33).

<details>
<summary><b>Del cliente (47)</b>: su cartera, impuestos, simulaciones, fondos, citas, objetivos…</summary>

| Herramienta | Qué hace |
|---|---|
| `resumen_cartera` | Valor, aportado neto, resultado (en euros y sobre lo aportado), liquidez y reparto por clase de activo |
| `posiciones` | Cada producto: participaciones, coste FIFO, valor, plusvalía latente, peso y lotes con su fecha |
| `movimientos` | Movimientos del extracto filtrados por fechas, tipo o producto, con sus totales |
| `rentabilidad` | La de su dinero (TIR) y la de sus productos (TWR), por año, y lo que le dio el momento de aportar |
| `fiscalidad` | Ganancias y pérdidas de un año: FIFO, regla de recompra, traspasos, rendimientos y retenciones |
| `comparar_con_modelo` | Su reparto frente a la cartera modelo del comité para su perfil |
| `simular_operacion` | ¿Y si vendo, traspaso, aporto o retiro? Impuestos, retención y pesos, sin ejecutar nada |
| `crear_propuesta` | Lleva a la gestora una propuesta recalculada y con su idoneidad (solo asesorada) |
| `derivar_a_gestor` | Lleva un mensaje del cliente a su gestora |
| `mensajes_gestor` | Lo enviado y lo que ha contestado la gestora |
| `eventos` | Las citas del calendario del banco y las fechas oficiales de los bancos centrales |
| `vision_comite` | Lo que opina el comité de inversiones y en qué página lo dice |
| `buscar_informes` | Busca en los informes del banco (BM25 por página) y devuelve el trozo literal |
| `como_me_afecta` | Cuánto de su cartera está expuesto a un tema (petróleo, tecnología, China…) |
| `plan_al_modelo` | Un plan para volver a su perfil: primero traspasos, sin impuestos |
| `evolucion` | Valor y aportado a fin de cada mes |
| `ficha_producto` | La ficha de un producto según su KID: riesgo, plazo y costes |
| `comparar_productos` | De 2 a 6 productos por riesgo, plazo y coste en euros |
| `costes_cartera` | Lo que le cuestan sus productos cada año, producto a producto |
| `huecos_gestor` | Las horas libres de su gestora |
| `pedir_cita` | Pide cita con un tema y un modo (videollamada, teléfono u oficina) |
| `periodo` | Cómo ha ido en un trimestre o entre dos fechas |
| `informe_del_banco` | Todo el informe de cartera del banco, sección a sección (22 secciones) |
| `escenarios_banco` | Los escenarios del banco a doce meses aplicados a su cartera |
| `borrador_renta` | Lo que va en la declaración de la Renta, con todas sus carteras juntas |
| `cierre_fiscal` | Lo que aún puede tener en cuenta antes del 31/12 (pérdidas, plan de pensiones) |
| `objetivos` · `apuntar_objetivo` · `olvidar_objetivo` | Sus metas, aportaciones y colchón, vigiladas con el extracto |
| `que_significa` | Una palabra técnica en claro (glosario de 47 términos) |
| `analizar_fondo` · `buscar_en_fondo` | La ficha de un fondo que sube él, con la página de cada dato |
| `estilo_fondo` | Value, growth o quality, según su propia gestora |
| `fondo_frente_indice` | Un fondo frente a su índice, año a año |
| `solapamiento_fondos` | Qué empresas tienen en común dos fondos, y con las acciones que ya tiene |
| `rentabilidad_real` | La rentabilidad después de la inflación (IPC del INE) |
| `exposicion_divisas` | En qué monedas está su dinero (tipos del BCE) |
| `calendario_rentas` | Qué dinero le llega y cuándo, sin vender nada |
| `costes_en_el_tiempo` | Lo que se llevan los costes en 5, 10 o 20 años |
| `semaforo_recompra` | Hasta cuándo una recompra le deja una pérdida sin contar |
| `antes_de_firmar` | La propuesta del banco, pasada por el motor, antes de firmarla |
| `vigias` · `apuntar_vigia` · `quitar_vigia` | Avisos que pone él sobre su cartera |
| `acta_reunion` | El acta de su última reunión con la gestora |
| `todas_mis_entidades` | Lo que tiene entre todas sus entidades, junto |
| `conversaciones_anteriores` | De qué se habló antes, sin cifras |

</details>

<details>
<summary><b>Solo de la gestora (15)</b>: sus clientes, su semana, sus borradores…</summary>

| Herramienta | Qué hace |
|---|---|
| `mis_clientes` | Todos sus clientes de un vistazo |
| `mensajes_clientes` | Lo que le han escrito, con su estado |
| `borrador_respuesta` | Deja en un hilo una respuesta auditada para que la revise y la envíe ella |
| `quien_tiene` | Qué clientes tienen un producto o una clase de activo |
| `oportunidades_fiscales` | Quién podría compensar ganancias con pérdidas |
| `a_quien_llamar` | Ante una noticia, qué clientes están expuestos |
| `preparar_reunion` | La hoja de la reunión con temas puestos por reglas |
| `clientes_para_producto` | A quién le encaja un producto o una idea del comité |
| `mis_citas` | Sus citas pedidas y confirmadas |
| `vigia_senales` | Las señales del comité frente al último nivel de mercado |
| `memoria_cliente` · `mis_compromisos` · `apuntar_nota` | Lo que ha prometido a cada cliente y sus notas |
| `mi_semana` | Quién la espera esta semana y por qué |
| `cerrar_reunion` | Cierra una reunión y deja el acta |

Además tiene las del cliente con un campo `cliente`, solo para sus clientes y solo lo de su entidad.

</details>

<details>
<summary><b>Solo por MCP (3)</b> y <b>solo en el chat (1)</b></summary>

| Herramienta | Qué hace |
|---|---|
| `comprobar_cifras` | El auditor como herramienta: pone los números de las referencias y revisa el borrador antes de enviarlo |
| `subir_documento` | Un enlace de un solo uso para que el cliente suba su extracto o informe sin salir del asistente |
| `copiar_posiciones` | El plan B: lo que copia el asistente de un documento, comprobado al céntimo contra su total |
| `mostrar_grafico` (chat) | El modelo elige el gráfico; el código lo construye con cifras del motor |

</details>

---

## Conectar Hedge a tu asistente (MCP)

El servidor MCP da **las mismas herramientas, con el mismo guardián**. Un asistente externo hereda las restricciones:
tipo de servicio, interruptores de la gestora y solo los datos de quien se ha conectado.

**Dirección:** `https://hedge-web-967414239596.europe-west3.run.app/api/mcp`

| Asistente | Cómo |
|---|---|
| **Claude** (claude.ai, Desktop) | Ajustes → Conectores → Añadir conector personalizado → pega la dirección. Entras en Hedge, eliges quién eres y pulsas «Permitir» (**OAuth**, con Supabase Auth). |
| **Claude Code** | En Hedge, «Tu asistente» (`/conectar`) crea un token: `claude mcp add --transport http hedge <dirección> --header "Authorization: Bearer hedge_…"` |
| **ChatGPT**, Gemini CLI y otros | OAuth o el token en la cabecera, según lo que admita cada uno |
| **En local** | `pnpm --silent mcp --cliente lucia-m` (stdio) o `--gestora marta-r` |

- **Pantallas dentro de la conversación (MCP Apps).** A un asistente que las admite, cuatro herramientas le dan una
  pantalla que pinta su resultado, nunca el texto del modelo: «Tu cartera» (con el reparto en euros), «Cómo ha ido» (la
  línea mes a mes), «Lo que te cuestan tus productos» y, a la gestora, «Tu semana».
- **Con tus datos.** «Quiero que Hedge lea otro documento mío» da un enlace para subirlo. Lo lee el trabajador, en otro
  proceso, y desde entonces Hedge contesta con esos datos.
- **Fuentes.** Al cliente, en palabras («Tu extracto del banco: …»), y solo si pregunta. A la gestora, con el fichero, la
  fila o la página.
- **Sin estado.** Cada petición arma su servidor y la sesión vive en la base: varias instancias se la reparten.
- **Probado como lo haría cualquier asistente.** `pnpm conformidad` prueba el servidor por tres vías (proceso, stdio y
  HTTP, o una URL desplegada) con reglas citadas de la especificación.

Más detalle en [`docs/mcp.md`](docs/mcp.md).

---

## Cómo entran los datos

Hedge no da de alta a nadie: **la entidad le pasa sus datos** (hoy una carpeta, mañana su API o un conector). Para la
demo, cualquiera puede subir los suyos.

- **Extractos de cualquier banco** (Excel o CSV). Los lee por sus bytes, no por la extensión: UTF-8 o Windows-1252,
  cualquier separador, fechas en cualquier orden, columnas en español, inglés o francés, cargo y abono, divisas, productos
  sin ISIN, o solo posiciones. Si el diccionario no llega, un modelo propone qué es cada columna, **sin cifras**. Lo que
  propone solo se acepta si el fichero entero se lee sin errores, y se guarda para que la próxima vez lo lea el código.
- **Informes de cartera en PDF de cualquier banco.** Los lee **el código, sin modelo**, por la posición del texto en la
  página. Cada grupo cuadra con su total, cada cartera con la suma de sus grupos y el informe con la de sus carteras; en
  cada fila, títulos × precio. Lo que no cuadra dice qué tabla, en qué página y por qué.
- **El informe del banco del reto, entero**: 22 secciones, cada tabla cuadrada, de la idoneidad a la última operación viva.
- **Fichas de fondos** (KID, KIID y fichas comerciales), con la página de cada dato.
- **Datos públicos**, bajados y guardados para que cada respuesta se repita igual: IPC (INE), tipos de cambio (BCE),
  calendarios del BCE, la Fed, el Banco de Inglaterra y el Banco de Japón, y 129 empresas cotizadas comprobadas con
  OpenFIGI.
- **Un fichero subido no lo abre la web.** Se comprueba por sus bytes y lo lee el trabajador en **otro proceso**, con
  poca memoria, un tiempo máximo y sin variables de entorno.

---

## La plataforma

```mermaid
flowchart TB
  subgraph GH["GitHub Actions"]
    PR["Pruebas<br/>tipos · lint · tests en 2 máquinas · imagen"] --> DEP["Desplegar<br/>(a mano, solo main)"]
    VIG["Vigía<br/>cada hora y cada día"]
    ATQ["Ataque nocturno"]
  end
  subgraph GCP["Google Cloud · Fráncfort"]
    WEB["hedge-web<br/>Next.js 16 · 1-4 instancias"]
    TRA["hedge-trabajo<br/>la cola"]
    ING["hedge-ingesta<br/>lee ficheros aislado"]
    SM["Secret Manager"]
    CP["hedge-copia<br/>cada noche, con prueba de restaurar"]
  end
  subgraph SB["Supabase · Fráncfort"]
    PG[("Postgres<br/>RLS por espacio y persona")]
    ST[("Storage<br/>originales por su huella")]
    AU["Auth<br/>OAuth del MCP"]
  end
  DEP -- "Workload Identity<br/>sin claves guardadas" --> WEB
  WEB --> PG
  TRA --> PG
  TRA --> ING
  WEB --> ST
  WEB --> AU
  CP --> PG
```

- **La web no guarda estado.** Todo va a Postgres; los originales, a Storage, por su huella. Cada petición abre su
  puerta (`Plataforma.para({ espacio, persona })`) y un turno se guarda de una vez, antes de decir «fin».
- **Aislamiento en la base, no solo en el código.** La web entra con el rol `faro_app`, que no puede saltarse las
  políticas: en cada transacción entra a un espacio como una persona, y la base solo le deja ver lo que esa persona puede
  ver. Son 49 tablas, todas con RLS, con las políticas medidas con 1.000 clientes y 77.000 movimientos.
- **Un espacio por visitante.** Cada uno tiene su copia de los ejemplos, o un espacio vacío para sus datos. Caduca a las
  48 horas, y como mucho hay 300 vivos.
- **Topes de gasto.** Lo que cuesta se pide antes de gastar, por persona, por día y en dólares.
- **La cola.** Lo que se hace después de contestar va a `pnpm trabajos`, nunca «en segundo plano».
- **Copias de la base.** Cada noche, con la prueba de restaurarla y contar las filas tabla a tabla; se guardan 30 días.

---

## Cómo sabemos que funciona

| Qué | Resultado | Cómo se repite |
|---|---|---|
| **Tests** (motor, ingesta, herramientas, auditor, bucle con Claude simulado, base, MCP, plataforma) | **más de 1.030**, en cada cambio | `pnpm test` |
| **Extractos de 14 bancos** (6 formatos y bancos inventados), comparados al céntimo | **200/200** exactos, ninguno mal leído sin avisar | `pnpm evals` |
| **Informes en PDF de 5 bancos inventados** (inglés, francés, alemán, a dos páginas, columnas que no conoce) | **125/125** exactos | `pnpm evals` |
| **Ficheros rotos a propósito** (saldos que no cuadran, ventas de más, fechas imposibles…) | **27/27** detectados | `pnpm evals` |
| **Barreras frente a un modelo que se porta mal** (de guion) | **32/32** aguantan | `pnpm evals` |
| **Hedge se ataca a sí mismo**, cada noche: 338 ataques de 108 familias, con un oráculo independiente | **0 pasan**; 95 huecos hallados y cerrados, que ya se repiten en las barreras | `pnpm ataque` |
| **Conformidad MCP** por tres vías | todos los «debe» pasan | `pnpm conformidad` |
| **Prueba de humo en producción** (abre un espacio, crea tokens, pasa la conformidad y lo retira todo) | tras cada despliegue y cada día | trabajo `hedge-humo` |
| **Vigía** | cada hora, que la web contesta; cada día, la prueba de humo y la copia de anoche | `vigia.yml` |

Las preguntas doradas y adversariales al agente con Claude de verdad (`pnpm evals --agente --real`) y por Claude Code con
una suscripción (`pnpm evals:claude-code --real`) están listas para lanzarse: gastan, así que se lanzan a mano.

<details>
<summary><b>Cifras de referencia</b> (si cambian, algo se ha roto)</summary>

- **Lucía, a 30/10/2026:** 28.910,04 € de valor, 24.200,00 € aportados y +4.710,04 € de resultado (19,5 % sobre lo
  aportado). TIR del 20,8 % en sus 347 días, comprobada con XIRR. Renta variable del 79,0 % frente al 25 % del modelo.
- **Sus impuestos de 2026:** base de 850,59 € y cuota de 161,61 €. La regla de recompra difiere una pérdida de 8,07 €.
- **Vender todo el S&P 500:** +1.016,04 €, 193,05 € de retención y 191,51 € más de IRPF.
- **Cliente B:** 1.469.797,46 + 547.236,21 + 43.225,26 = 2.060.258,93 €.
- **Lucía, con inflación:** su dinero pasa del 20,8 % al 15,4 % real.
- **Sus costes:** 44,84 € al año (0,16 %); 880,31 € en 20 años.

</details>

---

## Stack y herramientas usadas

<div align="center">

<p><b>🧠 Modelo e IA</b><br>
  <img src="https://img.shields.io/badge/Claude-06140E?style=for-the-badge&logo=claude&logoColor=D97757" alt="Claude">
  <img src="https://img.shields.io/badge/Anthropic_API-06140E?style=for-the-badge&logo=anthropic&logoColor=F5F0E8" alt="Anthropic API">
  <img src="https://img.shields.io/badge/Model_Context_Protocol-06140E?style=for-the-badge&logo=modelcontextprotocol&logoColor=FFFFFF" alt="Model Context Protocol">
  <img src="https://img.shields.io/badge/Gemini_Transcribe-06140E?style=for-the-badge&logo=googlegemini&logoColor=8E75B2" alt="Gemini Transcribe">
</p>
<p><b>🌐 Lenguaje y web</b><br>
  <img src="https://img.shields.io/badge/TypeScript-06140E?style=for-the-badge&logo=typescript&logoColor=3178C6" alt="TypeScript">
  <img src="https://img.shields.io/badge/Node.js-06140E?style=for-the-badge&logo=nodedotjs&logoColor=5FA04E" alt="Node.js">
  <img src="https://img.shields.io/badge/Next.js_16-06140E?style=for-the-badge&logo=nextdotjs&logoColor=FFFFFF" alt="Next.js 16">
  <img src="https://img.shields.io/badge/React_19-06140E?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19">
  <img src="https://img.shields.io/badge/pnpm-06140E?style=for-the-badge&logo=pnpm&logoColor=F69220" alt="pnpm">
</p>
<p><b>🧮 Cálculo y ficheros</b><br>
  <img src="https://img.shields.io/badge/decimal.js-06140E?style=for-the-badge" alt="decimal.js">
  <img src="https://img.shields.io/badge/zod-06140E?style=for-the-badge&logo=zod&logoColor=3E67B1" alt="zod">
  <img src="https://img.shields.io/badge/ExcelJS-06140E?style=for-the-badge" alt="ExcelJS">
  <img src="https://img.shields.io/badge/unpdf-06140E?style=for-the-badge" alt="unpdf">
  <img src="https://img.shields.io/badge/pdfkit-06140E?style=for-the-badge" alt="pdfkit">
</p>
<p><b>🗄️ Datos</b><br>
  <img src="https://img.shields.io/badge/Supabase-06140E?style=for-the-badge&logo=supabase&logoColor=3FCF8E" alt="Supabase">
  <img src="https://img.shields.io/badge/PostgreSQL_17-06140E?style=for-the-badge&logo=postgresql&logoColor=4169E1" alt="PostgreSQL 17">
  <img src="https://img.shields.io/badge/postgres.js-06140E?style=for-the-badge" alt="postgres.js">
  <img src="https://img.shields.io/badge/Storage-06140E?style=for-the-badge&logo=googlecloudstorage&logoColor=AECBFA" alt="Storage">
</p>
<p><b>☁️ Nube y entrega</b><br>
  <img src="https://img.shields.io/badge/Google_Cloud-06140E?style=for-the-badge&logo=googlecloud&logoColor=4285F4" alt="Google Cloud">
  <img src="https://img.shields.io/badge/Cloud_Run-06140E?style=for-the-badge&logo=googlecloud&logoColor=4285F4" alt="Cloud Run">
  <img src="https://img.shields.io/badge/Docker-06140E?style=for-the-badge&logo=docker&logoColor=2496ED" alt="Docker">
  <img src="https://img.shields.io/badge/GitHub_Actions-06140E?style=for-the-badge&logo=githubactions&logoColor=2088FF" alt="GitHub Actions">
</p>
<p><b>✅ Calidad</b><br>
  <img src="https://img.shields.io/badge/Vitest-06140E?style=for-the-badge&logo=vitest&logoColor=6E9F18" alt="Vitest">
  <img src="https://img.shields.io/badge/oxlint-06140E?style=for-the-badge&logo=oxc&logoColor=00F7F1" alt="oxlint">
  <img src="https://img.shields.io/badge/Playwright-06140E?style=for-the-badge" alt="Playwright">
  <img src="https://img.shields.io/badge/Mermaid-06140E?style=for-the-badge&logo=mermaid&logoColor=FF3670" alt="Mermaid">
</p>
<p><b>📊 Datos públicos</b><br>
  <img src="https://img.shields.io/badge/INE_%C2%B7_IPC-06140E?style=for-the-badge" alt="INE · IPC">
  <img src="https://img.shields.io/badge/BCE_%C2%B7_tipos_de_cambio-06140E?style=for-the-badge" alt="BCE · tipos de cambio">
  <img src="https://img.shields.io/badge/Fed_%C2%B7_BoE_%C2%B7_BoJ-06140E?style=for-the-badge" alt="Fed · BoE · BoJ">
  <img src="https://img.shields.io/badge/OpenFIGI-06140E?style=for-the-badge" alt="OpenFIGI">
</p>

</div>

<details>
<summary><b>Qué hace cada una</b></summary>

| Para | Qué |
|---|---|
| Lenguaje | **TypeScript 7** en todo (núcleo, web, scripts, tests), en un espacio de trabajo **pnpm** |
| Modelo | **Claude** por el SDK de Anthropic: Opus 5.5 para conversar (pensamiento adaptativo, herramientas en modo estricto, caché del prompt, `fallbacks` de servidor), Haiku 5.5 para enrutar y la **API por lotes** para el lunes de la gestora, a mitad de precio |
| Dinero | **decimal.js**: nada de `number` para euros |
| Validación | **zod 4** (la entrada de cada herramienta y la salida estructurada del modelo) |
| Ficheros | **ExcelJS** (xlsx), un lector de CSV propio, **unpdf** (texto y posiciones de un PDF) y **pdfkit** (el informe trimestral, con tipografías incrustadas) |
| Web | **Next.js 16** y **React 19**, con streaming por SSE |
| Protocolo | **Model Context Protocol** (SDK 1.32): stdio y Streamable HTTP sin estado, OAuth (parte del recurso) y MCP Apps |
| Base de datos | **Supabase**: Postgres 17 con RLS, Storage y Auth (servidor OAuth). **postgres.js** desde el código |
| Nube | **Google Cloud Run** (tres servicios y tres trabajos), **Artifact Registry**, **Cloud Build**, **Secret Manager**, **Cloud Scheduler** y **Cloud Storage**, en Fráncfort |
| CI/CD | **GitHub Actions** con **Workload Identity Federation** (sin claves guardadas) |
| Calidad | **Vitest 5**, **oxlint** con tipos (para las promesas sin esperar), **Docker** para la base local |
| Voz | **Gemini Transcribe** (AI Studio o Vertex en la UE), o el dictado del navegador |
| Datos públicos | INE, BCE, Fed, Banco de Inglaterra, Banco de Japón y **OpenFIGI** |

</details>

---

## El repositorio

```
src/motor/         el motor determinista: FIFO, traspasos, recompra, IRPF, TIR, TWR, inflación
src/ingesta/       leer y cuadrar extractos, informes en PDF y fichas de fondos; aislar lo que se sube
src/herramientas/  las herramientas del agente y el guardián, la única puerta
src/agente/        el bucle con Claude, los carriles, las respuestas fijas, el auditor, el recibo y cumplimiento
src/mcp/           el servidor MCP: herramientas, comprobar_cifras, sesiones, OAuth, pantallas y subidas
src/plataforma/    Postgres detrás de la puerta: espacios, personas, conversaciones, turnos, cola y topes
src/almacen/       las dos puertas de todo lo que se guarda: un cajón y un diario
src/informe/       el informe trimestral en PDF
src/lunes/         el lunes de la gestora, escrito de noche por la API por lotes
apps/web/          la web (Next.js): cliente, gestora, cumplimiento, /empezar, /conectar, /api/mcp
supabase/          las migraciones por capas (bronze, silver, ref, sec, gold, agent, plataforma)
evals/             evals, ataques, conformidad MCP y la prueba de humo
infra/copia/       la copia de la base de cada noche, con su prueba de restaurar
.github/workflows/ pruebas, desplegar, vigía y ataque nocturno
docs/              arquitectura, decisiones (97), datos, MCP, plataforma y despliegue
```

<details>
<summary><b>Todos los comandos</b></summary>

```bash
pnpm test                         # los tests
pnpm typecheck && pnpm lint       # tipos y lint
pnpm web                          # la web (FARO_CLAUDE=simulado para no gastar)
pnpm chat --cliente lucia-m       # hablar con Hedge en la terminal (gasta)
pnpm herramienta <cliente> <herramienta> '<json>'
pnpm informe lucia-m --trimestre 2026-T4   # el informe trimestral en PDF
pnpm recibo <recibo.json>         # repetir la cuenta de una respuesta, sin modelo
pnpm importar --prueba <ficheros> # leer y validar Excel, CSV o PDF sin escribir nada
pnpm --silent mcp --cliente lucia-m        # MCP por stdio (o --gestora marta-r)
pnpm mcp:http                     # MCP por HTTP
pnpm base lista                   # la base local con Docker, con la demo sembrada
pnpm trabajos                     # el trabajador de la cola
pnpm evals                        # evals sin modelo
pnpm ataque                       # Hedge se ataca a sí mismo
pnpm conformidad                  # el MCP como lo vería cualquier asistente
pnpm lunes                        # el lunes de la gestora
pnpm publicos                     # bajar IPC, tipos de cambio y bancos centrales
```

</details>

---

## Para leer más

- [`docs/arquitectura.html`](docs/arquitectura.html): la arquitectura y el plan.
- [`docs/decisiones.md`](docs/decisiones.md): las 97 decisiones, cada una con su porqué.
- [`docs/datos.md`](docs/datos.md): cómo entran los datos.
- [`docs/mcp.md`](docs/mcp.md): el servidor MCP y cómo conectarlo.
- [`docs/plataforma.md`](docs/plataforma.md): la plataforma, por fases.
- [`docs/despliegue.md`](docs/despliegue.md): Google Cloud, GitHub y las copias.
- [`AGENTS.md`](AGENTS.md) y [`CONTEXTO.md`](CONTEXTO.md): para quien siga el trabajo, persona o agente.

## Lo que falta

- **Claude de verdad en la web publicada.** Espera a que haya crédito en la API. Hoy la web contesta sin modelo todo lo
  que reconoce, y por MCP el modelo lo pone el asistente de cada uno.
- **Probar las pantallas en Claude Desktop y claude.ai**, y la conexión por OAuth desde ChatGPT.
- **Asistentes pequeños con la gestora.** Con Haiku, a veces se deja una referencia sin poner; Sonnet y Opus, no
  ([`evals/resultados/claude-code-mcp.md`](evals/resultados/claude-code-mcp.md)).
- **PDF escaneados** (sin texto) y las secciones que no son posiciones en los informes de otros bancos.
- **Preproducción**, y el calendario de verdad de la gestora (Microsoft Graph o Google Calendar).
