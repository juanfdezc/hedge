# CONTEXTO.md · para retomar Faro con cualquier modelo o agente

> Léelo entero antes de tocar nada. Las reglas están en [`AGENTS.md`](AGENTS.md); aquí está **dónde estamos, qué se decidió y qué falta**.
> Actualízalo al cerrar cada paso (sección "Estado" y "Siguiente paso"). Última actualización: 12/12/2026, paso 4 a medias.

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
| 1 | Arquitectura (`docs/arquitectura.html`), prototipo en un canvas de diseño, repo privado `juanfdezc/faro` | ✅ |
| 2 | Motor determinista `src/motor`: FIFO, traspasos, regla de recompra, IRPF del ahorro, valoración y TIR | ✅ |
| 3 | Supabase por capas, material del reto cargado e importador `pnpm importar` | ✅ |
| 4a | **Herramientas del agente** `src/herramientas` (9 herramientas, guardián y 19 tests) | ✅ |
| 4b | Bucle con Claude (Messages API, streaming), prompt del sistema, auditor de cifras | ⏳ necesita `ANTHROPIC_API_KEY` |
| 5 | Interfaz Next.js (chat del cliente y consola del gestor) y servidor MCP (Streamable HTTP) | ⏳ |
| 6 | Evals (preguntas doradas y adversariales), despliegue en Vercel, vídeo y entrega | ⏳ |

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
  - `gestion.ts` tiene `crear_propuesta` (recalcula con el motor y la deja `pendiente_gestor`) y `derivar_a_gestor`.
  - `datos-locales.ts` lee los ficheros de `datos/` (clientes.json, productos.json, ref/cartera_modelo.json y los Excel). Falta la versión contra Supabase, con la misma interfaz `Datos`.
- **Probar a mano:** `pnpm herramienta <cliente> <herramienta> '<json>'`. Por ejemplo: `pnpm herramienta lucia-m simular_operacion '{"operaciones":[{"tipo":"venta","isin":"IE0032620787","todo":true}]}'`.

### Qué permite cada tipo de servicio

| Herramienta | asesorada | no asesorada | discrecional | Interruptor del gestor |
|---|---|---|---|---|
| resumen, posiciones, movimientos, rentabilidad | ✅ | ✅ | ✅ | pausa |
| fiscalidad | ✅ | ✅ | ✅ | `fiscalidad` |
| comparar_con_modelo | ✅ | ❌ (sería recomendación personalizada) | ✅ (explica el mandato) | — |
| simular_operacion | ✅ | ✅ (sin distancia al modelo) | ❌ (decide el gestor) | `fiscalidad` |
| crear_propuesta | ✅ | ❌ | ❌ | `proponer` |
| derivar_a_gestor | ✅ | ✅ | ✅ | — |

## 5. Clientes de prueba (alias, nunca nombres en los prompts)

| Alias | Carteras | Servicio | Datos |
|---|---|---|---|
| `lucia-m` | `lucia` | asesorada (**supuesto**: el Excel no lo dice) | Excel, perfil moderado |
| `pablo-r` | `pablo` | no asesorada | Excel inventado (`pnpm ejemplo`), perfil dinámico, 3 productos fuera del catálogo |
| `cliente-b` | `b-asesorada`, `b-discrecional`, `b-no-asesorada` | los tres | solo valoración del informe, p. 7 (sin movimientos) |

## 6. Cifras de referencia (si cambian, algo se ha roto)

**Lucía a 30/10/2026** (precios de la última operación):
- Valor 28.910,04 €, aportado neto 24.200,00 €, resultado +4.710,04 €, efectivo 927,00 €.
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

**Cliente B:** 1.469.797,46 + 547.236,21 + 43.225,26 = 2.060.258,93 €.

## 7. Siguiente paso: 4b, el bucle del agente

1. `src/agente/`: bucle propio sobre la Messages API con `@anthropic-ai/sdk`.
   - Modelo `claude-opus-5-5` con `thinking: {type: "adaptive"}`, streaming y `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`).
   - Herramientas con `strict: true` y `eager_input_streaming: true`. Antes de ejecutar, valida con el esquema zod: ya lo hace el guardián.
   - **No** se puede forzar `tool_choice` `any`/`tool` en Opus 5.5 (da 400).
   - El sistema va fijo y cacheado. La ficha del cliente (alias, perfil, carteras y servicios) va en un mensaje `system` intermedio, no en el prompt de arriba.
2. **Auditor de cifras:** extrae los números del borrador (formato español: 28.910,04 €, 79 %) y los cruza con `cifras[]` de las herramientas de ese turno, con tolerancia de redondeo. También acepta valores leídos tal cual de una fila que la herramienta devuelve con su número de fila (`movimientos`). Si alguno no aparece, se pide reescribir sin él.
3. **Traza** en `agent.trazas`: herramientas, entradas, salidas, coste y versión del prompt.
4. Tests del auditor sin API y una prueba manual con la clave del usuario.

Después vienen el paso 5 (web y MCP: `catalogo()` → `tools/list`, `ejecutarHerramienta()` → `tools/call`) y el paso 6.

## 8. Cosas que ya se aprendieron (no repetir)

- El `\b` de JavaScript no trata "é" como letra: usa los lookarounds Unicode de `src/ingesta/productos.ts`.
- **pnpm** tiene antigüedad mínima de versiones. No añadas excepciones en `pnpm-workspace.yaml`: fija una versión anterior. El build de esbuild está denegado a propósito.
- **tsx** compila como CJS fuera del repo. Prueba los scripts dentro de `scripts/` o como tests de vitest.
- **Excel generado por código:** las fórmulas sin valor guardado se recalculan y se avisa.
- **Lucía:** la fila 7 vale 2.419,87 € y el efectivo 927,00 €, no 927,01. Ver `docs/decisiones.md` §17.
- `datos/productos.json` es el catálogo local, igual que `ref.productos`. Un ISIN nuevo se clasifica por el nombre y queda `clasificacion_supuesta`.
