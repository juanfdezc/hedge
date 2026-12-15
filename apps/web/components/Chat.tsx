'use client';

import type { Sugerencia } from 'faro/agente';
import { eur, nivel, pct } from 'faro/formato';
import { useRouter } from 'next/navigation';
import Decimal from 'decimal.js';
import { Fragment, useEffect, useRef, useState } from 'react';
import { type DefGrafico, Grafico } from './Grafico';
import { BotonesFaro } from './ConsolaGestora';
import { Mascota } from './Mascota';
import { BotonFuente } from './VisorFuente';
import { Dictar, SubirFondo } from './Adjuntos';
import { type CifraCompartida, RespuestaCompartida } from './RespuestaCompartida';

type Evidencia = { tipo: 'excel'; fichero: string; filas: number[] } | { tipo: 'pdf'; fichero: string; pagina: number } | { tipo: 'norma' | 'supuesto' | 'entidad'; texto: string } | { tipo: 'apuntado'; quien: string; texto: string } | { tipo: 'publico'; organismo: string; texto: string; url: string };
/** Una cifra citada: `fuente` es la versión técnica (gestor) y `explicacion`, la misma en palabras (cliente). */
interface CifraCitada { id: string; nombre?: string | null; etiqueta: string; valor: string; unidad: string; fuente: string; explicacion?: string[]; evidencias?: Evidencia[]; calculo?: string }
interface Paso { id: string; nombre: string; ok?: boolean; mensaje?: string }
/** Una palabra del glosario en la respuesta (decisión 61): se toca y dice qué significa, sin modelo. */
interface Palabra { id: string; termino: string; definicion: string; forma: string; conCifra: boolean }
interface Traza { llamadas: { nombre: string; ok: boolean }[]; reescrituras: number; bloqueada: boolean; auditadas: number; ms: number; modelo: string; via?: string; enrutador?: string | null }
/** Respuesta del gestor que llega sola al chat: palabras suyas, tal cual, sin pasar por el modelo. */
interface AvisoGestor { id: string; hilo: string; de: 'gestor' | 'faro'; quien: string; texto: string; cuando: string; sobre: string; original: string; calendario?: string; videollamada?: string; compartida?: { pregunta: string | null; texto: string; comprobada: string; cifras: CifraCompartida[] } }
interface Turno {
  aviso?: AvisoGestor;
  /** Faro ha abierto la conversación sin que el cliente preguntara («Mientras no mirabas»). */
  apertura?: boolean;
  pregunta: string;
  texto: string;
  pasos: Paso[];
  reescrituras: string[][];
  cifras: CifraCitada[];
  traza?: Traza;
  /** La huella de su recibo: con ella se repite la cuenta (decisión 57). */
  recibo?: string | null;
  /** El cliente con el que la gestora puede compartir esta respuesta, si habla solo de él (decisión 84). */
  compartirCon?: { alias: string; nombre: string } | null;
  /** Lo que Faro acaba de ofrecer («¿Quieres ver…?»): un botón con el «sí» ya escrito, que responde sin modelo. */
  oferta?: { plantilla: string; texto: string } | null;
  /** Varias respuestas fijas para elegir (las horas libres de su gestora): un botón cada una. */
  opciones?: { plantilla: string; texto: string }[];
  /** El cliente ha dicho «Ahora no»: el botón se va. */
  sinOferta?: boolean;
  /** Las palabras del glosario de la respuesta y la que tiene abierta. */
  palabras?: Palabra[];
  abierta?: string | null;
  error?: string;
  hecho: boolean;
}

/** Una conversación de la lista (decisión 88). */
interface EnLista { id: string; titulo: string; creada: string; cambiada: string; archivada: string | null; turnos: number }
/** Lo que vio en un turno, tal cual lo guardó el servidor: al volver se pinta igual, sin calcular nada. */
interface Visto { cuando: string; pregunta: string | null; apertura?: boolean; vista: Record<string, unknown> }

function turnoDeVisto(v: Visto, ultimo: boolean): Turno {
  const d = v.vista as { texto?: string; marcado?: string | null; cifras?: CifraCitada[]; traza?: Traza; recibo?: string | null; compartirCon?: Turno['compartirCon']; oferta?: Turno['oferta']; opciones?: Turno['opciones']; palabras?: Palabra[] };
  return {
    ...(v.apertura ? { apertura: true } : {}),
    pregunta: v.pregunta ?? '',
    texto: d.marcado ?? d.texto ?? '',
    pasos: (d.traza?.llamadas ?? []).map((l, i) => ({ id: `${i}`, nombre: l.nombre, ok: l.ok })),
    reescrituras: [],
    cifras: d.cifras ?? [],
    ...(d.traza ? { traza: d.traza } : {}),
    recibo: d.recibo ?? null,
    compartirCon: d.compartirCon ?? null,
    // Solo la última respuesta deja su oferta a la vista: las de antes ya no esperan un «sí».
    oferta: ultimo ? (d.oferta ?? null) : null,
    opciones: ultimo ? (d.opciones ?? []) : [],
    palabras: d.palabras ?? [],
    hecho: true,
  };
}

function cuandoFue(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date();
  const ayer = new Date(hoy.getTime() - 86_400_000);
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoy.toDateString()) return `hoy, ${hora}`;
  if (d.toDateString() === ayer.toDateString()) return `ayer, ${hora}`;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

const NOMBRES: Record<string, string> = {
  resumen_cartera: 'Resumen de la cartera',
  posiciones: 'Posiciones y lotes',
  movimientos: 'Movimientos',
  rentabilidad: 'Rentabilidad',
  fiscalidad: 'Fiscalidad del año',
  comparar_con_modelo: 'Comparación con la cartera modelo',
  simular_operacion: 'Simulación con el motor',
  crear_propuesta: 'Propuesta para tu gestor',
  derivar_a_gestor: 'Mensaje para tu gestor',
  mensajes_gestor: 'Mensajes con tu gestor',
  eventos: 'Calendario del banco',
  vision_comite: 'Visión del comité',
  mis_clientes: 'Tus clientes de un vistazo',
  mensajes_clientes: 'Mensajes de tus clientes',
  borrador_respuesta: 'Borrador para que lo revises',
  quien_tiene: 'Quién lo tiene',
  oportunidades_fiscales: 'Ganancias y pérdidas por compensar',
  ficha_producto: 'Ficha del producto (KID)',
  comparar_productos: 'Comparación de costes',
  costes_cartera: 'Costes de tus productos',
  huecos_gestor: 'Agenda de tu gestora',
  pedir_cita: 'Petición de cita',
  mis_citas: 'Tus citas',
};

/** Faro de la gestora: habla de sus clientes por alias (el modelo no ve nombres) y la pantalla pone el nombre. */
function conNombres(texto: string, nombres: Record<string, string>): string {
  // Las marcas de las cifras llevan el alias en su nombre («⟦lucia-m.resumen…⟧»): esas no se tocan.
  return texto.split(/(⟦[^⟧]*⟧)/).map((trozo) => (trozo.startsWith('⟦') ? trozo : Object.entries(nombres).reduce(
    (t, [alias, nombre]) => t.replace(new RegExp(`\\b${alias.replace(/[-]/g, '\\-')}\\b`, 'g'), nombre), trozo,
  ))).join('');
}

/** Una cifra que el código puso en el texto, con su marca: «⟦nombre⟧28.910,04 €⟦/⟧». */
const MARCA = /⟦([^⟧/][^⟧]*)⟧(.*?)⟦\/⟧/;

