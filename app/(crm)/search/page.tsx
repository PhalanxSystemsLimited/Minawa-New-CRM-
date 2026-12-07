// Search everything (7 Dec 2026): one box for customers, apartments, receipts, bills, requests, approvals and more.
import { requireStaff } from '@/lib/session';
import { redirect } from 'next/navigation';
import { GlobalSearch } from '@/components/GlobalSearch';
import { PageIc } from '@/components/views/art';
import { A } from '@/components/client';

export const dynamic = 'force-dynamic';

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const me = await requireStaff();
  if (me.role === 'manager') redirect('/');
  const sp = await searchParams;
  return <>
    <div className="proj-head"><PageIc n="search" tone="blue" /><div><div className="eyebrow-b">Minawa Construction</div><div className="proj-title">Search</div></div><div className="crumb-path"><A href="/">Dashboard</A><span>/</span>Search</div></div>
    <GlobalSearch initial={String(sp.q || '')} admin={me.role === 'admin'} />
  </>;
}
