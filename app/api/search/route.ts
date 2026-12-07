// Search everything (7 Dec 2026): ?q=…[&only=group]. JSON of the few results the Search screen shows (lib/search.ts).
import { NextResponse } from 'next/server';
import { currentStaff } from '@/lib/session';
import { projects, load } from '@/lib/ops';
import { getStore } from '@/lib/store';
import { searchAll, GROUPS, type Group } from '@/lib/search';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  if (staff.role === 'manager') return NextResponse.json({ error: 'not for building managers' }, { status: 403 });
  const u = new URL(req.url), q = (u.searchParams.get('q') || '').slice(0, 80), o = u.searchParams.get('only');
  const only = GROUPS.some(([g]) => g === o) ? o as Group : null;
  const t0 = Date.now();
  const [states, staffList] = await Promise.all([
    Promise.all((await projects(staff)).map(p => load(p.id, staff).catch(() => null))),
    staff.role === 'admin' ? (await getStore()).listStaff().catch(() => []) : Promise.resolve([]),
  ]);
  const results = searchAll(states.filter((s): s is NonNullable<typeof s> => !!s), staff, staffList, q, { only });
  return NextResponse.json({ q, only, results, ms: Date.now() - t0 }, { headers: { 'Cache-Control': 'no-store' } });
}
