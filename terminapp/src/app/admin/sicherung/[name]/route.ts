// Download einer Datensicherung – nur für Admins
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { currentUser } from '@/lib/auth';
import { BACKUP_NAME, backupDir } from '@/lib/backup';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const user = await currentUser();
  if (!user || user.role !== 'admin') return new Response('Kein Zugriff', { status: 403 });
  const { name } = await ctx.params;
  if (!BACKUP_NAME.test(name)) return new Response('Unbekannte Datei', { status: 404 });
  const path = join(backupDir(), name);
  let size: number;
  try { size = (await stat(path)).size; } catch { return new Response('Unbekannte Datei', { status: 404 }); }
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    headers: {
      'Content-Type': 'application/octet-stream', 'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store',
    },
  });
}
