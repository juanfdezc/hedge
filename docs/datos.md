# Cómo entran los datos en Faro

Todo dato recorre el mismo camino. Da igual de dónde venga: un Excel del reto, un PDF del banco o, más adelante, el fichero diario de un custodio.

```
fichero ──► bronze (tal cual + hash) ──► silver (tipado y validado) ──► motor ──► gold (cifras con fuente) ──► herramientas ──► agente / MCP
```

## Lo que nos han pasado y dónde acaba

| Fichero | Qué es | bronze | silver / ref / sec |
|---|---|---|---|
| `Movimientos de la cartera.xlsx` | 77 movimientos de Lucía y la hoja Cuenta | `ficheros` + `filas_excel` (88 filas, con los valores que guarda Excel) | `silver.movimientos` (77), `sec.clientes`, `sec.carteras` (asesorada, como supuesto) |
| `Informe de la cartera.pdf` | Informe del cliente B (2.060.258,93 €) | `ficheros` (páginas: pendiente) | `sec.carteras`: 3 subcarteras con su servicio; `silver.valoraciones` a 27/10/2026, p. 7 |
| `04_Orvenza_Comite_Inversiones_18nov2026.pdf` | Comité del 18/11/2026 | `ficheros` | `ref.comites`, `ref.cartera_modelo` (5 perfiles × 5 clases, p. 5) |
| Otros 5 PDF de estrategia | Perspectivas, Coordenadas, Renta fija, Pulso, Calendario | `ficheros` (páginas: pendiente) | pasajes para citar (pendiente) |
| Normativa | Escala del ahorro 2025+ | — | `ref.tramos_ahorro` |

## Las capas

- **bronze** guarda el fichero tal como llega: nombre, sha256, tamaño y origen, más sus filas (Excel) o sus páginas (PDF). No se modifica nunca. Si llega el mismo fichero dos veces, el hash lo detecta.
- **silver** es lo mismo, pero tipado y validado. Cada fila conserva `fichero_id` y `fila`, que es la fuente de cada cifra. Los movimientos se derivan de bronze con SQL, sin pasar por ningún script intermedio.
- **ref** guarda los datos de referencia del banco y de la ley: productos (si cotizan, de qué clase son), comités, cartera modelo y tramos.
- **sec** guarda clientes y carteras. Aquí vive el **tipo de servicio** de cada (sub)cartera, que decide qué herramientas tiene el agente.
- **gold** guarda la salida del motor (valoración, lotes, resumen fiscal) con su versión. La escribe solo el código.
- **agent** guarda las trazas de cada respuesta y las propuestas con su historial (quién, cuándo y con qué cifras).

## Validaciones al pasar de bronze a silver

Hoy se comprueban con SQL. Mañana las ejecutará el importador.

- Importe = REDONDEAR(participaciones × precio; 2) en compras y ventas: 0 descuadres.
- El efectivo reconstruido coincide con el saldo final del Excel: 927,00 € = 927,00 €.
- Las subcarteras del cliente B suman el total del informe: 2.060.258,93 €.
- Todo ISIN de un movimiento existe en `ref.productos`; si no, el fichero se rechaza con la fila exacta.

## Ficheros nuevos ("probamos con ejemplos nuevos")

1. **Mismo formato** (otro Excel de movimientos): `importar <fichero>` lo sube a Storage, crea bronze, valida y crea silver. Si un ISIN no está en `ref.productos`, se pide su ficha antes de seguir. El motor recalcula gold.
2. **Otro formato** (otro banco u otras columnas): se escribe un adaptador que traduce sus columnas al contrato de `silver.movimientos`. El resto no cambia.
3. **PDF de cliente:** se guarda el texto por página. Las cifras que se extraen van a silver con su página y se cuadran contra los totales del propio informe.
4. **PDF de estrategia:** se trocea por página para citarlo, y lo estructurado (cartera modelo, vistas tácticas) va a `ref`, versionado por fecha de comité.

## En producción

En un banco real, los datos llegarían a diario por SFTP o API del custodio: ficheros de posiciones y movimientos (CSV, o SWIFT MT535/MT536), precios de un proveedor y altas de clientes desde el CRM. Cada fuente es un adaptador más hacia bronze, y el contrato de silver no cambia.
