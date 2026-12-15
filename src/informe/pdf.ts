import PDFDocument from 'pdfkit';
import type { FuentesInforme } from './fuentes';
import type { Bloque, Celda, Informe, Nota, Valor } from './tipos';

/**
 * Pinta el informe en PDF (A4). No decide nada: todo lo que se lee viene de `prepararInforme`, ya auditado.
 * Con `fuentes` (las de la web, libres, en `datos/fuentes/`), la tipografía va incrustada y se ve igual en cualquier lector.
 * Sin ellas, salen las estándar del PDF (Helvetica), que solo tienen WinAnsi: por eso el texto pasa por `winAnsi`.
 * Las cifras no llevan ningún número al lado. En la versión de la gestora, cada una es un enlace a su nota del anexo, que va
 * por secciones; la del cliente no lleva anexo ni enlaces: de dónde sale cada cifra no es asunto suyo (lo pidió el usuario,
 * decisión 91), y sigue en el recibo de cada respuesta del chat.
 */

const C = {
  tinta: '#0E1020', gris: '#5B5E73', suave: '#8C8FA3', linea: '#E3E3EC', fondo: '#F6F6FA', acento: '#0B8457',
  acentoClaro: '#E3F6EC', cian: '#0A8FBE', verde: '#12805C', rojo: '#C2373B',
};
/** Nombres con los que cada documento registra sus fuentes: las incrustadas o, si no hay, las estándar. */
const F = { r: 'hedge-texto', b: 'hedge-fuerte', i: 'hedge-nota', m: 'hedge-mono' };
const ESTANDAR = { [F.r]: 'Helvetica', [F.b]: 'Helvetica-Bold', [F.i]: 'Helvetica-Oblique', [F.m]: 'Courier' };
/** La caja de línea de Helvetica: con ella, una fuente incrustada cae en el mismo sitio que una estándar. */
const CAJA = { ascender: 718, descender: -207, lineGap: 0 };
const MARGEN = { izq: 50, der: 50, arriba: 54, abajo: 66 };

/** Las fuentes estándar solo tienen WinAnsi: lo que no está, se cambia por lo más parecido. */
const CAMBIOS: Record<string, string> = { '−': '–', ' ': ' ', ' ': ' ', '→': 'a', '≥': '>=', '≤': '<=', '✓': '', '·': '·' };
export const winAnsi = (s: string) => s.replace(/[^\x20-\x7e -ÿ€–—‘’“”…•]/g, (ch) => CAMBIOS[ch] ?? '');
/** Con la tipografía incrustada caben además el signo menos de verdad y los de comparar; una flecha, no. */
const CAMBIOS_PROPIA: Record<string, string> = { ...CAMBIOS, '−': '−', '≥': '≥', '≤': '≤' };
export const conFuentePropia = (s: string) => s.replace(/[^\x20-\x7e -ÿ€–—‘’“”…•]/g, (ch) => CAMBIOS_PROPIA[ch] ?? '');

type Doc = PDFKit.PDFDocument;

export async function informePdf(inf: Informe, op: { fuentes?: FuentesInforme } = {}): Promise<Uint8Array> {
  const doc = new PDFDocument({
    size: 'A4', bufferPages: true, autoFirstPage: true,
    margins: { top: MARGEN.arriba, bottom: MARGEN.abajo, left: MARGEN.izq, right: MARGEN.der },
    info: {
      Title: winAnsi(`${inf.titulo} · ${inf.periodo}`), Author: 'Hedge', Subject: winAnsi(`Cartera de ${inf.cliente.nombre}`),
      Creator: `Hedge (motor ${inf.versiones.motor}, informe ${inf.versiones.informe})`, CreationDate: new Date(`${inf.generado}T12:00:00Z`),
    },
    lang: 'es-ES', displayTitle: true,
  } as PDFKit.PDFDocumentOptions);
  const trozos: Buffer[] = [];
  doc.on('data', (b: Buffer) => trozos.push(b));
  const fin = new Promise<void>((ok, fail) => {
    doc.on('end', () => ok());
    doc.on('error', fail);
  });

  if (op.fuentes) {
    const { texto, fuerte, mono } = op.fuentes;
    for (const [nombre, bytes] of [[F.r, texto], [F.b, fuerte], [F.i, texto], [F.m, mono]] as const) {
      doc.registerFont(nombre, Buffer.from(bytes));
      doc.font(nombre);
      Object.assign((doc as unknown as { _font: object })._font, CAJA);
    }
  } else for (const [nombre, estandar] of Object.entries(ESTANDAR)) doc.registerFont(nombre, estandar);

  const conNotas = inf.para === 'gestora';
  const p = new Pintor(doc, !!op.fuentes, conNotas);
  p.portada(inf);
  for (const s of inf.secciones) {
    p.seccion(s.titulo, s.subtitulo);
    for (const b of s.bloques) p.bloque(b);
  }
  if (conNotas) p.notas(gruposDeNotas(inf), true);
  p.pies(inf);
  doc.end();
  await fin;
  return new Uint8Array(Buffer.concat(trozos));
}