/**
 * Las formas en que una cifra del motor ("28910.04") puede aparecer en el texto: la exacta ("28.910,04") y la redondeada
 * ("28.910"). Una cifra entera ("25") solo tiene la exacta: así el «25 %» de una probabilidad no se lo lleva un −25,0 %.
 */
function formas(c: CifraCitada): { f: string; exacta: boolean }[] {
  const v = new Decimal(c.valor).abs();
  const dec = c.valor.split('.')[1]?.length ?? 0;
  // La exacta y después cada redondeo que se puede leer (3,97 → «4,0» y «4»), de la mitad hacia arriba como el formato.
  const f = Array.from({ length: dec + 1 }, (_, i) => {
    const [ent = '', d] = v.toFixed(dec - i, Decimal.ROUND_HALF_UP).split('.');
    return { f: ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? `,${d}` : ''), exacta: i === 0 };
  });
  return f.filter((x, i) => f.findIndex((y) => y.f === x.f) === i);
}

/** La cifra como se lee: «28.910,04 €», «79,0 %». */
function valorDe(c: CifraCitada): string {
  if (c.unidad === 'EUR') return eur(c.valor);
  if (c.unidad === '%') return pct(c.valor);
  if (c.unidad === 'nivel') return nivel(c.valor);
  if (c.unidad === 'dias') return `${c.valor} ${c.valor === '1' ? 'día' : 'días'}`;
  return `${c.valor.replace('.', ',')} ${c.unidad}`;
}

/** Pinta el texto con negritas, listas y cada cifra citada como botón que abre su fuente. */
interface Comprobada {
  ok: boolean;
  resumen: string;
  fuentes: { fichero: string; estado: string }[];
  llamadas: { estado: string }[];
  texto: string;
}

/** Lo que oye el cliente al repetir la cuenta: sin motor ni huellas, con su extracto. */
function enClaro(c: Comprobada): string {
  if (c.ok) {
    const fichero = c.fuentes.length ? (c.fuentes.length === 1 ? 'con el mismo documento de tu banco' : `con los mismos ${c.fuentes.length} documentos de tu banco`) : 'con los mismos datos';
    return `He repetido la cuenta ${fichero}: sale lo mismo, cifra a cifra${c.texto === 'igual' ? ', y la respuesta también' : ''}.`;
  }
  if (c.fuentes.some((f) => f.estado === 'cambiado' || f.estado === 'no_esta')) return 'Al repetir la cuenta no sale igual: tu banco ha mandado datos nuevos desde esta respuesta. Pregúntamelo otra vez y te lo digo con lo de hoy.';
  return 'Al repetir la cuenta no sale igual. Pregúntamelo otra vez y lo miro de nuevo.';
}

/**
 * Repite la cuenta de una respuesta con su recibo (decisión 57): las mismas consultas al motor, los mismos ficheros del
 * banco y el mismo texto, sin modelo. La gestora ve además la huella y puede descargar el recibo.
 */
function RepetirCuenta({ id, gestor, compartirCon }: { id: string; gestor: boolean; compartirCon?: { alias: string; nombre: string } | null }) {
  const [c, setC] = useState<Comprobada | 'mirando' | 'error' | null>(null);
  const repetir = async () => {
    setC('mirando');
    const r = await fetch(`/api/recibo?id=${id}`).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    setC(j?.comprobacion ?? 'error');
  };
  const listo = c && typeof c === 'object';
  return (
    <div className="repetir entra">
      {!listo && (
        <button className="repetir-boton" onClick={repetir} disabled={c === 'mirando'} aria-live="polite">
          <span className="punto" />{c === 'mirando' ? 'Repitiendo la cuenta…' : c === 'error' ? 'No he podido repetirla. Probar otra vez' : 'Repetir la cuenta'}
        </button>
      )}
      {listo && (
        <p className={`repetir-dice ${c.ok ? 'bien' : 'mal'}`} role="status">
          <span className="punto" />{gestor ? c.resumen : enClaro(c)}
        </p>
      )}
      {gestor && (
        <span className="mono repetir-huella">
          Recibo {id.slice(0, 12)} · <a href={`/api/recibo?id=${id}&descargar=1`}>descargar</a>
        </span>
      )}
      {!gestor && <CompartirConSello recibo={id} />}
      {gestor && compartirCon && <CompartirConCliente recibo={id} cliente={compartirCon} />}
    </div>
  );
}

/**
 * Compartir una respuesta (decisiones 74 y 84): el cliente la comparte por un enlace. Quien lo abre ve solo esta respuesta,
 * con la fuente de cada cifra y la cuenta repetida, sin cuenta. Dura 30 días y se puede dejar de compartir.
 */
