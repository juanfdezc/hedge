'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Mascota } from './Mascota';

type ModoFaro = 'acoplado' | 'amplio' | 'plegado';
interface Controles { faro: ModoFaro; estrecho: boolean; ampliar: () => void; reducir: () => void; plegar: () => void }

/** Lo que el chat necesita para pintar sus botones de ampliar, reducir y plegar. Sin consola (el cliente), no hay. */
const ControlesFaro = createContext<Controles | null>(null);

/**
 * La pantalla de la gestora: todo junto, sin pestañas. La consola a la izquierda y su Faro acoplado a la derecha.
 * - «Ampliar» da a Faro lo principal y deja la consola en una columna estrecha; «Plegar» lo recoge en una barra.
 * - En pantallas estrechas (la ventana de Claude, una tableta, el móvil), la consola ocupa todo y Faro espera en la barra;
 *   al abrirlo, o al pedirle algo desde una tarjeta, ocupa toda la pantalla y «Consola» vuelve.
 * El chat siempre está montado: plegarlo no pierde la conversación ni su «Mientras no mirabas».
 */
export function ConsolaGestora({ consola, chat, aviso }: { consola: React.ReactNode; chat: React.ReactNode; aviso: string }) {
  const [faro, setFaro] = useState<ModoFaro>('acoplado');
  const [estrecho, setEstrecho] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 1199px)');
    const ver = () => setEstrecho(m.matches);
    ver();
    m.addEventListener('change', ver);
    return () => m.removeEventListener('change', ver);
  }, []);
  const abrir = useCallback(() => setFaro((f) => (window.matchMedia('(max-width: 1199px)').matches ? 'amplio' : f === 'plegado' ? 'acoplado' : f)), []);
  useEffect(() => {
    window.addEventListener('faro:escribir', abrir);
    window.addEventListener('faro:preguntar', abrir);
    return () => {
      window.removeEventListener('faro:escribir', abrir);
      window.removeEventListener('faro:preguntar', abrir);
    };
  }, [abrir]);
  const controles: Controles = {
    faro, estrecho,
    ampliar: () => setFaro('amplio'),
    reducir: () => setFaro(estrecho ? 'plegado' : 'acoplado'),
    plegar: () => setFaro('plegado'),
  };
  const enBarra = estrecho ? faro !== 'amplio' : faro === 'plegado';
  return (
    <ControlesFaro.Provider value={controles}>
      <div className="consola" data-faro={faro}>
        <div className="lado-consola">{consola}</div>
        <aside className="lado-faro" aria-label="Hedge de la gestora">{chat}</aside>
        {enBarra && (
          <button className="lanzador" onClick={abrir} aria-label="Abrir Hedge">
            <span className="avatar-lanzador"><Mascota estado="quieto" /></span>
            <span className="texto-lanzador">
              <b>Pregúntale a Hedge</b>
              <small>{aviso}</small>
            </span>
            <span className="flecha-lanzador" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
            </span>
          </button>
        )}
      </div>
    </ControlesFaro.Provider>
  );
}

/** Los botones de la cabeza del chat de la gestora: ampliar o reducir y plegar; en pantalla estrecha, volver a la consola. */
export function BotonesFaro() {
  const c = useContext(ControlesFaro);
  if (!c) return null;
  if (c.estrecho) return <button className="boton-cabeza" onClick={c.plegar}>← Consola</button>;
  return (
    <span style={{ display: 'inline-flex', gap: 6 }}>
      {c.faro === 'amplio'
        ? <button className="boton-cabeza" onClick={c.reducir} title="Volver a ver la consola al lado">Reducir</button>
        : <button className="boton-cabeza" onClick={c.ampliar} title="Que Hedge ocupe lo principal">Ampliar</button>}
      <button className="boton-cabeza" onClick={c.plegar} title="Recoger Hedge en una barra">Plegar</button>
    </span>
  );
}

/** La consola en dos partes: lo de hoy y los clientes (con lo que Faro puede hacer con cada uno). */
export function PartesConsola({ hoy, clientes, nHoy, nClientes }: { hoy: React.ReactNode; clientes: React.ReactNode; nHoy: number; nClientes: number }) {
  const [parte, setParte] = useState<'hoy' | 'clientes'>('hoy');
  return (
    <>
      <div className="conmutador partes" role="tablist" aria-label="Parte de la consola">
        <button role="tab" aria-selected={parte === 'hoy'} onClick={() => setParte('hoy')}>Hoy{nHoy ? <small>{nHoy}</small> : null}</button>
        <button role="tab" aria-selected={parte === 'clientes'} onClick={() => setParte('clientes')}>Clientes<small>{nClientes}</small></button>
      </div>
      <div style={{ display: parte === 'hoy' ? 'contents' : 'none' }}>{hoy}</div>
      <div style={{ display: parte === 'clientes' ? 'contents' : 'none' }}>{clientes}</div>
    </>
  );
}