class Pintor {
  /** Lo que la fuente no tiene se cambia por lo más parecido. */
  private l: (s: string) => string;
  /** En las columnas de cifras, cada dígito ocupa lo mismo (la tipografía incrustada no trae cifras de ancho fijo). */
  private cifrasFijas = false;

  /** `conNotas`: cada cifra enlaza con su nota del anexo (solo la versión de la gestora). */
  constructor(private d: Doc, private propia = false, private conNotas = true) {
    this.l = propia ? conFuentePropia : winAnsi;
  }

  private get ancho() { return this.d.page.width - MARGEN.izq - MARGEN.der; }
  private get fondo() { return this.d.page.height - MARGEN.abajo; }

  /** Si no cabe `alto` en lo que queda de página, pasa a la siguiente. */
  private sitio(alto: number) {
    if (this.d.y + alto > this.fondo) {
      this.d.addPage();
      this.d.y = MARGEN.arriba;
    }
  }

  private t(texto: string, x: number, y: number, o: PDFKit.Mixins.TextOptions & { f?: string; s?: number; c?: string } = {}) {
    const { f = F.r, s = 9.5, c = C.tinta, ...resto } = o;
    const d = this.d.font(f).fontSize(s).fillColor(c);
    const txt = this.l(texto);
    if (!this.fijas(txt)) {
      d.text(txt, x, y, { lineBreak: false, ...resto });
      return;
    }
    const cero = d.widthOfString('0');
    let xx = x;
    for (const ch of txt) {
      const w = d.widthOfString(ch);
      const digito = ch >= '0' && ch <= '9';
      d.text(ch, digito ? xx + (cero - w) / 2 : xx, y, { lineBreak: false });
      xx += digito ? cero : w;
    }
  }

  private fijas(txt: string) {
    return this.propia && this.cifrasFijas && /\d/.test(txt);
  }

  /** Corta un texto para que quepa en una línea, con «…». */
  private ajustar(texto: string, f: string, s: number, ancho: number) {
    if (this.w(texto, f, s) <= ancho) return texto;
    let t = texto;
    while (t.length > 1 && this.w(`${t}…`, f, s) > ancho) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }

  private w(texto: string, f: string, s: number) {
    const d = this.d.font(f).fontSize(s);
    const txt = this.l(texto);
    if (!this.fijas(txt)) return d.widthOfString(txt);
    const cero = d.widthOfString('0');
    let w = 0;
    for (const ch of txt) w += ch >= '0' && ch <= '9' ? cero : d.widthOfString(ch);
    return w;
  }

  /** La cifra entera es el enlace a su nota del anexo: al lado no se pinta nada. */
  private enlace(n: number, x: number, y: number, w: number, s: number) {
    if (!this.conNotas) return;
    this.d.goTo(x - 1, y - 1.5, w + 2, s + 3, `nota-${n}`);
  }

  private tono(v: Valor) {
    return v.tono === 'positivo' ? C.verde : v.tono === 'negativo' ? C.rojo : C.tinta;
  }

  /** Una cifra, que enlaza con su nota. `derecha`: x es el borde derecho del texto. Devuelve su ancho. */
  private valor(v: Valor, x: number, y: number, s: number, o: { f?: string; derecha?: boolean; c?: string } = {}) {
    const f = o.f ?? F.b;
    const wv = this.w(v.texto, f, s);
    const x0 = o.derecha ? x - wv : x;
    this.t(v.texto, x0, y, { f, s, c: o.c ?? this.tono(v) });
    this.enlace(v.nota, x0, y, wv, s);
    return wv;
  }