function CompartirConSello({ recibo }: { recibo: string }) {
  const [e, setE] = useState<{ id: string; url: string } | 'creando' | { error: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const crear = async () => {
    setE('creando');
    const r = await fetch('/api/sello', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recibo }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setE(r?.ok && j?.id ? { id: j.id, url: `${window.location.origin}${j.ruta}` } : { error: j?.error ?? 'No he podido compartirla. Prueba otra vez.' });
  };
  const retirar = async (id: string) => {
    await fetch(`/api/sello?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    setE(null);
    setCopiado(false);
  };
  if (e && typeof e === 'object' && 'url' in e) {
    return (
      <div className="compartir-caja entra" role="status" ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>
        <span className="compartir-icono" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" /></svg></span>
        <span className="compartir-texto"><b>Tu enlace está listo</b>Quien lo abra verá solo esta respuesta, con la fuente de cada cifra. No entra en tu cuenta. Dura 30 días.</span>
        <span className="compartir-enlace">
          <a href={e.url} target="_blank" rel="noreferrer" title="Abrir en otra pestaña">{e.url.replace(/^https?:\/\//, '')}</a>
          <button type="button" className="compartir-copiar" data-hecho={copiado} onClick={() => { void navigator.clipboard?.writeText(e.url).then(() => setCopiado(true)).catch(() => undefined); }}>{copiado ? 'Copiado' : 'Copiar enlace'}</button>
        </span>
        <button type="button" className="compartir-dejar" onClick={() => void retirar(e.id)}>Dejar de compartir</button>
      </div>
    );
  }
  return (
    <>
      <button className="repetir-boton" onClick={crear} disabled={e === 'creando'}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
        {e === 'creando' ? 'Preparando el enlace…' : 'Compartir'}
      </button>
      {e && typeof e === 'object' && 'error' in e && <span className="repetir-dice mal" role="alert"><span className="punto" />{e.error}</span>}
    </>
  );
}

/**
 * La gestora comparte con su cliente una respuesta de su Hedge (decisión 84). Le llega a su chat, por el hilo, con las
 * cifras que se tocan; no hay enlace. Qué se puede compartir lo decide el servidor: aquí solo se pide y se enseña el porqué.
 */
function CompartirConCliente({ recibo, cliente }: { recibo: string; cliente: { alias: string; nombre: string } }) {
  const [e, setE] = useState<'cerrado' | 'abierto' | 'enviando' | 'hecho'>('cerrado');
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const enviar = async () => {
    setE('enviando');
    setError(null);
    const r = await fetch('/api/compartir', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recibo, nota }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (r?.ok) return setE('hecho');
    setError(j?.error ?? 'No he podido compartirla. Prueba otra vez.');
    setE('abierto');
  };
  if (e === 'hecho') return <p className="repetir-dice bien" role="status"><span className="punto" />Compartida con {cliente.nombre}: la verá en su chat, con la fuente de cada cifra.</p>;
  if (e === 'cerrado') {
    return (
      <button className="repetir-boton" onClick={() => setE('abierto')}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
        Compartir con {cliente.nombre}
      </button>
    );
  }
  return (
    <form className="compartir-caja compartir-cliente entra" onSubmit={(ev) => { ev.preventDefault(); void enviar(); }} ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>
      <span className="compartir-icono" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg></span>
      <span className="compartir-texto"><b>Compartir con {cliente.nombre}</b>Le llega a su chat esta respuesta, con la fuente de cada cifra. Solo si es algo que {cliente.nombre} puede ver por su cuenta.</span>
      <label className="compartir-nota">
        <span>Una línea tuya, si quieres</span>
        <input value={nota} onChange={(ev) => setNota(ev.target.value)} maxLength={600} placeholder="Te lo paso para la reunión del lunes." disabled={e === 'enviando'} />
      </label>
      {error && <p className="compartir-error" role="alert">{error}</p>}
      <span className="compartir-botones">
        <button type="submit" className="compartir-copiar" disabled={e === 'enviando'}>{e === 'enviando' ? 'Comprobando…' : `Enviar a ${cliente.nombre}`}</button>
        <button type="button" className="compartir-dejar" onClick={() => { setE('cerrado'); setError(null); }} disabled={e === 'enviando'}>Ahora no</button>
      </span>
    </form>
  );
}

function Texto({ texto, cifras, alCitar, palabras = [], abierta = null, alPalabra }: {
  texto: string; cifras: CifraCitada[]; alCitar: (c: CifraCitada) => void; palabras?: Palabra[]; abierta?: string | null; alPalabra?: (p: Palabra) => void;
}) {
  // La cita del calendario que el cliente ha tocado: el gráfico de puntos enciende lo que puede mover.
  const [foco, setFoco] = useState<string | null>(null);
  const marcadas = new Set<string>();
  const usadas = new Set<string>();
  // Las palabras del glosario, la primera vez que salen, en el texto que queda entre cifras: se tocan para ver qué significan.
  const subrayar = (t: string, k: string): React.ReactNode[] => {
    if (!alPalabra) return [t];
    for (const p of palabras) {
      if (usadas.has(p.id)) continue;
      let i = t.indexOf(p.forma);
      while (i >= 0 && (/[\p{L}\p{N}]/u.test(t[i - 1] ?? '') || /[\p{L}\p{N}]/u.test(t[i + p.forma.length] ?? ''))) i = t.indexOf(p.forma, i + 1);
      if (i < 0) continue;
      usadas.add(p.id);
      return [
        ...subrayar(t.slice(0, i), `${k}p`),
        <button key={`${k}-g-${p.id}`} type="button" className="palabra-glosario" aria-expanded={abierta === p.id} onClick={() => alPalabra(p)} title="¿Qué significa?">{t.slice(i, i + p.forma.length)}</button>,
        ...subrayar(t.slice(i + p.forma.length), `${k}q`),
      ];
    }
    return [t];
  };
  const enlinea = (t: string, k: string): React.ReactNode[] => {
    // Enlaces [texto](https://…): solo los que ha dado una herramienta (el auditor no deja pasar otros). Se abren aparte.
    // Y uno de la propia app: el informe en PDF (/api/informe), que se descarga como un botón.
    // Y el acta de una reunión (/acta/<id>), que se abre en la misma pestaña.
    const conEnlace = t.split(/(\[[^\]]+\]\((?:https:\/\/[^\s)]+|\/api\/informe(?:\?trimestre=\d{4}-T[1-4])?|\/acta\/acta-\d+)\))/g);
    if (conEnlace.length > 1) {
      return conEnlace.map((trozo, i) => {
        const m = /^\[([^\]]+)\]\((https:\/\/[^\s)]+|\/api\/informe[^\s)]*|\/acta\/acta-\d+)\)$/.exec(trozo);
        if (m?.[2]!.startsWith('/acta/')) return <a key={`${k}-e${i}`} className="boton oscuro descarga-informe" href={m[2]}>{m[1]}</a>;
        if (m?.[2]!.startsWith('/api/informe')) {
          return <a key={`${k}-e${i}`} className="boton oscuro descarga-informe" href={m[2]} download>{m[1]}</a>;
        }
        return m
          ? <a key={`${k}-e${i}`} className="enlace-faro" href={m[2]} target="_blank" rel="noopener noreferrer">{m[1]}<span aria-hidden> ↗</span></a>
          : <Fragment key={`${k}-e${i}`}>{enlinea(trozo, `${k}-e${i}`)}</Fragment>;
      });
    }
    // Negritas **…** y, dentro, las cifras.
    return t.split(/(\*\*[^*]+\*\*)/g).map((trozo, i) => {
      const negrita = trozo.startsWith('**') && trozo.endsWith('**');
      const limpio = negrita ? trozo.slice(2, -2) : trozo;
      const nodos = cifrar(limpio, `${k}-${i}`);
      return negrita ? <b key={`${k}-${i}`}>{nodos}</b> : <Fragment key={`${k}-${i}`}>{nodos}</Fragment>;
    });
  };
  const boton = (c: CifraCitada, texto: string, k: string) => (
    <button key={`${k}-${c.nombre ?? c.id}`} className="cifra-citada" onClick={() => alCitar(c)} title={`${c.etiqueta} · ${c.fuente}`}>
      {texto}
    </button>
  );
  // Una cifra lleva pegados los signos que van con ella («(−0,99 €)», «161,61 €.»): si no, la línea se parte justo después del
  // botón y el «)» se queda solo al principio de la siguiente.
  const conSignos = (antes: string, nodo: React.ReactNode, despues: string, k: string): React.ReactNode[] => {
    const abre = /[(«“¿¡\[]+$/.exec(antes)?.[0] ?? '';
    const cierra = /^[)»”.,;:!?\]]+/.exec(despues)?.[0] ?? '';
    return [
      ...cifrar(antes.slice(0, antes.length - abre.length), `${k}a`),
      abre || cierra ? <span key={`${k}-p`} className="sin-partir">{abre}{nodo}{cierra}</span> : nodo,
      ...cifrar(despues.slice(cierra.length), `${k}b`),
    ];
  };
  const cifrar = (t: string, k: string): React.ReactNode[] => {
    // Las cifras que puso el código llegan marcadas: se subrayan tal cual, sin buscarlas.
    const marca = MARCA.exec(t);
    if (marca) {
      const c = cifras.find((x) => x.nombre === marca[1]);
      if (c) marcadas.add(c.nombre!);
      return conSignos(
        t.slice(0, marca.index),
        c ? boton(c, marca[2]!, `${k}-m`) : <Fragment key={`${k}-m`}>{marca[2]}</Fragment>,
        t.slice(marca.index + marca[0].length),
        `${k}m`,
      );
    }
    // Las demás (las respuestas fijas, que escribe el código sin marcas), por su forma.
    // Primero la forma exacta de cada cifra (con decimales) y después la redondeada: así «20/10» no se toma por 20,84 €.
    for (const exacta of [true, false]) for (const c of cifras) {
      if (c.nombre || marcadas.has(c.id)) continue;
      for (const { f } of formas(c).filter((x) => x.exacta === exacta)) {
        // Con su signo delante (+4.710,04 €), para que no se quede suelto al partir la línea.
        // El signo tiene que cuadrar: una cifra positiva no se lleva un «−4,0 %» ni una negativa un «4,0 %» sin signo.
        const signo = c.valor.startsWith('-') ? '[−-]?' : '\\+?';
        // Un solo dígito («2 %») solo con su unidad: suelto podría ser cualquier cosa. Y nunca el principio de otro número
        // («12» no es el «12» de «12.450,00 €»).
        const re = new RegExp(`(?<![\\d.,/+−-])${signo}${f.replace(/[.]/g, '\\.')}(?![\\d/]|[.,]\\d)(\\s?(?:€|%|pp))${f.length < 2 ? '' : '?'}`);
        const m = re.exec(t);
        if (!m) continue;
        marcadas.add(c.id);
        return conSignos(t.slice(0, m.index), boton(c, m[0], k), t.slice(m.index + m[0].length), k);
      }
    }
    return subrayar(t, k);
  };
  const bloques = texto.split(/\n{2,}/);
  return (
    <>
      {bloques.flatMap((b, i) => {
        // Un gráfico: ```grafico y su JSON en una línea. A medio llegar (sin cerrar) no se enseña.
        if (b.startsWith('```grafico')) {
          const def = /^```grafico\n(.*)\n```$/s.exec(b.trim())?.[1];
          if (!def) return [];
          try {
            return [<Grafico key={i} def={JSON.parse(def) as DefGrafico} cifras={cifras} alCitar={alCitar} foco={foco} />];
          } catch {
            return [];
          }
        }
        // Dentro de un bloque, las líneas «- …» seguidas forman una lista; las «| … |», una tabla; las demás, un párrafo.
        const tramos: { tipo: 'lista' | 'tabla' | 'parrafo'; lineas: string[] }[] = [];
        for (const l of b.split('\n')) {
          const tipo = /^\s*\|.*\|\s*$/.test(l) ? 'tabla' : /^\s*[-•*]\s/.test(l) ? 'lista' : 'parrafo';
          if (tramos.at(-1)?.tipo === tipo) tramos.at(-1)!.lineas.push(l);
          else tramos.push({ tipo, lineas: [l] });
        }
        return tramos.map((t, k) => t.tipo === 'lista' && t.lineas.every((l) => CITA.test(l)) ? (
          // Citas del calendario («**15/12 · Evento.** …»): una línea de tiempo. Al tocar una, el gráfico de puntos la sigue.
          <ol key={`${i}-${k}`} className="linea-tiempo">
            {t.lineas.map((l, j) => {
              const m = CITA.exec(l)!;
              const activa = foco === l;
              const tocar = () => setFoco(activa ? null : l);
              return (
                <li key={j} role="button" tabIndex={0} aria-pressed={activa} className={activa ? 'activa' : undefined} onClick={tocar}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tocar(); } }}>
                  <span className="cuando mono">{m[1]}</span>
                  <b className="que">{enlinea(m[2]!, `${i}-${k}-${j}q`)}</b>
                  {m[3] && <span className="resto">{enlinea(m[3], `${i}-${k}-${j}r`)}</span>}
                </li>
              );
            })}
          </ol>
        ) : t.tipo === 'tabla' ? (
          // Se llama como función, no como componente: las cifras se marcan en esta misma pasada (React pinta dos veces en desarrollo).
          tabla(`${i}-${k}`, t.lineas, (c, clave) => enlinea(c, `${i}-${k}-${clave}`))
        ) : t.tipo === 'lista' ? (
          <ul key={`${i}-${k}`} style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7, fontSize: 15 }}>
            {t.lineas.map((l, j) => <li key={j}>{enlinea(l.replace(/^\s*[-•*]\s/, ''), `${i}-${k}-${j}`)}</li>)}
          </ul>
        ) : (
          <p key={`${i}-${k}`} style={{ fontSize: 15, lineHeight: 1.7 }}>{t.lineas.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{enlinea(l, `${i}-${k}-${j}`)}</Fragment>)}</p>
        ));
      })}
    </>
  );
}

