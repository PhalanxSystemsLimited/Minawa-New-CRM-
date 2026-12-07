// Search everything (7 Dec 2026): customers (current and past), apartments, receipts and payments, bills, payment
// requests, approvals, cash hand-overs, clearance certificates, notices and (for the Admin) staff, in every building the
// person can open. Runs on the server (the buildings come from the kept copies, lib/store), so the screen only receives
// the few results it shows: a handful per group, or up to 60 of one group ("Show all").
// Matching: every word typed must appear (in any order) in the record's text; with 4 or more digits typed, phone, CNIC,
// transaction ID and amount digits match too ("0300 1234567", "35202-1234567-1", "12000"). Exact numbers rank first.
import type { State, Staff } from './types';
import { use, periodLabel } from './engine';
import { custId, flatList, FLAT_STATUS } from './people';
import { KIND_LABEL } from './approvals';
import { fd, rs } from './fmt';

export type Group = 'customers' | 'apartments' | 'payments' | 'bills' | 'requests' | 'approvals' | 'handovers' | 'clearances' | 'notices' | 'staff';
export const GROUPS: [Group, string][] = [['customers', 'Customers'], ['apartments', 'Apartments'], ['payments', 'Receipts & payments'], ['bills', 'Bills'],
  ['requests', 'Payment requests'], ['approvals', 'Approvals'], ['handovers', 'Cash hand-overs'], ['clearances', 'Clearance certificates'], ['notices', 'Notices'], ['staff', 'Staff']];
export interface Hit { title: string; sub: string; href: string; tag?: string; tone?: 'good' | 'bad' | 'warn' | 'info' }
export interface Found { group: Group; label: string; total: number; hits: Hit[] }
interface Cand extends Hit { hay: string; nums: string[]; ids: string[]; d: string }

const low = (s: unknown) => String(s ?? '').toLowerCase();
const dig = (s: unknown) => String(s ?? '').replace(/\D/g, '');

/** The words of a search and, when it has 4 or more digits, the digits. */
export function parseQuery(q: string) {
  const t = q.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
  const d = dig(t).length >= 4 ? dig(t) : '';
  // a phone typed the local way (0300…) matches numbers saved as +92 300…
  return { text: t, words: t ? t.split(' ') : [], digits: d, local: d.startsWith('0') && d.length >= 5 ? '92' + d.slice(1) : '' };
}
type Q = ReturnType<typeof parseQuery>;
function score(c: Cand, q: Q): number {
  const wordsHit = q.words.every(w => c.hay.includes(w));
  const digitsHit = !!q.digits && c.nums.some(n => n.includes(q.digits) || (!!q.local && n.includes(q.local)));
  if (!wordsHit && !digitsHit) return 0;
  if (c.ids.some(id => id === q.text || (!!q.digits && dig(id) === q.digits && id.length > 0))) return 100;
  if (c.ids.some(id => id.startsWith(q.text))) return 60;
  if (low(c.title).startsWith(q.text)) return 40;
  if (low(c.title).includes(q.text)) return 25;
  return digitsHit && !wordsHit ? 15 : 10;
}

