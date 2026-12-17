// Abo-Adresse mit den eigenen Buchungen: /feed/<geheim>.ics
import { feedFor } from '@/lib/calwrite';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const body = await feedFor(token.replace(/\.ics$/, ''));
  if (!body) return new Response('Unbekannte Adresse', { status: 404 });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'inline; filename="buchungen.ics"',
      'X-Robots-Tag': 'noindex',
    },
  });
}