/** Una cita del calendario en una lista: «- **15/12 (aprox.) · Evento.** lo que espera el banco…». */
const CITA = /^\s*[-•*]\s\*\*(\d{2}\/\d{2}[^·*]*?) · ([^*]+)\*\*\s*(.*)$/;

/** Una tabla en markdown (cabecera, fila de alineación y filas). Las columnas con «---:» son cifras: a la derecha. */
function tabla(key: string, lineas: string[], celda: (texto: string, clave: string) => React.ReactNode) {
  const partir = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const sep = lineas.findIndex((l) => /^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(l));
  const cabecera = sep === 1 ? partir(lineas[0]!) : null;
  const derecha = sep === 1 ? partir(lineas[1]!).map((c) => c.endsWith(':')) : [];
  const filas = lineas.slice(sep === 1 ? 2 : 0).map(partir);
  return (
    <div key={key} className="tabla-chat">
      <table>
        {cabecera && <thead><tr>{cabecera.map((c, j) => <th key={j} style={{ textAlign: derecha[j] ? 'right' : 'left' }}>{c}</th>)}</tr></thead>}
        <tbody>
          {filas.map((f, r) => (
            <tr key={r}>{f.map((c, j) => <td key={j} className={derecha[j] ? 'num' : undefined}>{celda(c, `${r}-${j}`)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Aviso({ a }: { a: AvisoGestor }) {
  const hora = new Date(a.cuando).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (a.de === 'faro') {
    return (
      <div className="entra" role="status" style={{ alignSelf: 'flex-start', maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 6, padding: '14px 18px', borderRadius: 22, background: 'var(--cian-claro)', color: 'var(--cian-osc)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="punto" />
          <b style={{ fontWeight: 600, fontSize: 14 }}>Hecho: ya se ve en tu cartera</b>
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 11 }}>{hora}</span>
        </div>
        <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--tinta)' }}>{a.texto}</p>
        {a.original && <p style={{ fontSize: 12, color: 'var(--gris)' }}>Tu propuesta: {a.original}</p>}
      </div>
    );
  }
  return (
    <div className="entra" role="status" style={{ alignSelf: 'flex-start', maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 10, padding: '16px 18px', borderRadius: 24, background: 'var(--acento-claro)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span className="punto" style={{ background: 'var(--acento)' }} />
        <b style={{ fontWeight: 600, fontSize: 14, color: 'var(--acento-osc)' }}>{a.compartida ? `${a.quien} te ha compartido una respuesta` : a.sobre ? `${a.quien} te ha contestado sobre ${a.sobre}` : `${a.quien} te ha escrito`}</b>
        <span className="mono" style={{ fontSize: 10, padding: '2px 8px', borderRadius: 8, background: '#fff', color: 'var(--acento-osc)' }}>GESTIÓN</span>
        <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--acento-osc)' }}>{hora}</span>
      </div>
      {a.original && <p style={{ fontSize: 13, color: 'var(--gris)', lineHeight: 1.5, borderLeft: '3px solid var(--acento)', paddingLeft: 10 }}>Le dijiste: {a.original}</p>}
      <p style={{ fontSize: 15, lineHeight: 1.6, background: '#fff', padding: '12px 16px', borderRadius: 18 }}>{a.texto}</p>
      {a.compartida && (
        <div className="compartida-chat">
          <span className="mono">LO QUE HEDGE LE CONTESTÓ A {a.quien.toUpperCase()}{a.compartida.pregunta ? ` · ${a.compartida.pregunta}` : ''}</span>
          <RespuestaCompartida texto={a.compartida.texto} cifras={a.compartida.cifras} />
          <p className="compartida-ok"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>Comprobada el {new Date(a.compartida.comprobada).toLocaleDateString('es-ES')} con tus datos: sale igual.</p>
        </div>
      )}
      {(a.calendario || a.videollamada) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {a.videollamada && <a className="boton oscuro" href={a.videollamada} target="_blank" rel="noopener noreferrer">Entrar en la videollamada</a>}
          {a.calendario && <a className="boton" href={a.calendario} download>Añadir a mi calendario</a>}
          {a.videollamada && <span className="mono" style={{ fontSize: 11, color: 'var(--gris)' }}>{new URL(a.videollamada).hostname}</span>}
        </div>
      )}
      <p style={{ fontSize: 12, color: 'var(--gris)' }}>{a.compartida ? 'La nota es suya; las cifras las ha calculado Hedge con tus documentos. Toca una para ver de dónde sale.' : `Son sus palabras, tal cual.${a.sobre ? '' : ' Se lo ha escrito a sus clientes.'}`} Puedes preguntarme lo que quieras sobre ello.</p>
    </div>
  );
}

async function* leerSse(r: Response): AsyncGenerator<{ evento: string; datos: any }> {
  const lector = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const sacar = () => {
    const out: { evento: string; datos: any }[] = [];
    let m: RegExpExecArray | null;
    while ((m = /\r?\n\r?\n/.exec(buf))) {
      const bloque = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      const evento = /^event: (.+)$/m.exec(bloque)?.[1]?.trim();
      const datos = /^data: (.+)$/m.exec(bloque)?.[1]?.trim();
      if (evento && datos) out.push({ evento, datos: JSON.parse(datos) });
    }
    return out;
  };
  while (true) {
    const { done, value } = await lector.read();
    if (done) {
      buf += dec.decode();
      if (buf.trim()) buf += '\n\n';
      for (const x of sacar()) yield x;
      break;
    }
    buf += dec.decode(value, { stream: true });
    for (const x of sacar()) yield x;
  }
}

/**
 * El chat con Faro. El cliente ve la respuesta y, al tocar una cifra, de dónde sale en palabras.
 * El gestor (modo 'gestor') ve además cómo se ha hecho: consultas al motor, reescrituras del auditor y el fichero y filas de cada cifra.
 */
export function Chat({ nombre, nota, sugerencias, simulado, modo = 'cliente', bienvenida, nombres = {} }: {
  nombre: string; nota: string; sugerencias: Sugerencia[]; simulado: boolean; modo?: 'cliente' | 'gestor';
  /** Gestora: lo que Faro le cuenta al entrar. Lo calcula la consola, sin modelo. */
  bienvenida?: string[];
  /** Gestora: alias → nombre de sus clientes, para enseñarlos. */
  nombres?: Record<string, string>;
}) {
  const gestor = modo === 'gestor';
  const router = useRouter();
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [pregunta, setPregunta] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [fuente, setFuente] = useState<CifraCitada | null>(null);
  const ocupadoRef = useRef(false);
  const vistos = useRef(new Set<string>());
  ocupadoRef.current = ocupado;

  // Faro proactivo: cada pocos segundos (y al volver a la pestaña) mira si el gestor ha contestado.
  // Mientras Faro responde no se pregunta, para no partir el turno en curso.
  useEffect(() => {
    if (gestor) return;
    let vivo = true;
    const mirar = async () => {
      if (ocupadoRef.current || document.hidden) return;
      const r = await fetch('/api/avisos').catch(() => null);
      if (!vivo || !r?.ok || ocupadoRef.current) return;
      const { avisos } = (await r.json()) as { avisos: AvisoGestor[] };
      if (!vivo || ocupadoRef.current) return;
      const nuevos = avisos.filter((a) => !vistos.current.has(a.id));
      if (!nuevos.length) return;
      for (const a of nuevos) vistos.current.add(a.id);
      setTurnos((ts) => [...ts, ...nuevos.map((a) => ({ aviso: a, pregunta: '', texto: '', pasos: [], reescrituras: [], cifras: [], hecho: true }))]);
      // Solo después de enseñarlas se marcan como entregadas: si la página se recarga antes, vuelven a salir.
      void fetch('/api/avisos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: nuevos.map((a) => a.id) }) });
    };
    void mirar();
    const t = setInterval(mirar, 5000);
    window.addEventListener('focus', mirar);
    return () => {
      vivo = false;
      clearInterval(t);
      window.removeEventListener('focus', mirar);
    };
  }, [gestor]);

  // El panel de la cartera puede dejar una pregunta escrita («¿Cómo va…?»): el cliente la lee y la envía él.
  const entrada = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const escribir = (e: Event) => {
      setPregunta((e as CustomEvent<string>).detail);
      entrada.current?.focus({ preventScroll: true });
      entrada.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    // Una tarjeta de la consola pide algo con un botón de respuesta fija («Prepárame la reunión con…»): se envía, sin modelo.
    const pedir = (e: Event) => {
      const d = (e as CustomEvent<{ texto: string; plantilla?: string }>).detail;
      void preguntarRef.current(d.texto, d.plantilla);
    };
    window.addEventListener('faro:escribir', escribir);
    window.addEventListener('faro:preguntar', pedir);
    return () => {
      window.removeEventListener('faro:escribir', escribir);
      window.removeEventListener('faro:preguntar', pedir);
    };
  }, []);

  useEffect(() => {
    const cerrar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setFuente(null);
      setVerLista(false);
    };
    window.addEventListener('keydown', cerrar);
    return () => window.removeEventListener('keydown', cerrar);
  }, []);

  // Baja hasta lo último. El chat tiene su propio scroll: no se mueve la página.
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turnos.length) caja.current?.scrollTo({ top: caja.current.scrollHeight, behavior: 'smooth' });
  }, [turnos]);

  const actualizar = (f: (t: Turno) => Turno) => setTurnos((ts) => [...ts.slice(0, -1), f(ts.at(-1)!)]);

  // Al entrar, la conversación que está en marcha, tal como la vio (decisión 88): no vive en el navegador ni en un proceso.
  // Si no hay ninguna empezada, «Mientras no mirabas»: Hedge la abre si ha pasado algo desde la última visita (lo decide el
  // servidor, 204 si no hay nada que contar). El ref evita la doble llamada de React en desarrollo.
  const abierta = useRef(false);
  const [lista, setLista] = useState<EnLista[]>([]);
  const [verLista, setVerLista] = useState(false);
  const [actualId, setActualId] = useState<string | null>(null);
  // Sube al cambiar o empezar otra conversación, nunca a mitad de turno: así las claves de los turnos no remontan al llegar el recibo.
  const [generacion, setGeneracion] = useState(0);
  async function cargar(): Promise<boolean> {
    const r = await fetch('/api/chat', { cache: 'no-store' }).catch(() => null);
    if (!r?.ok) return false;
    const { conversacion, lista: l } = (await r.json()) as { conversacion: { id: string; vistos: Visto[] } | null; lista: EnLista[] };
    setLista(l);
    setActualId(conversacion?.id ?? null);
    const ts = (conversacion?.vistos ?? []).map((v, i, todos) => turnoDeVisto(v, i === todos.length - 1));
    setTurnos(ts);
    return ts.length > 0;
  }
  useEffect(() => {
    if (abierta.current) return;
    abierta.current = true;
    void (async () => {
      const ya = await cargar();
      if (!ya && !gestor) await enviar({ apertura: true }, { apertura: true, pregunta: '', texto: '', pasos: [], reescrituras: [], cifras: [], hecho: false });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Vuelve a una conversación de la lista: la siguiente pregunta sigue en ella. */
  async function seguir(id: string) {
    if (ocupado) return;
    const r = await fetch('/api/chat', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seguir: id }) });
    if (r.ok) {
      setFuente(null);
      setVerLista(false);
      setGeneracion((g) => g + 1);
      await cargar();
    }
  }

  /** La borra entera. El registro de cumplimiento no se toca: es de la entidad. */
  async function borrar(c: EnLista) {
    if (ocupado || !window.confirm(`¿Borrar «${c.titulo}»? No se puede deshacer.`)) return;
    const r = await fetch(`/api/chat?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
    if (!r.ok) return;
    if (c.id === actualId) {
      setTurnos([]);
      setGeneracion((g) => g + 1);
    }
    await cargar();
  }

  /** Con `plantilla` (un botón), el servidor responde sin modelo; si no, la pregunta va a Claude. */
  async function preguntar(q: string, plantilla?: string) {
    q = q.trim();
    if (!q || ocupado) return;
    setPregunta('');
    await enviar({ pregunta: q, ...(plantilla ? { plantilla } : {}) }, { pregunta: q, texto: '', pasos: [], reescrituras: [], cifras: [], hecho: false });
  }

  async function enviar(cuerpo: { pregunta: string; plantilla?: string } | { apertura: true }, turno: Turno) {
    setOcupado(true);
    ocupadoRef.current = true;
    setTurnos((ts) => [...ts, turno]);
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
      // Faro no tiene nada que contar al abrir: el turno se quita sin dejar rastro.
      if (r.status === 204) {
        setTurnos((ts) => ts.filter((t) => t !== turno));
        return;
      }
      if (!r.ok || !r.body) {
        const e = (await r.json().catch(() => ({}))) as { error?: string };
        actualizar((t) => ({ ...t, error: e.error ?? `Error ${r.status}`, hecho: true }));
        return;
      }
      for await (const { evento, datos } of leerSse(r)) {
        // La marca del gráfico no se enseña mientras llega el texto: al final, el bloque ocupa su sitio.
        if (evento === 'inicio') setActualId(datos.conversacion ?? null);
        else if (evento === 'texto') actualizar((t) => ({ ...t, texto: (t.texto + datos.delta).replace('[[grafico]]', '') }));
        else if (evento === 'herramienta') actualizar((t) => ({ ...t, texto: '', pasos: [...t.pasos, { id: datos.id, nombre: datos.nombre }] }));
        else if (evento === 'resultado') actualizar((t) => ({ ...t, pasos: t.pasos.map((p) => (p.id === datos.id ? { ...p, ok: datos.ok, mensaje: datos.mensaje } : p)) }));
        // El borrador tenía cifras sin origen: se tira y Faro lo reescribe.
        else if (evento === 'reescribiendo') actualizar((t) => ({ ...t, texto: '', reescrituras: [...t.reescrituras, datos.huerfanos] }));
        else if (evento === 'fin') {
          actualizar((t) => ({ ...t, texto: datos.marcado ?? datos.texto, cifras: datos.cifras, traza: datos.traza, recibo: datos.recibo ?? null, compartirCon: datos.compartirCon ?? null, oferta: datos.oferta ?? null, opciones: datos.opciones ?? [], palabras: datos.palabras ?? [], hecho: true }));
          // Ha dejado un borrador en un hilo: la consola lo enseña en el cuadro de respuesta.
          if (gestor && (datos.traza?.llamadas as { nombre: string; ok: boolean }[] | undefined)?.some((l) => l.nombre === 'borrador_respuesta' && l.ok)) router.refresh();
        }
        else if (evento === 'error') actualizar((t) => ({ ...t, error: datos.mensaje, hecho: true }));
      }
    } catch (err) {
      actualizar((t) => ({ ...t, error: `Se ha cortado la conexión: ${err instanceof Error ? err.message : String(err)}`, hecho: true }));
    } finally {
      setTurnos((ts) => ts.map((t) => (t.hecho ? t : { ...t, hecho: true })));
      setOcupado(false);
      // La lista cambia de título y de fecha con cada pregunta.
      void fetch('/api/chat', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setLista((j as { lista: EnLista[] }).lista)).catch(() => {});
    }
  }

  const preguntarRef = useRef(preguntar);
  preguntarRef.current = preguntar;

  /** Toca una palabra subrayada: abre su definición (o la cierra). La primera vez se apunta como duda, sin texto (decisión 61). */
  function tocarPalabra(t: Turno, p: Palabra) {
    const abrir = t.abierta !== p.id;
    setTurnos((ts) => ts.map((x) => (x === t ? { ...x, abierta: abrir ? p.id : null } : x)));
    if (abrir) void fetch('/api/duda', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ termino: p.id }) }).catch(() => {});
  }

  async function nueva() {
    await fetch('/api/chat', { method: 'DELETE' });
    setTurnos([]);
    setGeneracion((g) => g + 1);
    setFuente(null);
    setVerLista(false);
    await cargar();
  }

  const actual = turnos.at(-1);
  // El cliente ve tres sugerencias, las que aún no ha usado; la gestora, todas en una fila que se desliza.
  const usadas = new Set(turnos.map((t) => t.pregunta));
  const visibles = gestor ? sugerencias : sugerencias.filter((s) => !usadas.has(s.texto)).slice(0, 3);
  // Sin conversación, las sugerencias van en el centro, como tarjetas; después, en la fila de abajo.
  const vacio = !gestor && !turnos.length;
  const estado = ocupado
    ? (actual?.apertura ? 'Mirando qué ha cambiado…' : actual?.pasos.length ? (gestor ? 'Mirando las carteras…' : 'Mirando tu cartera…') : 'Pensando…')
    : gestor ? 'Te ayuda con las carteras de tus clientes, con la fuente de cada cifra' : 'Te responde con cifras de tu cartera, cada una con su fuente';

  const Marco = gestor ? 'section' : 'main';
  return (
    <Marco className={`tarjeta ${gestor ? '' : 'chat-cliente'}`} style={{ flex: '1 1 auto', minWidth: 0, borderRadius: 32, padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', height: '100%', minHeight: 0 }}>
      <div className="cabeza-chat">
        <Mascota estado={ocupado ? 'piensa' : 'quieto'} tam={42} />
        <div className="quien-chat">
          <span className="nombre-chat">
            <b>Hedge</b>
            {simulado && <span className="mono etiqueta-simulado" title="La demo usa un Claude simulado: no gasta API. El guardián y el auditor son los de verdad.">CLAUDE SIMULADO · SIN API</span>}
          </span>
          <span className="estado-chat" aria-live="polite">{estado}</span>
        </div>
        <span className="nota-chat">{nota}</span>
        <span className="botones-chat">
          {lista.length > (actualId ? 1 : 0) && (
            <button className="boton-cabeza icono" disabled={ocupado} onClick={() => setVerLista((v) => !v)} aria-expanded={verLista} title="Tus conversaciones" aria-label="Tus conversaciones">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
            </button>
          )}
          {turnos.length > 0 && (
            <button className="boton-cabeza icono" disabled={ocupado} onClick={nueva} title="Nueva conversación" aria-label="Nueva conversación">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h8M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" /></svg>
            </button>
          )}
          {gestor && <BotonesFaro />}
        </span>
      </div>

      {verLista && (
        <div className="lista-conversaciones" role="dialog" aria-label="Tus conversaciones">
          <div className="cabeza-lista">
            <b>Tus conversaciones</b>
            <button onClick={() => setVerLista(false)} aria-label="Cerrar" className="cerrar">×</button>
          </div>
          <p className="nota-lista">Hedge recuerda de qué hablasteis, nunca las cifras: si vuelves a una, las cifras se calculan otra vez con los datos de hoy.</p>
          <ul>
            {lista.map((c) => (
              <li key={c.id} data-actual={c.id === actualId || undefined}>
                <button className="abrir-conversacion" disabled={ocupado || c.id === actualId} onClick={() => void seguir(c.id)}>
                  <span className="titulo-conversacion">{c.titulo}</span>
                  <small>{cuandoFue(c.cambiada)} · {c.turnos === 1 ? '1 respuesta' : `${c.turnos} respuestas`}{c.id === actualId ? ' · la de ahora' : ''}</small>
                </button>
                <button className="borrar-conversacion" disabled={ocupado} onClick={() => void borrar(c)} aria-label={`Borrar «${c.titulo}»`} title="Borrar">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div ref={caja} className="conversacion" style={{ position: 'relative', flex: 1, minHeight: 0, padding: '28px 24px', display: 'flex', flexDirection: 'column', gap: 20, overflowY: 'auto' }}>
        {fuente && (
          <div role="dialog" aria-label="De dónde sale la cifra" className="recibo">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="mono" style={{ fontSize: 11, letterSpacing: '0.08em', color: 'var(--acento-osc)' }}>{gestor ? 'FUENTE DE LA CIFRA' : 'RECIBO DE LA CIFRA'}</span>
              <button onClick={() => setFuente(null)} aria-label="Cerrar" className="cerrar">×</button>
            </div>
            <div className="valor">{valorDe(fuente)}</div>
            <b style={{ fontWeight: 600, fontSize: 16, display: 'block', marginTop: 2 }}>{gestor ? conNombres(fuente.etiqueta, nombres) : fuente.etiqueta}</b>
            <dl>
              <dt>De dónde sale</dt>
              {gestor || !fuente.explicacion?.length ? (
                <dd className="mono" style={{ fontSize: 13 }}>{fuente.fuente}</dd>
              ) : fuente.explicacion.map((x) => <dd key={x}>{x}</dd>)}
              {fuente.calculo && <><dt>Cómo se calcula</dt><dd>{fuente.calculo}</dd></>}
            </dl>
            {!gestor && (
              <p className="pie"><span className="punto" />
                {fuente.evidencias?.length && fuente.evidencias.every((e) => e.tipo === 'pdf') ? 'Sale tal cual de un documento del banco: Hedge solo la cita.'
                  : fuente.evidencias?.length && fuente.evidencias.every((e) => e.tipo === 'apuntado') ? 'Es lo que se apuntó como objetivo o compromiso: Hedge no lo cambia.'
                  : fuente.evidencias?.length && fuente.evidencias.every((e) => e.tipo === 'publico') ? 'Sale tal cual de un dato público (INE, BCE o la ficha de un índice): Hedge solo lo cita.'
                  : 'La calcula el motor con tus datos del banco, no la escribe Hedge.'}
              </p>
            )}
            {gestor && (fuente.evidencias ?? []).some((e) => e.tipo === 'excel' || e.tipo === 'pdf') && (
              <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(fuente.evidencias ?? []).flatMap((e, i) => (e.tipo === 'excel' || e.tipo === 'pdf' ? [<BotonFuente key={i} compacto fuente={e.tipo === 'excel' ? { tipo: 'excel', fichero: e.fichero, filas: e.filas } : { tipo: 'pdf', fichero: e.fichero, pagina: e.pagina }} titulo={fuente.etiqueta} />] : []))}
              </div>
            )}
          </div>
        )}

        {gestor && (
          <div className="entra" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.25 }}>Hola, {nombre.split(' ')[0]}.</p>
            <span className="mono" style={{ fontSize: 11, letterSpacing: '0.08em', color: 'var(--acento-osc)' }}>MIENTRAS NO MIRABAS</span>
            <ol className="pasos-faro">{(bienvenida ?? []).map((b) => <li key={b}>{b}</li>)}</ol>
            <p style={{ fontSize: 13, color: 'var(--gris)', lineHeight: 1.5 }}>Pregúntame por cualquiera de tus clientes o por todos a la vez. Calculo con el motor y te digo de dónde sale cada cifra. No envío nada a nadie: si me lo pides, te dejo la respuesta preparada en su hilo.</p>
          </div>
        )}

        {vacio && (
          <div className="inicio-chat entra">
            <Mascota tam={68} />
            <p className="titulo">Pregúntame lo que quieras de <em className="gr">tu cartera</em>.</p>
            <p className="sub">Las cifras las calcula el motor del banco, no yo. Toca cualquier cifra subrayada para ver de dónde sale.</p>
            <div className="tarjetas-inicio">
              {visibles.map((s) => (
                <button key={s.texto} disabled={ocupado} onClick={() => preguntar(s.texto, s.plantilla)}>
                  <span>{s.texto}</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
                </button>
              ))}
            </div>
          </div>
        )}

        {turnos.map((t, i) => t.aviso ? <Aviso key={`aviso-${t.aviso.id}`} a={t.aviso} /> : (
          <Fragment key={`${generacion}-${i}`}>
            {t.apertura ? (
              <div className="mono entra" style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--acento-osc)', background: 'var(--acento-claro)', padding: '6px 12px', borderRadius: 12 }}>
                <span className="punto" style={{ background: 'var(--acento)' }} />MIENTRAS NO MIRABAS · HEDGE TE AVISA
              </div>
            ) : (
              <div className="entra" style={{ alignSelf: 'flex-end', maxWidth: '80%', background: 'var(--tinta)', color: '#fff', padding: '13px 18px', borderRadius: '24px 24px 6px 24px', fontSize: 15 }}>{t.pregunta}</div>
            )}

            {!gestor && !t.hecho && !t.texto && (
              <div className="entra" style={{ alignSelf: 'flex-start', fontSize: 14, color: 'var(--gris)', padding: '12px 16px', borderRadius: 18, background: 'var(--suave)' }}>
                {t.apertura ? 'Hedge está mirando qué ha cambiado desde tu última visita' : 'Hedge está mirando tu cartera'}<span className="p1">.</span><span className="p2">.</span><span className="p3">.</span>
              </div>
            )}

            {gestor && (t.pasos.length > 0 || (!t.hecho && !t.texto)) && !t.traza && (
              <div className="entra" style={{ alignSelf: 'flex-start', background: 'var(--suave)', borderRadius: 22, padding: '16px 18px', minWidth: 280, display: 'flex', flexDirection: 'column', gap: 9 }}>
                {!t.hecho && <div style={{ fontSize: 13, color: 'var(--gris)' }}>{t.apertura ? 'Hedge está mirando qué ha cambiado desde tu última visita' : 'Hedge está mirando las carteras'}<span className="p1">.</span><span className="p2">.</span><span className="p3">.</span></div>}
                {t.pasos.map((p) => (
                  <div key={p.id} className="mono entra" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
                    <span style={{ width: 18, height: 18, borderRadius: '50%', flex: 'none', boxSizing: 'border-box', ...(p.ok === undefined ? { border: '2px solid var(--acento)' } : { background: p.ok ? 'var(--cian)' : 'var(--naranja)' }) }} />
                    <span>{NOMBRES[p.nombre] ?? p.nombre}{p.ok === false ? ` · ${p.mensaje ?? 'no disponible'}` : ''}</span>
                  </div>
                ))}
              </div>
            )}

            {gestor && t.reescrituras.map((h, j) => (
              <div key={j} className="entra mono" style={{ alignSelf: 'flex-start', fontSize: 12, padding: '8px 12px', borderRadius: 12, background: 'var(--naranja-claro)', color: 'var(--naranja)' }}>
                El auditor ha parado {h.join(', ')}: no salen de ninguna herramienta. Hedge lo reescribe.
              </div>
            ))}

            {gestor && t.traza && (
              <div className="mono entra" style={{ alignSelf: 'flex-start', display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12, color: t.traza.bloqueada ? 'var(--naranja)' : 'var(--cian-osc)', background: t.traza.bloqueada ? 'var(--naranja-claro)' : 'var(--cian-claro)', padding: '7px 12px', borderRadius: 12 }}>
                <span className="punto" style={t.traza.bloqueada ? { background: 'var(--naranja)' } : undefined} />
                {t.traza.via === 'enrutador' ? `Respuesta fija, elegida por ${t.traza.enrutador ?? 'un modelo pequeño'} · `
                  : t.traza.via === 'aprendida' ? 'Respuesta fija, pregunta aprendida, sin modelo · '
                    : t.traza.modelo.startsWith('sin modelo') && 'Respuesta fija, sin modelo · '}
                {t.traza.llamadas.length} {t.traza.llamadas.length === 1 ? 'consulta' : 'consultas'} al motor · {t.cifras.length} {t.cifras.length === 1 ? 'cifra citada' : 'cifras citadas'}, todas con fuente
                {t.traza.reescrituras > 0 && ` · ${t.traza.reescrituras} ${t.traza.reescrituras === 1 ? 'reescritura' : 'reescrituras'}`}
                {t.traza.bloqueada && ' · respuesta bloqueada por el auditor'} · {(t.traza.ms / 1000).toFixed(1).replace('.', ',')} s
              </div>
            )}

            {t.texto && (
              <div className="entra" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }} aria-live={t.hecho ? undefined : 'polite'}>
                <Texto texto={gestor ? conNombres(t.texto, nombres) : t.texto} cifras={t.hecho ? t.cifras : []} alCitar={setFuente}
                  palabras={t.hecho ? t.palabras : []} abierta={t.abierta ?? null} alPalabra={gestor ? undefined : (p) => tocarPalabra(t, p)} />
              </div>
            )}

            {!gestor && t.hecho && t.abierta && ((p) => p && (
              <div className="entra definicion-palabra" role="note" aria-label={`Qué significa ${p.termino}`}>
                <p><b>{p.termino.charAt(0).toUpperCase() + p.termino.slice(1)}:</b> {p.definicion}</p>
                <div className="acciones">
                  {p.conCifra && <button className="boton" disabled={ocupado} onClick={() => preguntar(`${p.termino.charAt(0).toUpperCase() + p.termino.slice(1)}, con mis cifras`, `termino:${p.id}`)}>Con mis cifras</button>}
                  <button className="boton" onClick={() => setTurnos((ts) => ts.map((x) => (x === t ? { ...x, abierta: null } : x)))}>Cerrar</button>
                </div>
              </div>
            ))(t.palabras?.find((x) => x.id === t.abierta))}

            {!gestor && t.hecho && t.oferta && !t.sinOferta && i === turnos.length - 1 && (
              <div className="entra oferta" role="group" aria-label="Lo que te ofrece Hedge">
                <button className="boton oscuro" disabled={ocupado} onClick={() => preguntar(t.oferta!.texto, t.oferta!.plantilla)}>{t.oferta.texto}</button>
                <button className="boton" disabled={ocupado} onClick={() => setTurnos((ts) => ts.map((x) => (x === t ? { ...x, sinOferta: true } : x)))}>Ahora no</button>
              </div>
            )}

            {!gestor && t.hecho && !!t.opciones?.length && !t.sinOferta && i === turnos.length - 1 && (
              <div className="entra oferta opciones" role="group" aria-label="Elige una">
                {t.opciones.map((o) => <button key={o.plantilla} className="boton" disabled={ocupado} onClick={() => preguntar(o.texto, o.plantilla)}>{o.texto}</button>)}
              </div>
            )}

            {t.hecho && t.recibo && t.cifras.length > 0 && !t.traza?.bloqueada && <RepetirCuenta key={t.recibo} id={t.recibo} gestor={gestor} compartirCon={t.compartirCon ?? null} />}

            {gestor && t.hecho && t.cifras.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, maxWidth: 720 }}>
                <span style={{ fontSize: 12, color: 'var(--gris)', marginRight: 4 }}>Fuentes:</span>
                {t.cifras.map((c, j) => (
                  <button key={`${c.id}-${c.valor}-${j}`} className="cita" onClick={() => setFuente(c)}><i />{conNombres(c.etiqueta, nombres)}</button>
                ))}
              </div>
            )}

            {t.error && (
              <div className="entra" style={{ alignSelf: 'flex-start', maxWidth: 620, fontSize: 14, lineHeight: 1.5, padding: '12px 16px', borderRadius: 18, background: 'var(--naranja-claro)', color: '#7A2E0A' }}>{t.error}</div>
            )}
          </Fragment>
        ))}
      </div>

      <div className="barra-pregunta">
        {!vacio && visibles.length > 0 && (
          <div className="sugerencias-fila" style={{ display: 'flex', flexWrap: 'nowrap', gap: 8 }}>
            {visibles.map((s) => (
              <button key={s.texto} className="sug" disabled={ocupado} onClick={() => preguntar(s.texto, s.plantilla)}>{s.texto}</button>
            ))}
          </div>
        )}
        <form className="caja-pregunta" onSubmit={(e) => { e.preventDefault(); void preguntar(pregunta); }}>
          <SubirFondo desactivado={ocupado} alSubir={(texto, plantilla) => void preguntar(texto, plantilla)}
            alFallar={(error, fichero) => setTurnos((ts) => [...ts, { pregunta: `He subido «${fichero}».`, texto: '', pasos: [], reescrituras: [], cifras: [], hecho: true, error }])} />
          <label htmlFor="faro-q" className="oculto">Pregunta a Hedge</label>
          <input id="faro-q" ref={entrada} value={pregunta} onChange={(e) => setPregunta(e.target.value)} maxLength={2000} placeholder={gestor ? 'Pregunta por un cliente…' : 'Escribe tu pregunta…'} autoComplete="off" />
          <Dictar desactivado={ocupado} alDictar={(texto, final) => { setPregunta(texto); if (final) entrada.current?.focus(); }} />
          <button className="enviar" disabled={ocupado || !pregunta.trim()} aria-label="Enviar la pregunta">
            {ocupado
              ? <span className="girando" aria-hidden="true" />
              : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>}
          </button>
        </form>
      </div>
    </Marco>
  );
}
