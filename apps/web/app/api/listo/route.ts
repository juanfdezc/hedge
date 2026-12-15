import { enPostgres, plataforma } from '@/lib/servidor';

export const dynamic = 'force-dynamic';

/**
 * Para Cloud Run y las pruebas de humo: la web puede atender, con su base. Con Postgres, entra como el sistema en el
 * espacio de la demo y lee la lista de personas: si la base no contesta o no está sembrada, 503. No dice nada de nadie.
 */
export async function GET() {
  try {
    const p = await plataforma();
    if (enPostgres()) {
      // espacioDemo lanza si la base no contesta o no tiene la plantilla sembrada.
      const espacio = await p.espacioDemo();
      await p.para({ espacio, persona: null }).personas.directorio();
    }
    return Response.json({ ok: true, datos: enPostgres() ? 'postgres' : 'ficheros' });
  } catch (e) {
    console.error('Listo:', e instanceof Error ? e.message : e);
    return Response.json({ ok: false, motivo: 'La base no contesta.' }, { status: 503 });
  }
}
