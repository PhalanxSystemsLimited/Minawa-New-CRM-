// Setting a building up in the CRM (30 Nov 2026): what the accountant and the Admin see on a building that isn't
// billing yet. Four steps: monthly fees, apartments (with their types), customers one by one (with what each owed
// before), and starting billing, which waits for the Admin's approval (the Admin starts it directly). A building
// manager sees the plain "not set up yet" page.
import type { State, Staff } from '@/lib/types';
import { PLAN_LABEL, NEW_PLANS } from '@/lib/types';
import { cur, baseTypes, rateFor, hasGenerator } from '@/lib/engine';
import { flatList, custId } from '@/lib/people';
import { fd, rs, addMonths } from '@/lib/fmt';
import { A, Go, ModalShell, CloseBtn, Submit } from '../client';
import { Ic } from '../icons';
import { PageIc } from './art';
import { ApprovalItem } from './approvals';
import { addAptAction } from '@/lib/actions-people';
import { setupRateAction, setupCustomerAction, setupGoLiveAction } from '@/lib/actions-setup';

type Step = 'fees' | 'flats' | 'customers' | 'start';
const COMMON = ['1-Bed', '2-Bed', '3-Bed', '4-Bed (D/L)', 'Studio', 'Penthouse', 'Cottage', 'Shop', 'Apartment'];

