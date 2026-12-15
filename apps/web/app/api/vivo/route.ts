export const dynamic = 'force-dynamic';

/** Para Cloud Run: el proceso contesta. No mira la base (eso es /api/listo). */
export function GET() {
  return Response.json({ ok: true });
}
