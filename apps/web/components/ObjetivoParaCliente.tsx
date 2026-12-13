'use client';

import { useActionState, useState } from 'react';
import { apuntarObjetivoCliente } from '@/app/gestor/acciones';

/** La gestora apunta un objetivo que ha hablado con su cliente. Lo verá él en «Tus objetivos», como apuntado por ella. */
export function ObjetivoParaCliente({ cliente, nombre }: { cliente: string; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState('meta');
  const [hecho, enviar, enviando] = useActionState(apuntarObjetivoCliente, null);
  if (!abierto) return <button className="boton" type="button" onClick={() => setAbierto(true)}>+ Objetivo de {nombre.split(' ')[0]}</button>;
  return (
    <form className="en-linea" action={enviar} aria-label={`Apuntar un objetivo de ${nombre}`}>
      <input type="hidden" name="cliente" value={cliente} />
      <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo de objetivo">
        <option value="meta">Meta: un importe en una fecha</option>
        <option value="aportacion">Aportación periódica</option>
        <option value="retirada">Retirada prevista</option>
        <option value="colchon">Colchón en liquidez</option>
      </select>
      <input name="titulo" required minLength={3} maxLength={80} placeholder="Para qué" aria-label="Para qué" />
      <input name="importe" required inputMode="decimal" placeholder="Importe (€)" aria-label="Importe en euros" />
      {tipo === 'aportacion' && (
        <select name="cada" defaultValue="mes" aria-label="Cada cuánto"><option value="mes">Cada mes</option><option value="trimestre">Cada trimestre</option><option value="una_vez">Una vez</option></select>
      )}
      {tipo !== 'colchon' && <input type="date" name="fecha" required={tipo !== 'aportacion'} aria-label={tipo === 'aportacion' ? 'Hasta (opcional)' : 'Fecha'} />}
      <button className="boton oscuro" disabled={enviando}>{enviando ? 'Apuntando…' : 'Apuntar'}</button>
      <button className="boton" type="button" onClick={() => setAbierto(false)}>Cerrar</button>
      {hecho && <p className="vacio" role="status" style={{ flexBasis: '100%', color: hecho.ok ? 'var(--acento-osc)' : '#a32335' }}>{hecho.mensaje}</p>}
    </form>
  );
}
