import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizar } from './intencion';

/**
 * Las preguntas que Hedge aprende. El modelo propone, el código decide y se guarda (como los formatos de banco, §7d):
 *
 * 1. El enrutador (`enrutador.ts`) lleva una pregunta escrita a una respuesta fija: queda apuntada como **propuesta**, con
 *    cuántas veces se ha hecho. La misma pregunta otra vez no vuelve a llamar al enrutador.
 * 2. Una persona de la entidad la **aprueba** o la **descarta** (en Fuentes). Aprobada, esa pregunta se contesta con la
 *    respuesta fija sin ningún modelo, aunque no haya credenciales. Descartada, va directa al modelo grande.
 *
 * Se compara la pregunta normalizada entera (sin tildes ni signos): nada de parecidos. Una frase aprendida vale para todos los
 * clientes a los que les sirva esa respuesta fija (el servicio y el canal se miran cada vez).
 */
export type Para = 'cliente' | 'gestora';
export type EstadoFrase = 'propuesta' | 'aprobada' | 'descartada';

export interface FraseAprendida {
  /** La pregunta normalizada: la clave. */
  frase: string;
  para: Para;
  plantilla: string;
  estado: EstadoFrase;
  /** Cuántas veces ha llegado. */
  veces: number;
  /** Cómo la escribió la primera persona, para que quien la revise la lea bien. */
  ejemplo: string;
  /** Quién la propuso (el modelo del enrutador). */
  modelo: string;
  primera: string;
  ultima: string;
  decidida?: string;
}

interface Fichero {
  version: 1;
  frases: FraseAprendida[];
}

const clave = (para: Para, frase: string) => `${para}|${frase}`;

export class FrasesAprendidas {
  private frases = new Map<string, FraseAprendida>();

  /** `ruta` null: solo en memoria (tests y evals). */
  constructor(private readonly ruta: string | null = null) {
    if (ruta && existsSync(ruta)) {
      const f = JSON.parse(readFileSync(ruta, 'utf8')) as Fichero;
      for (const x of f.frases) this.frases.set(clave(x.para, x.frase), x);
    }
  }

  todas(): FraseAprendida[] {
    return [...this.frases.values()].sort((a, b) => b.veces - a.veces || a.frase.localeCompare(b.frase));
  }

  buscar(para: Para, pregunta: string): FraseAprendida | null {
    return this.frases.get(clave(para, normalizar(pregunta))) ?? null;
  }

  /** La respuesta fija de una pregunta aprobada, si vale para quien pregunta. */
  aprobada(para: Para, pregunta: string, vale: (plantilla: string) => boolean): string | null {
    const f = this.buscar(para, pregunta);
    return f?.estado === 'aprobada' && vale(f.plantilla) ? f.plantilla : null;
  }

  /** Apunta lo que eligió el enrutador (o una vez más, si ya estaba). Lo descartado no se vuelve a proponer. */
  apuntar(para: Para, pregunta: string, plantilla: string, modelo: string, ahora = new Date().toISOString()): FraseAprendida {
    const frase = normalizar(pregunta);
    const k = clave(para, frase);
    const ya = this.frases.get(k);
    const f: FraseAprendida = ya && ya.plantilla === plantilla
      ? { ...ya, veces: ya.veces + 1, ultima: ahora }
      : ya?.estado === 'descartada'
        ? { ...ya, veces: ya.veces + 1, ultima: ahora }
        : { frase, para, plantilla, estado: 'propuesta', veces: 1, ejemplo: pregunta.trim(), modelo, primera: ahora, ultima: ahora };
    this.frases.set(k, f);
    this.guardar();
    return f;
  }

  /** Una vez más una pregunta ya conocida (aprobada o propuesta) sin preguntar a ningún modelo. */
  contar(f: FraseAprendida, ahora = new Date().toISOString()): void {
    this.frases.set(clave(f.para, f.frase), { ...f, veces: f.veces + 1, ultima: ahora });
    this.guardar();
  }

  decidir(para: Para, frase: string, estado: Exclude<EstadoFrase, 'propuesta'>, ahora = new Date().toISOString()): FraseAprendida | null {
    const k = clave(para, frase);
    const f = this.frases.get(k);
    if (!f) return null;
    const d = { ...f, estado, decidida: ahora };
    this.frases.set(k, d);
    this.guardar();
    return d;
  }

  private guardar(): void {
    if (!this.ruta) return;
    mkdirSync(dirname(this.ruta), { recursive: true });
    const f: Fichero = { version: 1, frases: this.todas() };
    writeFileSync(this.ruta, `${JSON.stringify(f, null, 2)}\n`);
  }
}