/** The records of one building as search candidates, by group. Call inside use(s). */
function candidates(s: State): Record<Group, Cand[]> {
  const out: Record<Group, Cand[]> = { customers: [], apartments: [], payments: [], bills: [], requests: [], approvals: [], handovers: [], clearances: [], notices: [], staff: [] };
  const pid = s.project, pn = s.proj.name, own = new Map(s.owners.map(o => [o.id, o]));
  const bal = new Map<string, number>(); for (const e of s.entries) bal.set(e.ownerId, (bal.get(e.ownerId) || 0) + e.amount);
  const who = (oid: string | null | undefined) => { const o = oid ? own.get(oid) : null; return o ? { name: o.name, apt: o.apt, cid: custId(o) } : { name: '', apt: '', cid: '' }; };
  const cHref = (oid: string, extra = '') => `/customers/${pid}/${oid}${extra}`;
  for (const o of s.owners) {
    const id = custId(o), b = bal.get(o.id) || 0, past = o.status !== 'active';
    out.customers.push({ title: o.name, sub: `${id} · ${o.apt} · ${pn}${o.phone ? ` · ${o.phone}` : ''}${past ? ` · left ${o.closedOn ? fd(o.closedOn) : ''}` : ''}`,
      href: cHref(o.id), tag: past ? 'Past customer' : b > 0 ? `Owes ${rs(b)}` : b < 0 ? `${rs(-b)} credit` : 'Paid up', tone: past ? undefined : b > 0 ? 'bad' : 'good',
      hay: low([o.name, id, o.apt, o.block, o.type, o.cnic, o.phone, o.email, o.tenant?.name, o.tenant?.phone, pn].join(' ')),
      nums: [dig(o.phone), dig(o.cnic), dig(o.tenant?.phone)].filter(x => x.length >= 4), ids: [low(id), low(o.apt)], d: o.possession || '' });
  }
  for (const f of flatList()) {
    const holder = f.owner ? f.owner.name : f.lastName ? `last: ${f.lastName}` : 'no customer yet';
    out.apartments.push({ title: `Apartment ${f.apt}`, sub: `${pn}${f.block ? ` · Block ${f.block}` : ''} · ${f.type} · ${holder}`, href: `/apartments/${pid}/${encodeURIComponent(f.apt)}`,
      tag: FLAT_STATUS[f.status], tone: f.status === 'occupied' ? 'info' : f.status === 'booked' ? 'warn' : 'good',
      hay: low([f.apt, f.block, f.floor, f.type, f.owner?.name, f.lastName, pn, 'apartment flat'].join(' ')), nums: [], ids: [low(f.apt)], d: '' });
  }
  for (const p of s.payments) {
    const w = who(p.ownerId), bank = /bank/i.test(p.method);
    out.payments.push({ title: `${p.receipt || p.id} · ${rs(p.amount)}`, sub: `${w.name} · ${w.apt} · ${fd(p.d)} · ${bank ? 'Bank transfer' : 'Cash'}${p.txn ? ` · txn ${p.txn}` : p.ref ? ` · ${p.ref}` : ''}`,
      href: cHref(p.ownerId, `?doc=receipt:${p.id}`), tag: p.reversed ? 'Reversed' : bank ? 'Bank' : 'Cash', tone: p.reversed ? 'bad' : 'good',
      hay: low([p.receipt, p.id, p.ref, p.txn, w.name, w.apt, w.cid, p.method, p.enteredBy, p.approvedBy, p.collectorName, rs(p.amount), p.amount, 'receipt payment', pn].join(' ')),
      nums: [String(p.amount), dig(p.txn), dig(p.ref)].filter(x => x.length >= 3), ids: [low(p.receipt), low(p.id), low(p.txn)].filter(Boolean), d: `${p.d} ${p.t || ''}` });
  }
  for (const b of s.bills) {
    const w = who(b.ownerId), left = Math.max(0, b.net - b.paid), label = periodLabel(b);
    out.bills.push({ title: `${b.id} · ${rs(b.net)}`, sub: `${w.name} · ${w.apt} · ${label} · due ${fd(b.dueDate)}`, href: cHref(b.ownerId, `?doc=bill:${b.id}`),
      tag: left > 0 ? (b.dueDate < s.today ? `Overdue ${rs(left)}` : `Unpaid ${rs(left)}`) : 'Paid', tone: left > 0 ? (b.dueDate < s.today ? 'bad' : 'warn') : 'good',
      hay: low([b.id, `v-${b.id}`, w.name, w.apt, w.cid, label, rs(b.net), b.net, b.months ? 'bill maintenance' : 'bill electricity utility', pn].join(' ')),
      nums: [String(b.net)], ids: [low(b.id), low(`v-${b.id}`)], d: b.billDate });
  }
  for (const r of s.requests || []) {
    const w = who(r.ownerId);
    out.requests.push({ title: `Request ${rs(r.amount)} · ${w.apt}`, sub: `${w.name} · to ${r.managerName} · ${fd(r.d)} · ${r.method}`, href: cHref(r.ownerId),
      tag: r.status === 'open' ? 'Waiting' : r.status === 'entered' ? 'Entered' : r.status, tone: r.status === 'open' ? 'warn' : 'info',
      hay: low([r.id, w.name, w.apt, w.cid, r.managerName, r.byName, r.method, rs(r.amount), r.amount, r.note, 'request', pn].join(' ')), nums: [String(r.amount)], ids: [low(r.id)], d: `${r.d} ${r.t || ''}` });
  }
  for (const a of s.approvals || []) {
    const w = who(a.ownerId);
    out.approvals.push({ title: a.summary, sub: `${KIND_LABEL[a.kind] || a.kind}${w.apt ? ` · ${w.apt} ${w.name}` : ''} · asked by ${a.byName} · ${fd(a.d)} · ${pn}`, href: '/approvals',
      tag: a.status === 'pending' ? 'Waiting' : a.status, tone: a.status === 'pending' ? 'warn' : a.status === 'approved' ? 'good' : a.status === 'rejected' ? 'bad' : undefined,
      hay: low([a.summary, KIND_LABEL[a.kind], a.kind, w.name, w.apt, a.byName, a.decidedByName, a.note, a.id, 'approval', pn].join(' ')), nums: [], ids: [low(a.id)], d: `${a.d} ${a.t || ''}` });
  }
  for (const h of s.handovers || []) {
    out.handovers.push({ title: `Hand-over ${rs(h.amount)} from ${h.fromName}`, sub: `${fd(h.d)} · ${pn}${h.depositSlip ? ` · deposit slip ${h.depositSlip}` : ''}${h.receivedBy ? ` · received by ${h.receivedBy}` : ''}`, href: '/cash',
      tag: h.depositSlip ? 'Deposited' : h.status === 'received' ? 'Received' : h.status === 'disputed' ? 'Sent back' : 'Waiting', tone: h.depositSlip ? 'good' : h.status === 'disputed' ? 'bad' : 'warn',
      hay: low([h.id, h.fromName, h.receivedBy, h.depositSlip, h.depositedBy, rs(h.amount), h.amount, 'hand-over handover cash deposit', pn].join(' ')),
      nums: [String(h.amount), dig(h.depositSlip)].filter(x => x.length >= 3), ids: [low(h.id), low(h.depositSlip)].filter(Boolean), d: `${h.d} ${h.t || ''}` });
  }
  for (const c of s.clearances || []) {
    const w = who(c.ownerId);
    out.clearances.push({ title: `Clearance ${c.no}`, sub: `${w.name} · ${w.apt} · ${fd(c.d)} · issued by ${c.by}`, href: cHref(c.ownerId, `?doc=clearance:${c.no}`), tag: 'Certificate', tone: 'good',
      hay: low([c.no, w.name, w.apt, w.cid, c.by, 'clearance certificate', pn].join(' ')), nums: [], ids: [low(c.no)], d: c.d });
  }
  for (const n of s.notices || []) {
    out.notices.push({ title: n.title, sub: `${fd(n.d)} · ${pn} · ${n.audience.length > 60 ? n.audience.slice(0, 60) + '…' : n.audience} · by ${n.by}`, href: `/p/${pid}/send?mode=notice`,
      hay: low([n.title, n.text, n.audience, n.by, n.kind, 'notice', pn].join(' ')), nums: [], ids: [low(n.id)], d: `${n.d} ${n.t || ''}` });
  }
  return out;
}

