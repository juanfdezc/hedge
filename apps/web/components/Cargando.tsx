import { Marca, Mascota } from './Mascota';

/** Mientras el servidor lee los datos y calcula con el motor: Hedge pensando, en lugar de una pantalla en blanco. */
export function Cargando({ texto }: { texto: string }) {
  return (
    <div className="app" aria-busy="true">
      <header className="cabecera"><Marca tam={30} href={null} /></header>
      <div className="cargando" role="status">
        <Mascota estado="piensa" tam={76} />
        <p>{texto}<span className="p1">.</span><span className="p2">.</span><span className="p3">.</span></p>
      </div>
    </div>
  );
}