  portada(inf: Informe) {
    const d = this.d;
    // Franja con el degradado de la marca.
    const g = d.linearGradient(0, 0, d.page.width, 0);
    g.stop(0, '#3FD39A').stop(0.5, C.acento).stop(1, C.cian);
    d.rect(0, 0, d.page.width, 5).fill(g);

    const x = MARGEN.izq;
    let y = MARGEN.arriba - 8;
    this.seto(x, y);
    this.t('HEDGE', x + 20, y + 2, { f: F.b, s: 9, c: C.acento, characterSpacing: 2 });
    this.t(inf.para === 'gestora' ? 'Versión para la gestora' : 'Tu cartera, explicada', x + 20 + this.w('HEDGE', F.b, 9) + 14, y + 2.5, { s: 8, c: C.suave });
    y += 30;
    this.t(inf.titulo, x, y, { f: F.b, s: 24 });
    y += 31;
    this.t(inf.periodo, x, y, { f: F.b, s: 12.5, c: C.acento });
    if (inf.detallePeriodo) this.t(inf.detallePeriodo, x + this.w(inf.periodo, F.b, 12.5) + 10, y + 1.5, { s: 10, c: C.gris });
    y += 30;

    // Tarjeta del cliente: quién y, a la derecha, cuánto. Una línea por cartera.
    const pad = 16;
    const anchoIzq = this.ancho * 0.5;
    const lineas = inf.cliente.carteras.map((k) => this.l(k));
    const hCarteras = lineas.reduce((h, l) => h + d.font(F.r).fontSize(8.5).heightOfString(l, { width: anchoIzq }) + 2, 0);
    const alto = Math.max(92, pad * 2 + 33 + hCarteras + (inf.cliente.gestora ? 16 : 0));
    d.roundedRect(x, y, this.ancho, alto, 10).fill(C.fondo);
    this.t(inf.cliente.nombre, x + pad, y + pad, { f: F.b, s: 13 });
    this.t(inf.cliente.perfil, x + pad, y + pad + 19, { s: 9, c: C.gris });
    let yk = y + pad + 33;
    for (const l of lineas) {
      d.font(F.r).fontSize(8.5).fillColor(C.gris).text(l, x + pad, yk, { width: anchoIzq });
      yk = d.y + 2;
    }
    if (inf.cliente.gestora) this.t(`Tu gestora: ${inf.cliente.gestora}`, x + pad, yk + 4, { s: 8.5, c: C.gris });

    const der = x + this.ancho - pad;
    const etiqueta = `Valor a ${fechaEs(inf.fechaDatos)}`;
    this.t(etiqueta, der - this.w(etiqueta, F.r, 8), y + pad, { s: 8, c: C.suave });
    // El saldo grande con los céntimos en gris, como en la web.
    const [entero, cent] = partirEur(inf.valor.texto);
    const wc = this.w(cent, F.b, 16);
    const we = this.w(entero, F.b, 26);
    const x0 = der - wc - we;
    this.t(entero, x0, y + pad + 14, { f: F.b, s: 26 });
    this.t(cent, x0 + we, y + pad + 22.5, { f: F.b, s: 16, c: C.suave });
    this.enlace(inf.valor.nota, x0, y + pad + 14, we + wc, 26);
    if (inf.resultado) {
      const txt = ' desde que empezaste';
      const wt = this.w(txt, F.r, 9);
      const wv = this.w(inf.resultado.texto, F.b, 9);
      this.valor(inf.resultado, der - wt - wv - 1.5, y + pad + 50, 9);
      this.t(txt, der - wt + 1.5, y + pad + 50, { s: 9, c: C.gris });
    }
    d.y = y + alto + 26;
  }

  /** Hedge pequeño, la marca: el seto con ojos (decisión 49), a escala del SVG de la web (viewBox 6 12 84 80). */
  private seto(x: number, y: number) {
    const d = this.d;
    const k = 16 / 80;
    const X = (v: number) => x + (v - 6) * k;
    const Y = (v: number) => y + (v - 12) * k;
    d.save();
    d.moveTo(X(28), Y(74)).lineTo(X(28), Y(86)).moveTo(X(68), Y(74)).lineTo(X(68), Y(86)).lineWidth(5 * k).lineCap('round').strokeColor('#575C7A').stroke();
    const g = d.linearGradient(X(10), Y(18), X(86), Y(76));
    g.stop(0, '#3FD39A').stop(0.55, '#19A974').stop(1, '#0A8FBE');
    d.circle(X(28), Y(52), 18 * k).circle(X(48), Y(40), 22 * k).circle(X(68), Y(52), 18 * k).roundedRect(X(12), Y(50), 72 * k, 26 * k, 12 * k).fill(g);
    d.ellipse(X(40), Y(54), 5 * k, 6.5 * k).ellipse(X(56), Y(54), 5 * k, 6.5 * k).fill('#FFFFFF');
    d.ellipse(X(40), Y(54.6), 2.6 * k, 3.2 * k).ellipse(X(56), Y(54.6), 2.6 * k, 3.2 * k).fill(C.tinta);
    d.restore();
  }

  seccion(titulo: string, subtitulo?: string) {
    this.sitio(110);
    const y = this.d.y;
    this.t(titulo, MARGEN.izq, y, { f: F.b, s: 15 });
    let yy = y + 20;
    if (subtitulo) {
      this.t(subtitulo, MARGEN.izq, yy, { s: 9, c: C.gris });
      yy += 14;
    }
    this.d.moveTo(MARGEN.izq, yy + 2).lineTo(MARGEN.izq + this.ancho, yy + 2).lineWidth(0.6).strokeColor(C.linea).stroke();
    this.d.moveTo(MARGEN.izq, yy + 2).lineTo(MARGEN.izq + 26, yy + 2).lineWidth(1.6).lineCap('round').strokeColor(C.acento).stroke();
    this.d.lineCap('butt');
    this.d.y = yy + 12;
  }