/** Search the given buildings (and staff, for the Admin). `only`: one group, up to 60 results; otherwise `per` of each. */
export function searchAll(states: State[], me: Staff, staffList: Staff[], q: string, opts: { only?: Group | null; per?: number } = {}): Found[] {
  const query = parseQuery(q);
  if (query.text.length < 2 && query.digits.length < 4) return [];
  const per = opts.only ? 60 : opts.per || 6;
  const all = new Map<Group, { c: Cand; s: number }[]>();
  const add = (g: Group, list: Cand[]) => { const arr = all.get(g) || []; for (const c of list) { const sc = score(c, query); if (sc) arr.push({ c, s: sc }); } all.set(g, arr); };
  for (const s of states) {
    const groups = use(s, () => candidates(s));
    for (const [g] of GROUPS) if (g !== 'staff' && (!opts.only || opts.only === g)) add(g, groups[g]);
  }
  if (me.role === 'admin' && (!opts.only || opts.only === 'staff')) add('staff', staffList.map(x => ({ title: x.name, sub: `${x.email || ''} · ${x.role === 'manager' ? 'Building manager' : x.role === 'accountant' ? 'Accountant' : 'Admin'}${x.leftOn ? ` · left ${fd(x.leftOn)}` : ''}`,
    href: '/admin', tag: x.active && !x.leftOn ? 'Can sign in' : 'No access', tone: x.active && !x.leftOn ? 'good' as const : undefined,
    hay: low([x.name, x.email, x.role, x.staffNo, x.phone, 'staff employee'].join(' ')), nums: [dig(x.phone)].filter(n => n.length >= 4), ids: [low(x.staffNo), low(x.email)].filter(Boolean), d: '' })));
  const out: Found[] = [];
  for (const [g, label] of GROUPS) {
    const arr = all.get(g); if (!arr || !arr.length) continue;
    arr.sort((a, b) => b.s - a.s || b.c.d.localeCompare(a.c.d));
    out.push({ group: g, label, total: arr.length, hits: arr.slice(0, per).map(({ c }) => ({ title: c.title, sub: c.sub, href: c.href, tag: c.tag, tone: c.tone })) });
  }
  return out;
}
