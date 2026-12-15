/**
 * Las pantallas de Hedge dentro de la conversación (MCP Apps, extensión `io.modelcontextprotocol/ui`, especificación
 * 2026-01-26; decisión 90 y `docs/plataforma.md` §10b). Una herramienta lleva en `_meta.ui.resourceUri` una pantalla
 * `ui://hedge/…`; el asistente la pinta en un iframe aislado y le pasa el **resultado de la herramienta**
 * (`ui/notifications/tool-result`): lo que se ve son las cifras del motor, nunca el texto del modelo.
 *
 * Cada pantalla tiene dos versiones (decisión 98). La del cliente no enseña la fuente de cada cifra ni las notas de método:
 * solo la fecha de sus datos, como en la web, donde la fuente sale al tocar la cifra. La de la gestora, sí: con su fuente
 * y sus avisos debajo. El servidor sirve una u otra según quién abre la sesión, no según lo que pida el asistente.
 *
 * De momento son pantallas para ver: no llaman a herramientas, no piden red (`connect-src 'none'`, la política por
 * defecto) y no escriben en la conversación. Si el asistente no las admite, la herramienta contesta igual, en texto.
 * El protocolo de la pantalla está escrito a mano (unas decenas de líneas de postMessage, como enseña la especificación):
 * el SDK de MCP Apps (D8) espera el sí del usuario.
 */
export const EXTENSION_UI = 'io.modelcontextprotocol/ui';
export const MIME_PANTALLA = 'text/html;profile=mcp-app';
const VERSION_PROTOCOLO_UI = '2026-01-26';
export const VERSION_PANTALLAS = '2026-12-15.p3';

export interface Pantalla {
  uri: string;
  nombre: string;
  descripcion: string;
  /** La herramienta cuyo resultado pinta. */
  herramienta: string;
  /** El documento, para el cliente (sin fuentes) y para la gestora (con la fuente de cada cifra). */
  html: Record<VozPantalla, string>;
}

export type VozPantalla = 'cliente' | 'gestor';

/** ¿El asistente admite pantallas? Lo dice al saludar, en `capabilities.extensions`. */
export function admitePantallas(capacidades: unknown): boolean {
  const ext = (capacidades as { extensions?: Record<string, { mimeTypes?: unknown }> } | undefined)?.extensions?.[EXTENSION_UI];
  return Array.isArray(ext?.mimeTypes) && ext.mimeTypes.includes(MIME_PANTALLA);
}