  bloque(b: Bloque) {
    switch (b.tipo) {
      case 'cifras': return this.cifras(b.items);
      case 'texto': return this.texto(b.partes);
      case 'tabla': return this.tabla(b);
      case 'linea': return this.linea(b);
      case 'barras': return this.barras(b.items);
      case 'citas': return this.citas(b);
      case 'avisos': return this.avisos(b.textos);
    }
  }

  private cifras(items: Extract<Bloque, { tipo: 'cifras' }>['items']) {
    const alto = 62;
    this.sitio(alto + 10);
    const gap = 8;
    const w = (this.ancho - gap * (items.length - 1)) / items.length;
    const y = this.d.y;
    items.forEach((it, i) => {
      const x = MARGEN.izq + i * (w + gap);
      this.d.roundedRect(x, y, w, alto, 8).fill(C.fondo);
      this.t(this.ajustar(it.etiqueta.toUpperCase(), F.b, 6.8, w - 26), x + 11, y + 10, { f: F.b, s: 6.8, c: C.suave, characterSpacing: 0.5 });
      const s = w < 110 ? 12.5 : 14.5;
      this.valor(it.valor, x + 11, y + 25, s);
      if (it.detalle) this.t(this.ajustar(it.detalle, F.r, 7.3, w - 20), x + 11, y + 45, { s: 7.3, c: C.gris });
    });
    this.d.y = y + alto + 14;
  }

  private texto(partes: Celda[]) {
    const d = this.d;
    this.sitio(30);
    d.x = MARGEN.izq;
    const ancho = this.ancho;
    // Partes encadenadas: el texto corre y cada cifra va en negrita y enlaza con su nota.
    const trozos: { txt: string; f: string; s: number; c: string; goTo?: string }[] = [];
    for (const p of partes) {
      if (typeof p === 'string') trozos.push({ txt: p, f: F.r, s: 9.5, c: C.gris });
      else {
        trozos.push({ txt: p.texto, f: F.b, s: 9.5, c: this.tono(p), ...(this.conNotas ? { goTo: `nota-${p.nota}` } : {}) });
        // Algunos lectores (Vista Previa de macOS) pintan el «€» de las fuentes estándar más ancho de lo que mide:
        // un pelo de aire detrás para que no toque la palabra siguiente.
        if (!this.propia && p.texto.endsWith('€')) trozos.push({ txt: ' ', f: F.r, s: 5, c: C.gris });
      }
    }
    const vis = trozos.filter((x) => x.txt);
    vis.forEach((x, i) => {
      const ultimo = i === vis.length - 1;
      d.font(x.f).fontSize(x.s).fillColor(x.c);
      // En un texto encadenado las opciones se heredan: el enlace se quita a mano en lo que no es una cifra.
      const o: PDFKit.Mixins.TextOptions = { continued: !ultimo, lineGap: 3.2, goTo: x.goTo ?? null } as PDFKit.Mixins.TextOptions;
      if (i === 0) d.text(this.l(x.txt), MARGEN.izq, d.y, { ...o, width: ancho });
      else d.text(this.l(x.txt), o);
    });
    d.y += 10;
  }

  private tabla(b: Extract<Bloque, { tipo: 'tabla' }>) {
    const total = b.columnas.reduce((s, c) => s + c.ancho, 0);
    const xs: number[] = [];
    let acc = MARGEN.izq;
    const anchos = b.columnas.map((c) => (c.ancho / total) * this.ancho);
    for (const a of anchos) {
      xs.push(acc);
      acc += a;
    }
    const pad = 5;
    const cabecera = () => {
      const y = this.d.y;
      b.columnas.forEach((c, i) => {
        const txt = c.titulo.toUpperCase();
        const x = c.derecha ? xs[i]! + anchos[i]! - pad - this.w(txt, F.b, 6.6) - (i === b.columnas.length - 1 ? 0 : 0) : xs[i]! + pad;
        this.t(txt, c.derecha ? x - 6 : x, y, { f: F.b, s: 6.6, c: C.suave, characterSpacing: 0.4 });
      });
      this.d.moveTo(MARGEN.izq, y + 12).lineTo(MARGEN.izq + this.ancho, y + 12).lineWidth(0.6).strokeColor(C.linea).stroke();
      this.d.y = y + 17;
    };
    this.sitio(40);
    cabecera();
    const fila = (celdas: Celda[], o: { negrita?: boolean; raya?: boolean } = {}) => {
      const alto = 16.5;
      if (this.d.y + alto > this.fondo) {
        this.d.addPage();
        this.d.y = MARGEN.arriba;
        cabecera();
      }
      const y = this.d.y;
      if (o.raya) this.d.moveTo(MARGEN.izq, y - 3).lineTo(MARGEN.izq + this.ancho, y - 3).lineWidth(0.8).strokeColor(C.tinta).stroke();
      celdas.forEach((c, i) => {
        const col = b.columnas[i]!;
        this.cifrasFijas = !!col.derecha;
        if (typeof c === 'string') {
          if (!c) return;
          const f = o.negrita ? F.b : F.r;
          const ancho = anchos[i]! - pad * 2;
          const txt = this.ajustar(c, f, 8.6, ancho);
          if (col.derecha) this.t(txt, xs[i]! + anchos[i]! - pad - 6 - this.w(txt, f, 8.6), y, { f, s: 8.6 });
          else this.t(txt, xs[i]! + pad, y, { f, s: 8.6 });
        } else {
          const f = o.negrita || col.derecha ? F.b : F.r;
          if (col.derecha) this.valor(c, xs[i]! + anchos[i]! - pad - 6, y, 8.6, { f, derecha: true });
          else this.valor(c, xs[i]! + pad, y, 8.6, { f });
        }
      });
      this.cifrasFijas = false;
      this.d.y = y + alto;
      if (!o.negrita) this.d.moveTo(MARGEN.izq, this.d.y - 4.5).lineTo(MARGEN.izq + this.ancho, this.d.y - 4.5).lineWidth(0.3).strokeColor(C.linea).stroke();
    };
    for (const f of b.filas) fila(f);
    if (b.total) {
      this.d.y += 3;
      fila(b.total, { negrita: true, raya: true });
    }
    if (b.pie) {
      const txt = b.pie.map((c) => (typeof c === 'string' ? c : c.texto)).join(' ');
      this.t(txt, MARGEN.izq + pad, this.d.y, { f: F.i, s: 8, c: C.gris });
      this.d.y += 14;
    }
    this.d.y += 10;
  }

