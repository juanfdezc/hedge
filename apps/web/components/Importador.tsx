'use client';

import { useActionState } from 'react';
import { entrar } from '@/app/acciones';
import { type EstadoImportacion, importar } from '@/app/gestor/importar';
import { eur, fecha, SERVICIO } from '@/lib/formato';

const PERFILES = ['conservador', 'moderado', 'equilibrado', 'dinamico', 'agresivo'];
const CAMPO = { minHeight: 44, padding: '0 14px', borderRadius: 14, border: '1px solid var(--linea)', background: '#fff', fontSize: 14, color: 'var(--tinta)' } as const;
const VIA: Record<string, string> = {
  diccionario: 'Formato reconocido por el diccionario de Faro',
  'formato guardado': 'Formato ya visto antes: leído sin modelo',
  modelo: 'Formato nuevo: un modelo propuso las columnas y el código lo comprobó fila a fila',
  'informe PDF': 'Informe en PDF: posiciones cuadradas con sus totales',
};

/** Alta de un cliente subiendo su extracto (Excel o CSV de cualquier banco) o el informe de su cartera en PDF. */
export function Importador() {
  const [estado, accion, enviando] = useActionState<EstadoImportacion, FormData>(importar, { informe: null, resumen: null });
  const inf = estado.informe;
  return (
    <section className="tarjeta" style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Dar de alta a un cliente</h2>
        <p style={{ fontSize: 13, color: 'var(--gris)', margin: '4px 0 0' }}>
          Sube el extracto de movimientos o de posiciones de cualquier banco (Excel o CSV) o el informe de la cartera en PDF.
          Faro lo lee, lo comprueba entero y te dice qué ha entendido.
        </p>
      </div>
      <form action={accion} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <input type="file" name="fichero" required accept=".xlsx,.csv,.txt,.pdf" aria-label="Fichero del cliente" style={{ ...CAMPO, paddingTop: 10, flex: '1 1 260px' }} />
        <input name="nombre" placeholder="Nombre del cliente" aria-label="Nombre del cliente" maxLength={80} style={{ ...CAMPO, flex: '1 1 180px' }} defaultValue={inf?.nombre ?? ''} />
        <select name="perfil" aria-label="Perfil de riesgo" style={CAMPO} defaultValue="">
          <option value="">Perfil: el del fichero</option>
          {PERFILES.map((p) => <option key={p} value={p}>{p[0]!.toUpperCase() + p.slice(1).replace('dinamico', 'dinámico')}</option>)}
        </select>
        <select name="servicio" aria-label="Tipo de servicio" style={CAMPO} defaultValue="">
          <option value="">Servicio: el del fichero</option>
          {Object.entries(SERVICIO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="boton primario" disabled={enviando}>{enviando ? 'Leyendo…' : 'Subir y comprobar'}</button>
      </form>

      {estado.error && <p role="alert" style={{ color: 'var(--rojo)', fontSize: 14, margin: 0 }}>{estado.error}</p>}
      {inf && (
        <div role="status" style={{ borderTop: '1px solid var(--linea)', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <b style={{ fontSize: 16 }}>{inf.ok ? '✓' : '✗'} {inf.fichero}</b>
            {inf.via && <span className="pildora">{VIA[inf.via]}</span>}
            {inf.filas > 0 && <span style={{ color: 'var(--gris)' }}>{inf.filas} {inf.contenido === 'informe PDF' ? 'posiciones' : inf.contenido === 'posiciones' ? 'filas de posición' : 'movimientos'} leídos</span>}
          </div>

          {inf.formato && (
            <div className="mono" style={{ fontSize: 12, color: 'var(--gris)', lineHeight: 1.7 }}>
              {inf.formato.tabla.toUpperCase()} · hoja «{inf.formato.hoja}» · cabecera en la fila {inf.formato.filaCabecera} · fechas {inf.formato.fechas === 'dmy' ? 'día/mes' : 'mes/día'} · decimales con «{inf.formato.decimales}»
              <br />
              {Object.entries(inf.formato.columnas).map(([campo, col]) => `${campo} ← «${col}»`).join(' · ')}
              {inf.formato.sinUsar.length > 0 && <><br />Sin usar: {inf.formato.sinUsar.join(', ')}</>}
            </div>
          )}

          {inf.falta.length > 0 && (
            <p style={{ margin: 0, color: 'var(--violeta-osc)' }}>
              El fichero se ha leído bien, pero falta {inf.falta.map((f) => (f === 'perfil' ? 'el perfil de riesgo' : 'el nombre del cliente')).join(' y ')}. Elígelo arriba y vuelve a subirlo.
            </p>
          )}
          {inf.errores.length > 0 && (
            <details open>
              <summary style={{ cursor: 'pointer', color: 'var(--rojo)' }}>No se ha dado de alta: {inf.errores.length} {inf.errores.length === 1 ? 'problema' : 'problemas'}</summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>{inf.errores.slice(0, 12).map((e, i) => <li key={i}>{e}</li>)}</ul>
            </details>
          )}
          {inf.avisos.length > 0 && (
            <details>
              <summary style={{ cursor: 'pointer' }}>{inf.avisos.length} {inf.avisos.length === 1 ? 'aviso' : 'avisos'} para revisar</summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--gris)' }}>{inf.avisos.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>
            </details>
          )}

          {inf.ok && estado.resumen && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              {estado.resumen.carteras.map((k) => (
                <div key={k.id} className="tarjeta" style={{ padding: '12px 16px', boxShadow: 'none', border: '1px solid var(--linea)' }}>
                  <div style={{ fontSize: 12, color: 'var(--gris)' }}>{k.nombre} · {SERVICIO[k.servicio]}{k.servicioSupuesto ? ' (supuesto)' : ''}</div>
                  <div style={{ fontSize: 20, fontWeight: 600 }}>{eur(k.valor)}</div>
                  <div style={{ fontSize: 12, color: 'var(--gris)' }}>a {fecha(k.fechaDatos)}</div>
                </div>
              ))}
              <form action={entrar}>
                <button className="boton oscuro" name="usuario" value={inf.alias!}>Entrar como {inf.nombre}</button>
              </form>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