/** Lo común: estilos con las variables del asistente (y las de Hedge si no las da) y el diálogo con el asistente. */
function documento(titulo: string, pintar: string, voz: VozPantalla): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<style>
:root { color-scheme: light dark; --fondo: var(--color-background-primary, #fbfaf6); --tarjeta: var(--color-background-secondary, #ffffff);
  --tinta: var(--color-text-primary, #17201b); --gris: var(--color-text-secondary, #5f6b64); --linea: var(--color-border-primary, #e3e6e1);
  --acento: #2f7d4f; --bien: var(--color-text-success, #2f7d4f); --mal: var(--color-text-danger, #b3412e); --aviso: var(--color-text-warning, #a8651c);
  --letra: var(--font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif); --mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, monospace); }
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; color: var(--tinta); font: 14px/1.45 var(--letra); }
main { padding: 14px 16px 16px; display: grid; gap: 12px; }
.cabeza { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--gris); }
.cabeza b { color: var(--tinta); font-weight: 600; }
.seto { width: 18px; height: 18px; flex: none; }
.tarjeta { background: var(--tarjeta); border: 1px solid var(--linea); border-radius: 14px; padding: 14px 16px; display: grid; gap: 10px; }
.titulo { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.titulo b { font-size: 15px; }
.pildora { font-size: 11px; padding: 2px 8px; border-radius: 99px; border: 1px solid var(--linea); color: var(--gris); white-space: nowrap; }
.valor { font-size: 28px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.datos { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.dato { display: grid; gap: 1px; }
.dato span { font-size: 12px; color: var(--gris); }
.dato b { font-variant-numeric: tabular-nums; font-weight: 600; }
.sube { color: var(--bien); } .baja { color: var(--mal); }
.barra { display: flex; height: 10px; border-radius: 99px; overflow: hidden; background: var(--linea); }
.barra i { display: block; height: 100%; }
.leyenda { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--gris); }
.leyenda span::before { content: ""; display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; background: var(--c); }
.fuente { font-size: 11.5px; color: var(--gris); }
.cliente { display: grid; gap: 6px; padding: 10px 0; border-top: 1px solid var(--linea); }
.cliente:first-of-type { border-top: 0; padding-top: 0; }
.motivo { display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: start; font-size: 13px; }
.etiqueta { font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em; padding: 2px 6px; border-radius: 6px; color: #fff; background: var(--c); white-space: nowrap; }
.avisos { margin: 0; padding-left: 16px; font-size: 11.5px; color: var(--gris); }
.vacio { color: var(--gris); }
.barras { display: grid; grid-template-columns: minmax(80px, 38%) minmax(40px, 1fr) auto; gap: 8px 10px; align-items: center; font-size: 12.5px; }
.barras .cat { color: var(--gris); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pista { min-width: 0; }
.pista i { display: block; height: 12px; border-radius: 4px; background: var(--c, var(--acento)); min-width: 3px; }
.barras b { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
svg.linea { width: 100%; height: auto; display: block; overflow: visible; }
svg.linea .eje { font-size: 15px; fill: var(--gris); font-family: var(--letra); }
svg.linea .ultimo { font-size: 16px; font-weight: 650; font-family: var(--letra); }
.total { display: flex; justify-content: space-between; gap: 8px; border-top: 1px solid var(--linea); padding-top: 8px; font-size: 13px; }
.mono { font-family: var(--mono); font-size: 12px; }
</style>
</head>
<body>
<main id="hedge"><p class="vacio">Esperando a Hedge…</p></main>
<script>
(function () {
  "use strict";
  var raiz = document.getElementById("hedge");
  // La gestora ve de dónde sale cada cifra; el cliente, no (la tiene en la web, al tocarla).
  var GESTORA = ${voz === 'gestor'};
  var siguiente = 1, pendientes = {};
  function enviar(m) { window.parent.postMessage(m, "*"); }
  function pedir(metodo, params) {
    var id = siguiente++;
    enviar({ jsonrpc: "2.0", id: id, method: metodo, params: params });
    return new Promise(function (ok) { pendientes[id] = ok; });
  }
  function avisar(metodo, params) { enviar({ jsonrpc: "2.0", method: metodo, params: params || {} }); }
  // Todo se escribe con textContent: nada de lo que llega se interpreta como HTML.
  function el(etiqueta, clase, texto, hijos) {
    var e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    (hijos || []).forEach(function (h) { if (h) e.appendChild(h); });
    return e;
  }
  function seto() {
    var ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "seto"); s.setAttribute("aria-hidden", "true");
    [["12", "11", "9", "#2f7d4f"], ["9", "10", "1.6", "#fff"], ["15", "10", "1.6", "#fff"], ["9.3", "10.3", "0.8", "#17201b"], ["15.3", "10.3", "0.8", "#17201b"]].forEach(function (c) {
      var o = document.createElementNS(ns, "circle"); o.setAttribute("cx", c[0]); o.setAttribute("cy", c[1]); o.setAttribute("r", c[2]); o.setAttribute("fill", c[3]); s.appendChild(o);
    });
    return s;
  }
  // Las cifras llegan como texto decimal ("28910.04"): se escriben en español sin pasar por un número de coma flotante.
  function miles(entero) { return entero.replace(/\\B(?=(\\d{3})+(?!\\d))/g, "."); }
  function decimal(s, signo) {
    s = String(s); var neg = s.charAt(0) === "-"; if (neg || s.charAt(0) === "+") s = s.slice(1);
    var p = s.split("."), t = miles(p[0]) + (p[1] ? "," + p[1] : "");
    return (neg ? "\\u2212" : signo && !/^0(\\.0*)?$/.test(s) ? "+" : "") + t;
  }
  function euros(s, signo) { return decimal(s, signo) + " \\u20ac"; }
  function fecha(iso) { return iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : ""; }
  function sube(s) { return String(s).charAt(0) === "-" ? "baja" : "sube"; }
  // La gestora ve las cifras de un cliente con su alias delante ({lucia-m.resumen.lucia.valor}): vale también así.
  function fuenteDe(cifras, id) { for (var i = 0; i < (cifras || []).length; i++) { var r = String(cifras[i].ref); if (r === "{" + id + "}" || r.slice(-(id.length + 2)) === "." + id + "}") return cifras[i].fuente; } return ""; }
  var entrada = {};
  function avisos(lista) { return GESTORA && lista && lista.length ? el("ul", "avisos", null, lista.map(function (a) { return el("li", null, a); })) : null; }
  // El pie de una tarjeta: la fecha de los datos para todos y, para la gestora, la fuente.
  function pie(texto, fuente) { return el("div", "fuente", texto + (GESTORA && fuente ? " \\u00b7 " + fuente : "")); }
  // Barras horizontales, como las de la web: [[etiqueta, cifra decimal, color?]], escala por la mayor. Tres columnas
  // (nombre, barra, importe): los importes quedan alineados a la derecha, en su columna.
  function barras(filas, formato) {
    var max = 0; filas.forEach(function (f) { var n = Math.abs(Number(f[1])); if (n > max) max = n; });
    var b = el("div", "barras");
    filas.forEach(function (f) {
      var i = el("i"); i.style.width = "max(" + (max ? (Math.abs(Number(f[1])) / max) * 100 : 0) + "%, 3px)";
      if (f[2]) i.style.setProperty("--c", f[2]);
      var cat = el("span", "cat", f[0]); cat.setAttribute("title", f[0]);
      b.appendChild(cat); b.appendChild(el("div", "pista", null, [i])); b.appendChild(el("b", null, formato(f[1])));
    });
    return b;
  }
  function cabeza(texto) { var c = el("div", "cabeza", null, [seto()]); c.appendChild(el("b", null, "Hedge")); c.appendChild(document.createTextNode(" \\u00b7 " + texto)); return c; }
  ${pintar}
  function mostrar(r) {
    raiz.textContent = "";
    if (!r || r.isError || !r.structuredContent) {
      var t = r && r.content && r.content[0] && r.content[0].text;
      raiz.appendChild(el("p", "vacio", t || "Hedge no ha podido contestar."));
    } else {
      try { pintar(r.structuredContent); } catch (e) { raiz.textContent = ""; raiz.appendChild(el("p", "vacio", "No se ha podido pintar esta respuesta.")); }
    }
    medir();
  }
  function tema(ctx) {
    if (!ctx) return;
    var v = ctx.styles && ctx.styles.variables;
    if (v) Object.keys(v).forEach(function (k) { var val = v[k] ? String(v[k]) : ""; if (/^--[a-z0-9-]+$/.test(k) && val && !/url\\s*\\(|expression\\s*\\(/i.test(val)) document.documentElement.style.setProperty(k, val); });
    if (ctx.theme === "dark" || ctx.theme === "light") document.documentElement.style.colorScheme = ctx.theme;
  }
  var ultimo = 0;
  function medir() {
    var h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h !== ultimo) { ultimo = h; avisar("ui/notifications/size-changed", { width: Math.ceil(document.documentElement.getBoundingClientRect().width), height: h }); }
  }
  window.addEventListener("message", function (ev) {
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id != null && !m.method && pendientes[m.id]) { var ok = pendientes[m.id]; delete pendientes[m.id]; ok(m.result || {}); return; }
    if (m.method === "ui/notifications/tool-input") entrada = (m.params && m.params.arguments) || {};
    else if (m.method === "ui/notifications/tool-result") mostrar(m.params);
    else if (m.method === "ui/notifications/tool-cancelled") { raiz.textContent = ""; raiz.appendChild(el("p", "vacio", "Se ha cancelado.")); medir(); }
    else if (m.method === "ui/notifications/host-context-changed") tema(m.params);
    else if (m.method === "ui/resource-teardown" || m.method === "ping") { if (m.id != null) enviar({ jsonrpc: "2.0", id: m.id, result: {} }); }
    else if (m.id != null && m.method) enviar({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Esta pantalla no hace eso." } });
  });
  if (window.ResizeObserver) new ResizeObserver(medir).observe(document.body);
  pedir("ui/initialize", {
    protocolVersion: "${VERSION_PROTOCOLO_UI}",
    appInfo: { name: "Hedge", version: "${VERSION_PANTALLAS}" },
    appCapabilities: { availableDisplayModes: ["inline"] }
  }).then(function (r) { tema(r.hostContext); avisar("ui/notifications/initialized"); medir(); });
})();
</script>
</body>
</html>
`;
}

/** Tu cartera: lo que vale, lo puesto, el resultado y el reparto (con la fuente de cada cifra, solo para la gestora). */
const PINTAR_CARTERA = `
  var CLASES = { renta_variable: ["Renta variable", "#2f7d4f"], renta_fija: ["Renta fija", "#7fb38f"], liquidez: ["Liquidez", "#c9b27c"], alternativos: ["Alternativos", "#8f86c9"], oro: ["Oro", "#d29b3c"] };
  var SERVICIO = { asesorada: "Asesorada", no_asesorada: "No asesorada", discrecional: "Discrecional" };
  function pintar(s) {
    var carteras = (s.datos && s.datos.carteras) || [];
    raiz.appendChild(cabeza(typeof entrada.cliente === "string" ? "la cartera de " + entrada.cliente + ", con la fuente de cada cifra" : GESTORA ? "la cartera, con la fuente de cada cifra" : "tu cartera"));
    if (!carteras.length) { raiz.appendChild(el("p", "vacio", "No hay carteras que enseñar.")); return; }
    carteras.forEach(function (c) {
      var t = el("section", "tarjeta");
      var titulo = el("div", "titulo", null, [el("b", null, c.nombre || c.id)]);
      if (c.servicio) titulo.appendChild(el("span", "pildora", (SERVICIO[c.servicio] || c.servicio) + (c.servicioSupuesto ? " (supuesto)" : "")));
      t.appendChild(titulo);
      t.appendChild(el("div", "valor", euros(c.valor)));
      var datos = el("div", "datos");
      if (c.aportadoNeto != null) datos.appendChild(el("div", "dato", null, [el("span", null, "Has puesto"), el("b", null, euros(c.aportadoNeto))]));
      if (c.resultado != null) datos.appendChild(el("div", "dato", null, [el("span", null, "Resultado"), el("b", sube(c.resultado), euros(c.resultado, true))]));
      if (c.efectivo != null) datos.appendChild(el("div", "dato", null, [el("span", null, "Liquidez"), el("b", null, euros(c.efectivo))]));
      t.appendChild(datos);
      var pesos = c.porClase || {}, barra = el("div", "barra"), leyenda = el("div", "leyenda");
      barra.setAttribute("role", "img");
      var partes = [];
      Object.keys(CLASES).forEach(function (k) {
        var p = pesos[k]; if (p == null || /^0(\\.0*)?$/.test(String(p))) return;
        var i = el("i"); i.style.width = String(p) + "%"; i.style.background = CLASES[k][1]; barra.appendChild(i);
        var l = el("span", null, CLASES[k][0] + " " + decimal(p) + " %"); l.style.setProperty("--c", CLASES[k][1]); leyenda.appendChild(l);
        partes.push(CLASES[k][0] + " " + decimal(p) + " %");
      });
      if (partes.length) { barra.setAttribute("aria-label", partes.join(", ")); t.appendChild(barra); t.appendChild(leyenda); }
      // El reparto en euros, clase a clase (el gráfico «reparto» de la web).
      var importes = c.importePorClase || {}, filas = [];
      Object.keys(CLASES).forEach(function (k) { var v = importes[k]; if (v != null && !/^-?0(\\.0*)?$/.test(String(v))) filas.push([CLASES[k][0], v, CLASES[k][1]]); });
      if (filas.length > 1) t.appendChild(barras(filas, function (v) { return euros(v); }));
      var f = fuenteDe(s.cifras, "resumen." + c.id + ".valor") || c.fuente;
      t.appendChild(pie("Datos a " + fecha(c.fechaDatos), f));
      raiz.appendChild(t);
    });
    var a = avisos(s.avisos); if (a) raiz.appendChild(a);
  }
`;

/** Tu semana (la gestora): quién te espera y por qué, lo más urgente primero. Sin cifras, como la herramienta. */
const PINTAR_SEMANA = `
  var TIPO = { mensaje: ["MENSAJE", "#b3412e"], cita_pedida: ["CITA PEDIDA", "#a8651c"], compromiso_vencido: ["PROMETIDO, VENCIDO", "#b3412e"], cita: ["CITA", "#2f7d4f"], compromiso: ["PROMETIDO", "#5f6b64"] };
  function pintar(s) {
    var d = s.datos || {}, clientes = d.clientes || [], semana = d.semana || {};
    raiz.appendChild(cabeza("tu semana, del " + fecha(semana.desde) + " al " + fecha(semana.hasta)));
    var t = el("section", "tarjeta");
    t.appendChild(el("div", "titulo", null, [el("b", null, clientes.length ? (clientes.length === 1 ? "Te espera 1 cliente" : "Te esperan " + clientes.length + " clientes") : "Nadie te espera esta semana"), el("span", "pildora", "Lo ordena el código")]));
    clientes.forEach(function (c) {
      var bloque = el("div", "cliente", null, [el("b", "mono", c.cliente)]);
      (c.motivos || []).forEach(function (m) {
        var tipo = TIPO[m.tipo] || [String(m.tipo).toUpperCase(), "#5f6b64"];
        var e = el("span", "etiqueta", tipo[0]); e.style.setProperty("--c", tipo[1]);
        bloque.appendChild(el("div", "motivo", null, [e, el("span", null, m.texto)]));
      });
      t.appendChild(bloque);
    });
    if ((d.tranquilos || []).length) t.appendChild(el("div", "fuente", "Sin nada pendiente: " + d.tranquilos.join(", ") + "."));
    raiz.appendChild(t);
    var a = avisos(s.avisos); if (a) raiz.appendChild(a);
  }
`;

/** Cómo ha ido: el valor frente a lo aportado, mes a mes (el gráfico «evolucion» de la web, en una línea). */
const PINTAR_EVOLUCION = `
  var NS = "http://www.w3.org/2000/svg";
  function svg(etiqueta, atributos, texto) {
    var e = document.createElementNS(NS, etiqueta);
    Object.keys(atributos).forEach(function (k) { e.setAttribute(k, String(atributos[k])); });
    if (texto != null) e.textContent = texto;
    return e;
  }
  var MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function mes(iso) { var p = String(iso).split("-"); return MES[Number(p[1]) - 1] + " " + p[0].slice(2); }
  function corto(n) { var a = Math.abs(n); return (n < 0 ? "\\u2212" : "") + (a >= 1e6 ? (a / 1e6).toFixed(1).replace(".", ",") + " M\\u20ac" : a >= 1e3 ? Math.round(a / 1e3) + " mil \\u20ac" : Math.round(a) + " \\u20ac"); }
  function pintar(s) {
    var d = s.datos || {}, puntos = d.puntos || [];
    raiz.appendChild(cabeza((typeof entrada.cliente === "string" ? "cómo ha ido la cartera de " + entrada.cliente : "cómo ha ido tu cartera") + ", mes a mes"));
    var t = el("section", "tarjeta");
    if (puntos.length < 2) { t.appendChild(el("p", "vacio", "Aún no hay meses suficientes para dibujar la línea.")); raiz.appendChild(t); return; }
    var ultimo = puntos[puntos.length - 1];
    t.appendChild(el("div", "titulo", null, [el("b", null, "El valor frente a lo que has puesto"), el("span", "pildora", "del " + fecha(d.desde) + " al " + fecha(d.hasta))]));
    var W = 640, H = 230, IZ = 80, DE = 16, AR = 18, AB = 34;
    var series = [["Valor", "valor", "var(--acento)"], ["Aportado", "aportado", "var(--gris)"]];
    var todos = []; puntos.forEach(function (p) { var vv = Number(p.valor), aa = Number(p.aportado); if (Number.isFinite(vv)) todos.push(vv); if (Number.isFinite(aa)) todos.push(aa); });
    if (!todos.length) { t.appendChild(el("p", "vacio", "Aún no hay datos suficientes para dibujar la línea.")); raiz.appendChild(t); return; }
    var rango = Math.max.apply(null, todos) - Math.min.apply(null, todos) || 1;
    var paso = Math.pow(10, Math.floor(Math.log10(rango)));
    if (rango / paso < 2) paso /= 5; else if (rango / paso < 4) paso /= 2;
    var min = Math.floor(Math.min.apply(null, todos) / paso) * paso, max = Math.ceil(Math.max.apply(null, todos) / paso) * paso;
    var n = puntos.length;
    function x(j) { return IZ + (j * (W - IZ - DE)) / (n - 1); }
    function y(v) { return AR + (1 - (v - min) / (max - min || 1)) * (H - AR - AB); }
    var g = svg("svg", { viewBox: "0 0 " + W + " " + H, "class": "linea", role: "img", "aria-label": "Valor y aportado, mes a mes" });
    [min, (min + max) / 2, max].forEach(function (m) {
      g.appendChild(svg("line", { x1: IZ, x2: W - DE, y1: y(m), y2: y(m), stroke: "var(--linea)" }));
      g.appendChild(svg("text", { x: IZ - 10, y: y(m) + 5, "text-anchor": "end", "class": "eje" }, corto(m)));
    });
    var cada = Math.ceil(n / 6);
    puntos.forEach(function (p, j) {
      if ((j % cada === 0 && n - 1 - j >= cada) || j === n - 1) g.appendChild(svg("text", { x: x(j), y: H - 6, "text-anchor": j === 0 ? "start" : j === n - 1 ? "end" : "middle", "class": "eje" }, mes(p.fecha)));
    });
    series.forEach(function (se, i) {
      var dd = puntos.map(function (p, j) { return (j ? "L" : "M") + x(j).toFixed(1) + "," + y(Number(p[se[1]])).toFixed(1); }).join(" ");
      if (i === 0) g.appendChild(svg("path", { d: dd + " L" + x(n - 1) + "," + (H - AB) + " L" + x(0) + "," + (H - AB) + " Z", fill: se[2], opacity: "0.10" }));
      var trazo = svg("path", { d: dd, fill: "none", stroke: se[2], "stroke-width": i === 0 ? 3 : 2 });
      if (i) trazo.setAttribute("stroke-dasharray", "6 5");
      g.appendChild(trazo);
      puntos.forEach(function (p, j) {
        var c = svg("circle", { cx: x(j), cy: y(Number(p[se[1]])), r: j === n - 1 ? 5 : 3.5, fill: "#fff", stroke: se[2], "stroke-width": 2 });
        c.appendChild(svg("title", {}, mes(p.fecha) + " \\u00b7 " + se[0] + ": " + euros(p[se[1]])));
        g.appendChild(c);
      });
    });
    var fin = y(Number(ultimo.valor));
    g.appendChild(svg("text", { x: x(n - 1) - 8, y: Math.min(H - AB - 4, Math.max(16, fin - 12)), "text-anchor": "end", "class": "ultimo", fill: "var(--tinta)" }, euros(ultimo.valor)));
    t.appendChild(g);
    var l1 = el("span", null, "Valor"); l1.style.setProperty("--c", "var(--acento)");
    var l2 = el("span", null, "Lo que has puesto (aportado neto)"); l2.style.setProperty("--c", "var(--gris)");
    t.appendChild(el("div", "leyenda", null, [l1, l2]));
    var f = fuenteDe(s.cifras, "evolucion." + ultimo.fecha + ".valor");
    t.appendChild(pie("Cada punto, a fin de mes", f));
    raiz.appendChild(t);
    var a = avisos(s.avisos); if (a) raiz.appendChild(a);
  }
`;

/** Lo que te cuestan tus fondos: el coste de cada producto al año, en euros, según su ficha (el gráfico «costes»). */
const PINTAR_COSTES = `
  function pintar(s) {
    var carteras = (s.datos && s.datos.carteras) || [];
    raiz.appendChild(cabeza((typeof entrada.cliente === "string" ? "lo que le cuestan sus productos a " + entrada.cliente : "lo que te cuestan tus productos") + " al año"));
    if (!carteras.length) { raiz.appendChild(el("p", "vacio", "No hay productos con ficha que enseñar.")); return; }
    carteras.forEach(function (c) {
      var t = el("section", "tarjeta");
      t.appendChild(el("div", "titulo", null, [el("b", null, c.nombre || c.id), el("span", "pildora", "según la ficha (KID) de cada uno")]));
      var productos = (c.productos || []).filter(function (p) { return p.costeAnual != null; });
      if (productos.length) t.appendChild(barras(productos.map(function (p) { return [p.nombre, p.costeAnual]; }), function (v) { return euros(v) + " al año"; }));
      if (c.total != null) t.appendChild(el("div", "total", null, [el("span", null, "En total, al año" + (c.sobreLoInvertido != null ? " (" + decimal(c.sobreLoInvertido) + " % de lo invertido)" : "")), el("b", null, euros(c.total))]));
      if ((c.sinFicha || []).length) t.appendChild(el("div", "fuente", "Sin ficha: " + c.sinFicha.map(function (x) { return x.nombre || x; }).join(", ") + "."));
      var f = fuenteDe(s.cifras, "costes." + c.id + ".total");
      t.appendChild(pie("Datos a " + fecha(c.fechaDatos), f));
      raiz.appendChild(t);
    });
    var a = avisos(s.avisos); if (a) raiz.appendChild(a);
  }
`;

const versiones = (titulo: string, pintar: string): Record<VozPantalla, string> => ({
  cliente: documento(titulo, pintar, 'cliente'),
  gestor: documento(titulo, pintar, 'gestor'),
});

export const PANTALLAS: readonly Pantalla[] = [
  {
    uri: 'ui://hedge/cartera',
    nombre: 'Tu cartera',
    descripcion: 'Lo que vale tu cartera, lo que has puesto, el resultado y su reparto.',
    herramienta: 'resumen_cartera',
    html: versiones('Hedge · Tu cartera', PINTAR_CARTERA),
  },
  {
    uri: 'ui://hedge/semana',
    nombre: 'Tu semana',
    descripcion: 'Los clientes que te esperan esta semana y por qué, lo más urgente primero.',
    herramienta: 'mi_semana',
    html: versiones('Hedge · Tu semana', PINTAR_SEMANA),
  },
  {
    uri: 'ui://hedge/evolucion',
    nombre: 'Cómo ha ido',
    descripcion: 'El valor de tu cartera frente a lo que has puesto, mes a mes, en una línea.',
    herramienta: 'evolucion',
    html: versiones('Hedge · Cómo ha ido', PINTAR_EVOLUCION),
  },
  {
    uri: 'ui://hedge/costes',
    nombre: 'Lo que te cuestan tus productos',
    descripcion: 'Cuánto te cuesta al año cada producto, en euros, según su ficha (KID), y el total.',
    herramienta: 'costes_cartera',
    html: versiones('Hedge · Lo que te cuestan tus productos', PINTAR_COSTES),
  },
];

export const pantallaDeHerramienta = (nombre: string) => PANTALLAS.find((p) => p.herramienta === nombre);
export const pantallaDeUri = (uri: string) => PANTALLAS.find((p) => p.uri === uri);