  private linea(b: Extract<Bloque, { tipo: 'linea' }>) {
    const d = this.d;
    const alto = 150;
    this.sitio(alto + 30);
    const x0 = MARGEN.izq + 4;
    const x1 = MARGEN.izq + this.ancho - 4;
    const y0 = d.y + 18;
    const y1 = y0 + alto - 34;
    const ts = b.puntos.map((p) => Date.parse(`${p.fecha}T00:00:00Z`));
    const tMin = ts[0]!;
    const tMax = ts.at(-1)!;
    const vals = b.puntos.flatMap((p) => [p.valor, p.aportado]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const margen = Math.max((max - min) * 0.08, Math.abs(max) * 0.04, 1);
    const vMin = min - margen;
    const vMax = max + margen * 0.5;
    const X = (t: number) => x0 + ((t - tMin) / (tMax - tMin || 1)) * (x1 - x0);
    const Y = (v: number) => y1 - ((v - vMin) / (vMax - vMin || 1)) * (y1 - y0);

    // El periodo del informe, sombreado.
    if (b.desde && b.hasta) {
      const a = Math.max(X(Date.parse(`${b.desde}T00:00:00Z`)), x0);
      const z = Math.min(X(Date.parse(`${b.hasta}T00:00:00Z`)), x1);
      if (z > a) {
        d.rect(a, y0 - 6, Math.max(z - a, 3), y1 - y0 + 6).fill(C.acentoClaro);
        const et = 'Este periodo';
        this.t(et, Math.min(a + 3, x1 - this.w(et, F.b, 6.5) - 2), y1 - 10, { s: 6.5, c: C.acento, f: F.b });
      }
    }
    d.moveTo(x0, y1).lineTo(x1, y1).lineWidth(0.5).strokeColor(C.linea).stroke();

    // Bajo el valor, un área muy suave.
    d.save();
    b.puntos.forEach((p, i) => (i ? d.lineTo(X(ts[i]!), Y(p.valor)) : d.moveTo(X(ts[i]!), Y(p.valor))));
    d.lineTo(X(ts.at(-1)!), y1).lineTo(X(ts[0]!), y1).closePath().fillOpacity(0.07).fill(C.acento);
    d.restore();

    // Aportado, discontinuo; valor, continuo.
    d.save();
    b.puntos.forEach((p, i) => (i ? d.lineTo(X(ts[i]!), Y(p.aportado)) : d.moveTo(X(ts[i]!), Y(p.aportado))));
    d.lineWidth(1).dash(3, { space: 2.5 }).strokeColor(C.suave).stroke();
    d.restore();
    d.save();
    b.puntos.forEach((p, i) => (i ? d.lineTo(X(ts[i]!), Y(p.valor)) : d.moveTo(X(ts[i]!), Y(p.valor))));
    d.lineWidth(1.8).lineJoin('round').strokeColor(C.acento).stroke();
    d.restore();
    const ult = b.puntos.at(-1)!;
    d.circle(X(ts.at(-1)!), Y(ult.valor), 2.6).fill(C.acento);
    d.circle(X(ts[0]!), Y(b.puntos[0]!.valor), 2).fill(C.acento);

    // Etiquetas: la primera y la última cifra, cada una en su píldora blanca para que la línea no las pise.
    const pildora = (v: Valor, x: number, y: number, derecha: boolean) => {
      const w = this.w(v.texto, F.b, 7.8) + 12;
      const xp = Math.min(Math.max(derecha ? x - w : x, x0), x1 - w);
      const yp = Math.max(y, y0 - 16);
      d.save();
      d.roundedRect(xp, yp, w, 15, 7.5).fillOpacity(0.94).fill('#FFFFFF');
      d.restore();
      d.roundedRect(xp, yp, w, 15, 7.5).lineWidth(0.5).strokeColor(C.linea).stroke();
      this.valor(v, xp + 6, yp + 4, 7.8, { c: C.tinta });
    };
    pildora(b.etiquetaInicio, X(ts[0]!) + 6, Y(b.puntos[0]!.valor) - 24, false);
    pildora(b.etiquetaFin, X(ts.at(-1)!) + 2, Y(ult.valor) - 22, true);

    // Meses en el eje.
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const paso = Math.ceil(b.puntos.length / 7);
    const etiquetas = b.puntos.map((p, i) => {
      const txt = `${meses[Number(p.fecha.slice(5, 7)) - 1]} ${p.fecha.slice(2, 4)}`;
      const w = this.w(txt, F.r, 6.8);
      return { i, txt, w, x: Math.min(Math.max(X(ts[i]!) - w / 2, x0), x1 - w) };
    }).filter((e) => e.i % paso === 0 || e.i === b.puntos.length - 1);
    // La última manda: si choca con la anterior, se quita la anterior.
    const ultima = etiquetas.at(-1)!;
    let hasta = -Infinity;
    for (const e of etiquetas) {
      if (e !== ultima && (e.x < hasta + 8 || e.x + e.w > ultima.x - 8)) continue;
      this.t(e.txt, e.x, y1 + 5, { s: 6.8, c: C.suave });
      hasta = e.x + e.w;
    }

    // Leyenda y fuente.
    const yl = y1 + 19;
    d.moveTo(x0, yl + 3).lineTo(x0 + 14, yl + 3).lineWidth(1.8).strokeColor(C.acento).stroke();
    this.t('Valor', x0 + 18, yl, { s: 7.5, c: C.gris });
    d.save();
    d.moveTo(x0 + 52, yl + 3).lineTo(x0 + 66, yl + 3).lineWidth(1).dash(3, { space: 2.5 }).strokeColor(C.suave).stroke();
    d.restore();
    this.t('Aportado neto', x0 + 70, yl, { s: 7.5, c: C.gris });
    const leyenda = 'A fin de cada mes, con el precio de la última operación de cada producto';
    const wl = this.w(leyenda, F.r, 6.8);
    this.t(leyenda, x1 - wl, yl + 0.5, { s: 6.8, c: C.suave });
    this.enlace(b.nota, x1 - wl, yl + 0.5, wl, 6.8);
    d.y = yl + 24;
  }

  private barras(items: Extract<Bloque, { tipo: 'barras' }>['items']) {
    const fila = 19;
    this.sitio(items.length * fila + 20);
    const x = MARGEN.izq;
    const etiqueta = 92;
    const derecha = 120;
    const pista = this.ancho - etiqueta - derecha;
    const max = Math.max(100, ...items.map((i) => Math.max(i.peso, i.modelo ?? 0)));
    let y = this.d.y + 2;
    for (const it of items) {
      this.t(it.etiqueta, x, y + 1, { s: 8.5, c: C.gris });
      this.d.roundedRect(x + etiqueta, y, pista, 9, 4.5).fill(C.fondo);
      if (it.peso > 0) this.d.roundedRect(x + etiqueta, y, Math.max((it.peso / max) * pista, 4), 9, 4.5).fill(C.acento);
      if (it.modelo !== undefined) {
        const mx = x + etiqueta + (it.modelo / max) * pista;
        this.d.rect(mx - 1, y - 3, 2, 15).fill(C.tinta);
      }
      const wv = this.valor(it.texto, x + etiqueta + pista + 10, y + 0.5, 8.5, { c: C.tinta });
      if (it.textoModelo) {
        this.t('modelo', x + etiqueta + pista + 14 + wv, y + 1, { s: 7.5, c: C.suave });
        this.valor(it.textoModelo, x + etiqueta + pista + 14 + wv + this.w('modelo', F.r, 7.5) + 3, y + 1, 7.5, { f: F.r, c: C.gris });
      }
      y += fila;
    }
    if (items.some((i) => i.modelo !== undefined)) {
      this.d.rect(x + etiqueta, y + 1, 2, 9).fill(C.tinta);
      this.t('Peso de la cartera modelo del banco para tu perfil', x + etiqueta + 7, y + 1.5, { s: 7.2, c: C.suave });
      y += 14;
    }
    this.d.y = y + 10;
  }

  private citas(b: Extract<Bloque, { tipo: 'citas' }>) {
    const d = this.d;
    const x = MARGEN.izq;
    const col = 112;
    for (const it of b.items) {
      const hTexto = d.font(F.r).fontSize(8.8).heightOfString(this.l(it.texto), { width: this.ancho - col, lineGap: 2 });
      this.sitio(hTexto + 26);
      const y = d.y;
      d.circle(x + 3, y + 4.5, 2.6).fill(C.acento);
      this.t(it.cuando, x + 11, y + 1, { f: F.b, s: 8.5, c: C.acento });
      this.t(it.que, x + col, y, { f: F.b, s: 9.5 });
      this.enlace(b.nota, x + col, y, this.w(it.que, F.b, 9.5), 9.5);
      d.font(F.r).fontSize(8.8).fillColor(C.gris).text(this.l(it.texto), x + col, y + 14, { width: this.ancho - col, lineGap: 2 });
      d.y = y + 14 + hTexto + 10;
    }
    d.y += 4;
  }

  private avisos(textos: string[]) {
    const d = this.d;
    for (const t of textos) {
      const h = d.font(F.r).fontSize(8.3).heightOfString(this.l(t), { width: this.ancho - 14, lineGap: 1.8 });
      this.sitio(h + 6);
      const y = d.y;
      d.circle(MARGEN.izq + 3, y + 4, 1.6).fill(C.suave);
      d.font(F.r).fontSize(8.3).fillColor(C.gris).text(this.l(t), MARGEN.izq + 12, y, { width: this.ancho - 14, lineGap: 1.8 });
      d.y = y + h + 5;
    }
    d.y += 6;
  }

  /** El anexo: una nota por cifra, por secciones y en dos columnas. Cada nota es el destino del enlace de su cifra. */
  notas(grupos: GrupoNotas[], tecnica: boolean) {
    const d = this.d;
    // El anexo sigue en la misma hoja si queda sitio de sobra: una hoja casi en blanco antes de las notas no ayuda a nadie.
    if (this.fondo - d.y < 250) {
      d.addPage();
      d.y = MARGEN.arriba;
    } else {
      d.y += 16;
    }
    this.t('De dónde sale cada cifra', MARGEN.izq, d.y, { f: F.b, s: 15 });
    d.font(F.r).fontSize(9).fillColor(C.gris).text(
      this.l(tecnica
        ? 'Cada cifra del informe está aquí, por secciones: qué es, de dónde sale (en palabras y con el fichero, las filas o la página) y cómo se calcula. En pantalla, toca una cifra del informe y vienes a su nota.'
        : 'Cada cifra del informe está aquí, por secciones: qué es, de dónde sale y cómo se calcula. En pantalla, toca una cifra del informe y vienes a su nota.'),
      MARGEN.izq, d.y + 22, { width: this.ancho, lineGap: 2 },
    );
    d.y += 12;
    d.moveTo(MARGEN.izq, d.y).lineTo(MARGEN.izq + this.ancho, d.y).lineWidth(0.6).strokeColor(C.linea).stroke();
    d.moveTo(MARGEN.izq, d.y).lineTo(MARGEN.izq + 26, d.y).lineWidth(1.6).lineCap('round').strokeColor(C.acento).stroke();
    d.lineCap('butt');
    const gap = 22;
    const w = (this.ancho - gap) / 2;
    // Donde empiezan las columnas: bajo la cabecera del anexo en su primera hoja y arriba del todo en las siguientes.
    let arriba = d.y + 14;
    let colu = 0;
    let y = arriba;
    const alto = (n: Nota) => {
      let h = d.font(F.b).fontSize(8).heightOfString(this.l(n.que), { width: w - (n.valor ? this.w(n.valor, F.b, 8) + 10 : 0), lineGap: 1 });
      for (const f of n.fuentes) h += d.font(F.r).fontSize(7.6).heightOfString(this.l(f), { width: w, lineGap: 1 }) + 1;
      if (n.calculo) h += d.font(F.i).fontSize(7.4).heightOfString(this.l(`Cómo: ${n.calculo}`), { width: w, lineGap: 1 }) + 1;
      if (tecnica && n.tecnica) for (const t of n.tecnica) h += d.font(F.m).fontSize(6.6).heightOfString(this.l(t), { width: w }) + 1;
      return h + 9;
    };
    /** Pasa a la otra columna, o a otra página, si no caben `h` puntos. */
    const cabe = (h: number) => {
      if (y + h <= this.fondo) return;
      if (colu === 0) {
        colu = 1;
        y = arriba;
      } else {
        d.addPage();
        colu = 0;
        arriba = MARGEN.arriba;
        y = arriba;
      }
    };
    for (const g of grupos) {
      // El título de la sección no se queda solo al final de una columna.
      cabe(20 + alto(g.notas[0]!));
      const xg = MARGEN.izq + colu * (w + gap);
      if (y > arriba + 1 && y > MARGEN.arriba + 1) y += 4;
      this.t(g.titulo.toUpperCase(), xg, y, { f: F.b, s: 6.8, c: C.acento, characterSpacing: 0.6 });
      d.moveTo(xg, y + 11).lineTo(xg + w, y + 11).lineWidth(0.4).strokeColor(C.linea).stroke();
      y += 18;
      for (const n of g.notas) {
        cabe(alto(n));
        const x = MARGEN.izq + colu * (w + gap);
        d.addNamedDestination(`nota-${n.n}`, 'XYZ', x, d.page.height - y + 6, null);
        let yy = y;
        const wv = n.valor ? this.w(n.valor, F.b, 8) : 0;
        if (n.valor) this.t(n.valor, x + w - wv, yy, { f: F.b, s: 8 });
        d.font(F.b).fontSize(8).fillColor(C.tinta).text(this.l(n.que), x, yy, { width: w - (wv ? wv + 10 : 0), lineGap: 1 });
        yy = d.y + 1;
        for (const f of n.fuentes) {
          d.font(F.r).fontSize(7.6).fillColor(C.gris).text(this.l(f), x, yy, { width: w, lineGap: 1 });
          yy = d.y + 1;
        }
        if (n.calculo) {
          d.font(F.i).fontSize(7.4).fillColor(C.gris).text(this.l(`Cómo: ${n.calculo}`), x, yy, { width: w, lineGap: 1 });
          yy = d.y + 1;
        }
        if (tecnica && n.tecnica) {
          for (const t of n.tecnica) {
            d.font(F.m).fontSize(6.6).fillColor(C.suave).text(this.l(t), x, yy, { width: w });
            yy = d.y + 1;
          }
        }
        y = yy + 8;
      }
    }
  }

  /** El pie de cada página, cuando ya se sabe cuántas hay. */
  pies(inf: Informe) {
    const d = this.d;
    const r = d.bufferedPageRange();
    for (let i = r.start; i < r.start + r.count; i++) {
      d.switchToPage(i);
      const bajo = d.page.margins.bottom;
      d.page.margins.bottom = 0;
      const y = d.page.height - 40;
      d.moveTo(MARGEN.izq, y - 8).lineTo(d.page.width - MARGEN.der, y - 8).lineWidth(0.4).strokeColor(C.linea).stroke();
      const izq = `Hedge · ${inf.cliente.nombre} · ${inf.periodo} · preparado el ${fechaEs(inf.generado)}`;
      this.t(izq, MARGEN.izq, y, { s: 7, c: C.suave });
      const pag = `Página ${i - r.start + 1} de ${r.count}`;
      this.t(pag, d.page.width - MARGEN.der - this.w(pag, F.r, 7), y, { s: 7, c: C.suave });
      this.t('Hedge informa y calcula; no da órdenes ni hace operaciones. No es una recomendación de inversión.', MARGEN.izq, y + 10, { s: 6.5, c: C.suave });
      d.page.margins.bottom = bajo;
    }
  }
}

const fechaEs = (iso: string) => iso.split('-').reverse().join('/');

/** «28.910,04 €» → «28.910» y «,04 €». */
function partirEur(t: string): [string, string] {
  const i = t.lastIndexOf(',');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i)];
}

