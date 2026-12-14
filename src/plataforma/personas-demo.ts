import type { Persona } from './personas';

/**
 * Las personas del espacio de la demo. Con ellas nace el espacio (en memoria, apps/web/lib/servidor.ts; en Postgres, la
 * siembra de la plantilla). Los clientes que pasa la entidad por su carpeta se dan de alta después. En un banco, esto lo
 * diría su autenticación.
 */
export const PERSONAS_DEMO: [string, Persona][] = [
  ['lucia-m', { rol: 'cliente', nombre: 'Lucía M.', iniciales: 'LM', detalle: 'Una cartera asesorada · Excel de movimientos', gestor: 'marta-r' }],
  ['pablo-r', { rol: 'cliente', nombre: 'Pablo R.', iniciales: 'PR', detalle: 'Una cartera no asesorada · Excel inventado', gestor: 'marta-r' }],
  ['cliente-b', { rol: 'cliente', nombre: 'Cliente B', iniciales: 'B', detalle: 'Asesorada, discrecional y no asesorada · informe PDF', gestor: 'marta-r' }],
  ['carmen-v', { rol: 'cliente', nombre: 'Carmen V.', iniciales: 'CV', detalle: 'Asesorada en Orvenza y una cuenta en otro banco · dos extractos', gestor: 'marta-r' }],
  ['diego-s', { rol: 'cliente', nombre: 'Diego S.', iniciales: 'DS', detalle: 'Por su cuenta, sin gestor · CSV de su neobanco' }],
  ['marta-r', { rol: 'gestor', nombre: 'Marta R.', iniciales: 'MR', detalle: 'Gestora de los clientes' }],
  ['ines-c', { rol: 'cumplimiento', nombre: 'Inés C.', iniciales: 'IC', detalle: 'Cumplimiento normativo de la entidad' }],
];
/** La gestora de la banca privada de la demo: los clientes que llegan por la carpeta de la entidad son suyos. */
export const GESTORA_DEMO = 'marta-r';
