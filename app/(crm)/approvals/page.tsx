// Approvals: accountants' changes to what owners are charged (discounts, generator charges, billing plan, monthly fee,
// adjustments). Admins approve or reject them; an accountant sees their own requests and what was decided.
import { requireStaff } from '@/lib/session';
import { projects as listProjects, load } from '@/lib/ops';
import { use, ownerById } from '@/lib/engine';
import { Go } from '@/components/client';
import { ApprovalItem, type ApprovalView } from '@/components/views/approvals';
import { addDays, todayPKT } from '@/lib/fmt';
import { PageIc, KIc, Empty } from '@/components/views/art';

export const dynamic = 'force-dynamic';

export default async function Approvals({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const me = await requireStaff(), admin = me.role === 'admin', sp = await searchParams;
  const show = sp.s === 'done' ? 'done' : 'waiting', back = `/approvals${show === 'done' ? '?s=done' : ''}`;
  const projs = await listProjects(me);   // 30 Nov 2026: buildings still being set up too (their go-live request)
  const states = await Promise.all(projs.map(p => load(p.id, me)));
  const all: ApprovalView[] = states.flatMap(s => use(s, () => s.approvals.filter(a => admin || a.byId === me.id)
    .map(a => { const o = a.ownerId ? ownerById(a.ownerId) : null; return { a, apt: o?.apt || '', owner: o?.name || '', pname: s.proj.name }; })));
  const at = (v: ApprovalView) => v.a.d + ' ' + v.a.t, dec = (v: ApprovalView) => (v.a.decidedD || '') + ' ' + (v.a.decidedT || '');
  const waiting = all.filter(v => v.a.status === 'pending').sort((x, y) => at(x).localeCompare(at(y)));
  const done = all.filter(v => v.a.status !== 'pending').sort((x, y) => dec(y).localeCompare(dec(x)));
  const since = addDays(todayPKT(), -29), recent = done.filter(v => (v.a.decidedD || '') >= since);
  const n = (st: string) => recent.filter(v => v.a.status === st).length;
  const list = show === 'done' ? done.slice(0, 100) : waiting;
  return <>
    <div className="proj-head"><PageIc n="shieldok" tone="amber" /><div><div className="eyebrow-b">Minawa Construction</div><div className="proj-title">Approvals</div></div><div className="crumb-path">Dashboard<span>/</span>Approvals</div></div>
    <div className="page-head"><div><p>{admin
      ? <>When an accountant or a building manager changes what an owner is charged (a discount, generator charges, the billing plan, the flat&apos;s monthly fee, an adjustment, an instalment plan or a due date) or records a new possession, it waits here. It applies only when an admin approves it. Admins can also send a request back with a note on what to change. Changes made by admins apply straight away.</>
      : <>Changes you ask for (a discount, generator charges, the billing plan, an adjustment, an instalment plan, a due date or a new possession) wait for an admin&apos;s approval. If the Admin asks for changes, the request shows under Decided with the Admin&apos;s note; send a corrected one from the apartment page.</>}</p></div></div>
    <div className="kpis apv-kpis">
      <div className="kpi"><KIc n="hourglass" tone="amber" /><div className="l">Waiting</div><div className="v num">{waiting.length}</div><div className="cell-sub">{admin ? 'for your approval' : 'for an admin'}</div></div>
      <div className="kpi"><KIc n="okc" tone="green" /><div className="l">Approved</div><div className="v num">{n('approved')}</div><div className="cell-sub">last 30 days</div></div>
      <div className="kpi"><KIc n="ban" tone="red" /><div className="l">Rejected</div><div className="v num">{n('rejected')}</div><div className="cell-sub">last 30 days</div></div>
      {n('changes') ? <div className="kpi"><KIc n="edit" tone="blue" /><div className="l">Changes asked</div><div className="v num">{n('changes')}</div><div className="cell-sub">last 30 days · see Decided</div></div> : null}
    </div>
    <div className="card">
      <div className="ptabs" role="tablist" style={{ marginBottom: 14 }}>
        <Go href="/approvals" current={show === 'waiting' ? 'true' : 'false'} replace>Waiting{waiting.length ? ` (${waiting.length})` : ''}</Go>
        <Go href="/approvals?s=done" current={show === 'done' ? 'true' : 'false'} replace>Decided</Go>
      </div>
      {list.length ? <div className="apv-list">{list.map(v => <ApprovalItem key={v.a.project + v.a.id} v={v} admin={admin} meId={me.id} back={back} />)}</div>
        : <Empty kind={show === 'done' ? 'inbox' : 'done'} title={show === 'done' ? 'Nothing decided yet' : admin ? 'Nothing is waiting for your approval' : 'None of your changes are waiting'} />}
    </div>
  </>;
}