export interface GrupoNotas { titulo: string; notas: Nota[] }

/** Las notas de un bloque, en el orden en que se leen. */
function notasDe(b: Bloque): number[] {
  const de = (cs: Celda[]) => cs.filter((c): c is Valor => typeof c !== 'string').map((c) => c.nota);
  switch (b.tipo) {
    case 'cifras': return b.items.map((i) => i.valor.nota);
    case 'texto': return de(b.partes);
    case 'tabla': return [...b.filas.flatMap(de), ...de(b.total ?? []), ...de(b.pie ?? [])];
    case 'linea': return [b.etiquetaInicio.nota, b.etiquetaFin.nota, b.nota];
    case 'barras': return b.items.flatMap((i) => [i.texto.nota, ...(i.textoModelo ? [i.textoModelo.nota] : [])]);
    case 'citas': return [b.nota];
    case 'avisos': return [];
  }
}

/**
 * Las notas del anexo, agrupadas por la sección donde su cifra sale por primera vez. Así el anexo se lee con los mismos
 * títulos que el informe y las cifras no necesitan un número al lado.
 */
export function gruposDeNotas(inf: Informe): GrupoNotas[] {
  const vistas = new Set<number>();
  const grupos: GrupoNotas[] = [];
  for (const s of inf.secciones) {
    const suyas: Nota[] = [];
    for (const b of s.bloques) {
      for (const n of notasDe(b)) {
        const nota = inf.notas[n - 1];
        if (!nota || vistas.has(n)) continue;
        vistas.add(n);
        suyas.push(nota);
      }
    }
    if (suyas.length) grupos.push({ titulo: s.titulo, notas: suyas });
  }
  // Lo que solo sale en la portada.
  const resto = inf.notas.filter((n) => !vistas.has(n.n));
  if (resto.length) grupos.unshift({ titulo: 'En la portada', notas: resto });
  return grupos;
}