export function SetupWorkspace({ s, staff, sp }: { s: State; staff: Staff; sp: Record<string, string | undefined> }) {
  const S = cur(), pid = s.project, admin = staff.role === 'admin', flats = flatList(), types = baseTypes();
  const act = s.owners.filter(o => o.status === 'active'), owed = act.reduce((a, o) => a + (o.opening || 0) - (o.credit || 0), 0);
  const free = flats.filter(f => !f.owner), pend = s.approvals.find(a => a.kind === 'golive' && a.status === 'pending');
  const lastAns = [...s.approvals].reverse().find(a => a.kind === 'golive' && a.status !== 'pending');
  const done = { fees: types.length > 0, flats: flats.length > 0, customers: act.length > 0 };
  const st: Step = (['fees', 'flats', 'customers', 'start'] as Step[]).includes(sp.st as Step) ? sp.st as Step : !done.fees ? 'fees' : !done.flats ? 'flats' : !done.customers ? 'customers' : 'start';
  const base = `/p/${pid}`;
  const steps: [Step, string, string, boolean][] = [
    ['fees', 'Monthly fees', `${types.length} type${types.length === 1 ? '' : 's'}`, done.fees],
    ['flats', 'Apartments', `${flats.length} added`, done.flats],
    ['customers', 'Customers', `${act.length} of ${flats.length}`, done.customers],
    ['start', 'Start billing', pend ? 'waiting for the Admin' : 'needs approval', false]];
  const editing = sp.nc ? (s.owners.find(o => o.id === sp.nc) || null) : null, newOne = !!sp.nc && !editing;
  const nextMonth = addMonths(S.today.slice(0, 7), 1);
  return <>
    <div className="proj-head"><PageIc n="building" tone="rust" /><div><div className="eyebrow-b">Maintenance · {s.proj.place} · setting up</div><div className="proj-title">{s.proj.name}</div></div>
      <div className="crumb-path"><A href="/">Dashboard</A><span>/</span>Maintenance<span>/</span>{s.proj.name}<span>/</span>Set up</div></div>
    <div className="card su-intro"><div className="su-note"><Ic n="info" s={16} /><span><b>Not billing yet.</b> Add the monthly fees, the apartments with their types and each customer with what they owe from before. Nothing is charged or sent on WhatsApp until {admin ? 'you start billing' : 'the Admin approves starting billing'}.</span></div>
      {admin ? <Go href={`${base}/setup`} className="btn sm"><Ic n="upload" s={14} /> Import from a file instead</Go> : null}</div>
    <nav className="su-steps" aria-label="Set-up steps">{steps.map(([k, l, sub, ok], i) => <Go key={k} href={`${base}?st=${k}`} current={st === k ? 'page' : false} replace className={ok ? 'ok' : ''}>
      <span className="su-n">{ok ? <Ic n="tick" s={14} /> : i + 1}</span><span className="su-t"><b>{l}</b><small>{sub}</small></span></Go>)}</nav>

    {st === 'fees' ? <div className="card">
      <div className="card-row"><h3 data-hic="coins" data-tone="amber">Monthly fees <small>what each apartment type pays a month</small></h3></div>
      {types.length ? <div className="tbl-wrap"><table className="cq-tbl"><thead><tr><th>Apartment type</th><th className="r">Monthly fee</th><th className="r">A year</th><th className="r">Apartments</th></tr></thead><tbody>
        {s.rates.filter(r => types.includes(r.type)).map(r => <tr key={r.id}><td><b>{r.type}</b></td><td className="r num">{rs(r.amount)}</td><td className="r num">{rs(r.amount * 12)}</td><td className="r num">{flats.filter(f => f.type === r.type).length}</td></tr>)}
      </tbody></table></div> : <p className="cell-sub">No fees yet. Add one for each apartment type (1-Bed, 2-Bed, …).</p>}
      <form action={setupRateAction} className="su-form"><input type="hidden" name="pid" value={pid} />
        <div className="form-row"><label htmlFor="su-ty">Apartment type</label><input id="su-ty" name="type" list="su-types" required maxLength={40} placeholder="e.g. 2-Bed" /><datalist id="su-types">{COMMON.map(t => <option key={t} value={t} />)}</datalist></div>
        <div className="form-row"><label htmlFor="su-am">Monthly fee (Rs)</label><input id="su-am" name="amount" type="number" min={1} step={1} required inputMode="numeric" placeholder="e.g. 8000" /></div>
        <Submit className="btn primary">Add or change fee</Submit></form>
      <p className="cell-sub">Writing an existing type changes its fee. Once billing starts, fees change only from Settings, with the Admin&apos;s approval.</p>
    </div> : null}

    {st === 'flats' ? <div className="card">
      <div className="card-row"><h3 data-hic="door" data-tone="blue">Apartments <small>{flats.length} · {free.length} without a customer</small></h3></div>
      {types.length ? <form action={addAptAction} className="su-form su-flats"><input type="hidden" name="pid" value={pid} /><input type="hidden" name="back" value={`${base}?st=flats`} />
        <div className="form-row su-wide"><label htmlFor="su-ap">Apartment number(s)</label><input id="su-ap" name="apts" required placeholder="C-301, or C-301, C-302, or C-301 to C-310" /></div>
        <div className="form-row"><label htmlFor="su-at">Type</label><select id="su-at" name="type" required defaultValue="">{<option value="" disabled>Choose…</option>}{types.map(t => <option key={t} value={t}>{t} · {rs(rateFor(t, S.today))}</option>)}</select></div>
        <div className="form-row"><label htmlFor="su-ab">Block</label><input id="su-ab" name="block" placeholder="from the number" /></div>
        <div className="form-row"><label htmlFor="su-af">Floor</label><input id="su-af" name="floor" placeholder="e.g. GF, 1st" /></div>
        <Submit className="btn primary">Add apartments</Submit></form>
        : <div className="callout warn"><div>Add the monthly fees first: each apartment needs a type with a fee. <Go href={`${base}?st=fees`} className="link-btn">Monthly fees</Go></div></div>}
      {flats.length ? <div className="tbl-wrap"><table className="cq-tbl"><thead><tr><th>Apartment</th><th>Block</th><th>Floor</th><th>Type</th><th>Customer</th></tr></thead><tbody>
        {flats.map(f => <tr key={f.apt}><td><b>{f.apt}</b></td><td>{f.block || '—'}</td><td>{f.floor || '—'}</td><td>{f.type}</td><td>{f.owner ? f.owner.name : <Go href={`${base}?st=customers&nc=new&apt=${encodeURIComponent(f.apt)}`} className="link-btn">Add customer</Go>}</td></tr>)}
      </tbody></table></div> : null}
    </div> : null}

    {st === 'customers' ? <div className="card">
      <div className="card-row"><h3 data-hic="users" data-tone="violet">Customers <small>{act.length} · {rs(owed)} owed from before</small></h3>
        {free.length ? <Go href={`${base}?st=customers&nc=new`} className="btn sm primary"><Ic n="plus" s={14} /> Add customer</Go> : null}</div>
      {!flats.length ? <div className="callout warn"><div>Add the apartments first. <Go href={`${base}?st=flats`} className="link-btn">Apartments</Go></div></div> : null}
      {act.length ? <div className="tbl-wrap"><table className="cq-tbl"><thead><tr><th>Apartment</th><th>Customer</th><th>WhatsApp</th><th>Possession</th><th className="r">Owed before</th><th className="r">Monthly</th><th></th></tr></thead><tbody>
        {act.map(o => { const bal = (o.opening || 0) - (o.credit || 0); return <tr key={o.id}><td><b>{o.apt}</b><div className="cell-sub">{o.type}</div></td><td>{o.name}<div className="cell-sub">{custId(o)}</div></td>
          <td>{o.phone || <span className="tag warn">none</span>}</td><td>{o.possessionKnown ? fd(o.possession) : <span className="cell-sub">not set (due on the 1st)</span>}</td>
          <td className="r num">{bal < 0 ? `${rs(-bal)} advance` : rs(bal)}</td><td className="r num">{rs(o.rate || rateFor(o.type, S.today))}{o.generator ? <div className="cell-sub">+ generator</div> : null}</td>
          <td className="r"><Go href={`${base}?st=customers&nc=${o.id}`} className="btn sm">Edit</Go></td></tr>; })}
      </tbody></table></div> : flats.length ? <p className="cell-sub">No customers yet. Add each one with the apartment they have and what they owe from before.</p> : null}
    </div> : null}

    {st === 'start' ? <div className="card">
      <div className="card-row"><h3 data-hic="calok" data-tone="green">Start billing <small>{admin ? 'you start it' : 'the Admin approves it'}</small></h3></div>
      <div className="su-check">
        <div className={done.fees ? 'ok' : ''}><Ic n={done.fees ? 'okc' : 'alert'} s={16} /> {types.length} monthly fee{types.length === 1 ? '' : 's'}</div>
        <div className={done.flats ? 'ok' : ''}><Ic n={done.flats ? 'okc' : 'alert'} s={16} /> {flats.length} apartment{flats.length === 1 ? '' : 's'}{free.length ? ` (${free.length} without a customer, not billed)` : ''}</div>
        <div className={done.customers ? 'ok' : ''}><Ic n={done.customers ? 'okc' : 'alert'} s={16} /> {act.length} customer{act.length === 1 ? '' : 's'} · {rs(owed)} owed from before (opening balances)</div>
        <div className={act.every(o => o.phone) && act.length ? 'ok' : ''}><Ic n={act.every(o => o.phone) && act.length ? 'okc' : 'info'} s={16} /> {act.filter(o => o.phone).length} with a WhatsApp number{act.some(o => !o.phone) ? ` · ${act.filter(o => !o.phone).length} get printed papers` : ''}</div>
      </div>
      {pend ? <ApprovalItem v={{ a: pend, apt: '', owner: '', pname: s.proj.name }} admin={admin} meId={staff.id} back={`${base}?st=start`} showOwner={false} />
        : <form action={setupGoLiveAction} className="su-form"><input type="hidden" name="pid" value={pid} />
          <div className="form-row"><label htmlFor="su-gm">Billing starts in</label><input id="su-gm" name="month" type="month" required defaultValue={nextMonth} /><div className="cell-sub">The first month charged. Opening balances are dated the day before it.</div></div>
          {admin ? null : <div className="form-row su-wide"><label htmlFor="su-gw">Note for the Admin (optional)</label><input id="su-gw" name="why" maxLength={200} placeholder="e.g. All customers from the office list are in" /></div>}
          <Submit className="btn primary">{admin ? 'Start billing' : 'Ask the Admin to start billing'}</Submit></form>}
      {lastAns && !pend ? <p className="cell-sub">Last request: {lastAns.status === 'rejected' ? 'rejected' : lastAns.status === 'changes' ? 'sent back' : lastAns.status} by {lastAns.decidedByName}{lastAns.reply ? `: "${lastAns.reply}"` : ''}.</p> : null}
      <p className="cell-sub">Once billing starts, each customer&apos;s first bill goes out {s.settings.rules.billLead} days before their due date (their possession day, or the 1st without one), as in the other buildings. You can keep adding customers afterwards with New possession.</p>
    </div> : null}

    {newOne || editing ? <ModalShell title={editing ? `Edit ${editing.apt} · ${editing.name}` : 'Add a customer'} closeKeys={['nc', 'apt', 't']}>
      <form action={setupCustomerAction} className="m-form" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}><input type="hidden" name="pid" value={pid} />
        {sp.t && sp.nc ? <div className="callout bad" role="alert"><div>{sp.t}</div></div> : null}
        {editing ? <input type="hidden" name="oid" value={editing.id} />
          : <div className="form-row"><label htmlFor="sc-ap">Apartment</label><select id="sc-ap" name="apt" required defaultValue={sp.apt || ''}><option value="" disabled>Choose…</option>{free.map(f => <option key={f.apt} value={f.apt}>{f.apt} · {f.type}{f.block ? ` · Block ${f.block}` : ''}</option>)}</select></div>}
        <div className="form-row"><label htmlFor="sc-n">Full name</label><input id="sc-n" name="name" required defaultValue={editing?.name || ''} /></div>
        <div className="grid2" style={{ gap: 10 }}>
          <div className="form-row"><label htmlFor="sc-p">WhatsApp number</label><input id="sc-p" name="phone" inputMode="tel" placeholder="+92 300 1234567" defaultValue={editing?.phone || ''} /></div>
          <div className="form-row"><label htmlFor="sc-c">CNIC (optional)</label><input id="sc-c" name="cnic" placeholder="12345-1234567-1" defaultValue={editing?.cnic || ''} /></div>
          <div className="form-row"><label htmlFor="sc-d">Possession date</label><input id="sc-d" name="possession" type="date" max={S.today} defaultValue={editing?.possessionKnown ? editing.possession : ''} /><div className="cell-sub">Sets the due day. Empty: due on the 1st.</div></div>
          <div className="form-row"><label htmlFor="sc-pl">Billing plan</label><select id="sc-pl" name="plan" defaultValue={editing?.plan || 'monthly'}>{NEW_PLANS.map(k => <option key={k} value={k}>{PLAN_LABEL[k]}</option>)}</select></div>
          <div className="form-row"><label htmlFor="sc-o">Owed from before (Rs)</label><input id="sc-o" name="owed" type="number" step={1} inputMode="numeric" placeholder="0" defaultValue={editing ? String((editing.opening || 0) - (editing.credit || 0)) : ''} /><div className="cell-sub">Unpaid before billing starts. A minus amount is an advance.</div></div>
          <div className="form-row"><label htmlFor="sc-r">Own monthly fee (optional)</label><input id="sc-r" name="ownRate" type="number" min={0} step={1} inputMode="numeric" placeholder="Empty: the type's fee" defaultValue={editing?.rate || ''} /><div className="cell-sub">Only for an agreed special fee.</div></div>
        </div>
        {hasGenerator() ? <label className="form-row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="generator" defaultChecked={!!editing?.generator} /> On the Generator Charges List</label> : null}
        <div className="m-actions"><CloseBtn keys={['nc', 'apt', 't']} /><Submit>{editing ? 'Save' : 'Add customer'}</Submit></div>
      </form></ModalShell> : null}
  </>;
}
