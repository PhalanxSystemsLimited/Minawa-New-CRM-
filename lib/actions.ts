'use server';
// Everything staff can do. Each action checks who is signed in, changes the project inside the lock
// (lib/ops.mutate), lets the dispatcher send what was queued, then returns to the page with a message.
import { bankJoin } from './bank';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import type { Owner, State, Staff, WaNumber } from './types';
import { parseNumbers, fmtNumber, normNumber, validNumber, MAX_LIMIT } from './wa-numbers';
import { requireStaff, requireRole, requireAdmin, roleName, staffName } from './session';
import { mutate, load, staffLog } from './ops';
import { getStore } from './store';
import { photoFor } from './actions-photos';
import { photoStore } from './images';
import {
  ownerById, balance, recordPayment, createBill, sendBill, isBillingDay, unitOf, log, at, nid, rateTypes,
  verifyProof, rejectProof, sendDues, setTargetOption, pushMsg, resyncFines, apartments, monthsToBill, billDateOf, recordCash, officeCash, payLimits, payBlock, GEN, GEN_FEE } from './engine';
import { fd, rs, ord, waDigits, todayPKT, monthsIn } from './fmt';
import { normCnic, keepCustIds, staffNos, nextCustId, accountantsOf, reportsToAcc, withoutAcc } from './people';
import { finalElec, billFinal } from './meter';
import { normPhone } from './importer';
import { blankOwner } from './seed';
import { use } from './engine';
import { changeOrRequest, type ChangeResult } from './approvals';
import { billDoc } from './docdata';

const S = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
/** Where a customer's window returns: the customer's page when it was opened there, else the apartment page. */
const ownerPath = (pid: string, oid: string, fd?: FormData) => { const b = fd ? String(fd.get('back') ?? '') : ''; return b === `/customers/${pid}/${oid}` ? b : `/p/${pid}/apartments/${oid}`; };
const go = (path: string, toast?: string, extra = ''): never => redirect(path + (path.includes('?') ? '&' : '?') + (toast ? 't=' + encodeURIComponent(toast) : '') + extra);
/** Runs a change; a rule it breaks (e.g. a missing reason) comes back as a message instead of an error page. */
async function attempt<T>(fn: () => Promise<T>): Promise<T | { error: string }> { try { return await fn(); } catch (e) { return { error: (e as Error).message }; } }
const failed = (x: unknown): x is { error: string } => !!x && typeof x === 'object' && 'error' in x;
function needOwner(s: State, oid: string): Owner { const o = ownerById(oid); if (!o) throw new Error('Apartment not found'); return o; }

/* ---------- apartment ---------- */
export async function recordPaymentAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid');
  // 26 Nov 2026: a building manager enters payments only by answering the accountant's payment requests.
  if (staff.role === 'manager') go('/', 'Payments are entered from your payment requests');
  const amt = Math.round(+S(fdata, 'amt'));
  if (!(amt > 0)) go(ownerPath(pid, oid, fdata), 'Enter an amount');
  // Amount checks (21 Nov 2026): above what is owed needs the tick; far above it is blocked, except for the Admin.
  const lim = use(await load(pid, staff), () => { const o = ownerById(oid); if (!o) return null; return { owed: payLimits(o).owed, block: payBlock(o, amt) }; });
  if (!lim) go(`/p/${pid}`, 'Apartment not found');
  // 8 Dec 2026: what the payment is for (optional): from and to dates, shown on the receipt ("1 Sep – 1 Oct 2026").
  const pf = S(fdata, 'periodFrom'), pt = S(fdata, 'periodTo'), okD = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(Date.parse(x));
  const period = pf || pt ? { periodFrom: pf, periodTo: pt } : null;
  const formBack = S(fdata, 'billId') ? `/p/${pid}/electricity?m=elecpaid-${encodeURIComponent(S(fdata, 'billId'))}&oid=${encodeURIComponent(oid)}` : ownerPath(pid, oid, fdata) + `?m=recpay${S(fdata, 'method') === 'Bank transfer' ? '-bank' : ''}`;
  // Payments are entered by building managers and accountants only (no online payments); the Admin only enters an
  // amount above what one entry can take (after checking it is right).
  if (staff.role === 'admin') {
    if (!lim!.block) go(ownerPath(pid, oid, fdata), 'Payments are entered by the building manager or the Accountant');
    if (!S(fdata, 'ref') || S(fdata, 'over') !== '1') go(ownerPath(pid, oid, fdata) + '?m=recpay', 'Enter the receipt number and tick to confirm the amount');
    if (period && (!okD(pf) || !okD(pt) || pt < pf)) go(ownerPath(pid, oid, fdata) + '?m=recpay', 'Pick both dates of the period the payment is for, the "to" date on or after the "from" date');
    const p = await mutate(pid, staff, s => officeCash(needOwner(s, oid), amt, S(fdata, 'ref'), s.today, at(15), staff.id, staffName(staff), period));
    redirect(`${ownerPath(pid, oid, fdata)}?doc=receipt:${p.id}&flash=staff`);
  }
  if (lim!.block) go(formBack, lim!.block);
  if (period && (!okD(pf) || !okD(pt) || pt < pf)) go(formBack, 'Pick both dates of the period the payment is for, the "to" date on or after the "from" date');
  if (amt > lim!.owed && S(fdata, 'over') !== '1') go(formBack, `Rs ${amt.toLocaleString('en-US')} is more than the Rs ${lim!.owed.toLocaleString('en-US')} owed: tick to confirm the amount (the extra becomes advance credit)`);
  // A building manager enters a payment (cash or bank transfer): since 19 Nov 2026 it counts at once (balance, receipt)
  // and he goes straight to sending the receipt; the Accountant then confirms he received the money.
  // 7 Dec 2026: the accountant records cash (receipt number) or a bank transfer (transaction ID, and an optional photo of
  // the customer's phone screen). A bank transfer isn't cash, so it goes in no hand-over.
  const bank = S(fdata, 'method') === 'Bank transfer', txn = S(fdata, 'txn').slice(0, 80), forWhat = S(fdata, 'forWhat') === 'electricity' ? 'electricity' as const : null;
  if (bank) {
    if (!txn) go(formBack, 'Enter the bank transaction ID');
    let photo: string | null = null;
    try { photo = (await photoFor(S(fdata, 'photo'), pid, 'payment'))?.id || null; } catch (e) { go(formBack, (e as Error).message); }
    const name = staffName(staff);
    const p = await mutate(pid, staff, s => recordPayment(needOwner(s, oid), amt, 'Bank transfer', S(fdata, 'ref') || txn, s.today, 'staff', at(15), name,
      { collectorId: staff.id, collectorName: name, enteredBy: name, approvedBy: name, approvedAt: `${s.today} ${at(15)}`, txn, photoId: photo, forWhat, ...(period || {}) }));
    if (photo) await (await getStore()).linkImage(photo, p.id).catch(() => undefined);
    redirect(`${ownerPath(pid, oid, fdata)}?doc=receipt:${p.id}&flash=staff`);
  }
  if (!S(fdata, 'ref')) go(formBack, 'Enter the receipt number you gave the customer');
  const p = await mutate(pid, staff, s => officeCash(needOwner(s, oid), amt, S(fdata, 'ref'), s.today, at(15), staff.id, staffName(staff), period));
  redirect(`${ownerPath(pid, oid, fdata)}?doc=receipt:${p.id}&flash=staff`);
}
export async function promiseAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), d = S(fdata, 'd'), note = S(fdata, 'note');
  await mutate(pid, staff, s => { const o = needOwner(s, oid); o.promiseUntil = d; o.notes.push({ d: s.today, by: staffName(staff), text: `Promised to pay by ${fd(d)}.${note ? ' ' + note : ''}` }); log(s.today, at(15), 'job', `Promise to pay recorded for ${o.apt} until ${fd(d)}. Notices paused`, o.id); });
  go(ownerPath(pid, oid, fdata), 'Promise saved. Notices paused until ' + fd(d));
}
export async function noteAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), text = S(fdata, 'text');
  if (text) await mutate(pid, staff, s => { needOwner(s, oid).notes.push({ d: s.today, by: staffName(staff), text }); }, { send: false, what: s => `Note added to ${ownerById(oid)?.apt || 'an apartment'} by ${staffName(staff)}: ${text.slice(0, 140)}` });
  go(ownerPath(pid, oid, fdata) + '?tab=notes', 'Note saved');
}
export async function discountAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), k = S(fdata, 'kind'), v = Math.max(0, Math.round(+S(fdata, 'value') || 0));
  // 17 Dec 2026: a wrong figure keeps the form open with the reason shown in it (it used to close with only a toast).
  const again = ownerPath(pid, oid, fdata) + '?m=discount', until = S(fdata, 'until');
  if (k === 'pct' && v > 100) go(again, `A percentage discount can be at most 100. For ${v.toLocaleString('en-US')} rupees off each bill, choose "Fixed amount off each bill".`);
  if ((k === 'pct' || k === 'fixed') && !v) go(again, k === 'pct' ? 'Enter the discount percent, e.g. 10' : 'Enter the amount taken off each bill');
  if (until && until < todayPKT()) go(again, 'The end date has already passed. Leave it empty, or pick today or a later date.');
  // An admin's discount applies now; an accountant's waits for an admin's approval.
  const r = await attempt(() => mutate(pid, staff, s => changeOrRequest(needOwner(s, oid), 'discount', { kind: k === 'none' || !v ? 'none' : k, value: v, until: S(fdata, 'until') || null, apply: S(fdata, 'apply') === 'current' ? 'current' : 'next' }, S(fdata, 'why')), { send: false }));
  if (failed(r)) go(ownerPath(pid, oid, fdata) + '?m=discount', r.error);
  go(ownerPath(pid, oid, fdata), (r as ChangeResult).text);
}
export async function clearanceAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid');
  const no = await mutate(pid, staff, s => {
    const o = needOwner(s, oid);
    if (balance(o) > 0) return null;
    let c = s.clearances.find(x => x.ownerId === o.id);
    if (!c) { c = { no: 'DC-' + s.today.slice(0, 4) + '-' + String(nid('dc')).padStart(3, '0'), ownerId: o.id, project: pid, d: s.today, by: staffName(staff) }; s.clearances.push(c); log(s.today, at(15), 'admin', `Dues Clearance certificate ${c.no} issued for ${o.apt}`, o.id); }
    return c.no;
  }, { send: false });
  if (!no) go(ownerPath(pid, oid, fdata), 'Dues are outstanding, so no certificate can be issued');
  redirect(`${ownerPath(pid, oid, fdata)}?doc=clearance:${no}`);
}
export async function transferAction(fdata: FormData) {
  const staff = await requireAdmin(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), name = S(fdata, 'name').replace(/\s+/g, ' '), phone = S(fdata, 'phone');
  // The buyer's details from their CNIC, and the meter reading on the day (21 Nov 2026).
  const cnic = normCnic(S(fdata, 'cnic')), cnicExpiry = S(fdata, 'cnicExpiry'), cnicAddress = S(fdata, 'cnicAddress').replace(/\s+/g, ' '), reading = S(fdata, 'reading'), again = ownerPath(pid, oid, fdata) + '?m=transfer';
  if (!name || !phone) go(again, 'Enter the buyer\'s full name and WhatsApp number');
  if (waDigits(phone).length < 10) go(again, 'That WhatsApp number looks too short. Include the country code, e.g. +92.');
  if (!cnic) go(again, 'Enter the buyer\'s CNIC number: 13 digits, e.g. 12345-1234567-1');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cnicExpiry)) go(again, 'Enter the CNIC expiry date');
  if (!cnicAddress) go(again, 'Enter the address on the CNIC');
  if (!/^\d+$/.test(reading)) go(again, 'Enter the meter reading now (numbers only)');
  const nidOut = await mutate(pid, staff, s => {
    const o = needOwner(s, oid), t = at(15), d = S(fdata, 'd') || s.today;
    if (balance(o) > 0) throw new Error('Dues are outstanding; record the payment first.');
    // Sub-meters: the seller's units since the last bill are billed now and must be paid (from advance) first.
    const fe = finalElec(o, +reading, d);
    if (fe.amount && balance(o) + fe.amount > 0) throw new Error(`Final electricity for ${o.apt} is ${rs(fe.amount)} (${fe.units} units since the last reading ${fe.prev}). Collect it first, then transfer.`);
    if (fe.amount) billFinal(o, +reading, d, staffName(staff));
    o.status = 'closed'; o.closedOn = d;
    let c = s.clearances.find(x => x.ownerId === o.id);
    if (!c) { c = { no: 'DC-' + s.today.slice(0, 4) + '-' + String(nid('dc')).padStart(3, '0'), ownerId: o.id, project: pid, d: s.today, by: staffName(staff) }; s.clearances.push(c); }
    keepCustIds();
    const n = blankOwner({ id: 'O' + nid('o'), project: pid, unit: unitOf(o), apt: o.apt, block: o.block, type: o.type, name, phone: normPhone(phone), possession: d, prevOwnerId: o.id, rate: o.rate, generator: !!o.generator,
      floor: o.floor, customerId: nextCustId(), cnic, cnicExpiry, cnicAddress, meterIn: { d, reading: +reading } });
    if (!o.meterOut) o.meterOut = { d, reading: +reading };
    s.owners.push(n);
    log(s.today, t, 'admin', `${o.apt} transferred: ${o.name}'s account closed (clearance ${c.no}); new account for ${name}, billed on the ${ord(+d.slice(8))}`, n.id);
    if (isBillingDay(n, s.today)) { const b = createBill(n, s.today); sendBill(n, b, s.today); }
    return n.id;
  });
  go(ownerPath(pid, nidOut), 'Transfer done. The buyer is billed from the transfer date.');
}
export async function disconnectAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), sv = S(fdata, 'service');
  await mutate(pid, staff, s => { const o = needOwner(s, oid); o.suspensions.push({ service: sv, from: s.today, to: null, by: staffName(staff) }); log(s.today, at(15), 'flag', `${sv} disconnection recorded for ${o.apt}`, o.id); }, { send: false });
  go(ownerPath(pid, oid, fdata), 'Disconnection recorded');
}
export async function restoreAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid');
  await mutate(pid, staff, s => { const o = needOwner(s, oid); o.suspensions.forEach(x => { if (!x.to) { x.to = s.today; log(s.today, at(15), 'admin', `${x.service} restored for ${o.apt}`, o.id); } }); }, { send: false });
  go(ownerPath(pid, oid, fdata), 'Restoration recorded');
}
export async function fixNumberAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), phone = S(fdata, 'phone');
  if (waDigits(phone).length < 10) go(ownerPath(pid, oid, fdata) + '?m=fix', 'That doesn\'t look like a full WhatsApp number. Include the country code, e.g. +92.');
  await mutate(pid, staff, s => {
    const o = needOwner(s, oid);
    o.phone = phone; o.invalidPhone = false; o.noPhone = false;
    o.notes.push({ d: s.today, by: staffName(staff), text: `WhatsApp number corrected to ${phone}.` });
    log(s.today, at(15), 'admin', `Number fixed for ${o.apt}; latest balance resent`, o.id);
    if (balance(o) > 0) sendDues(o, s.today, at(15));
  });
  go(ownerPath(pid, oid, fdata), 'Number saved and message resent');
}
export async function editOwnerAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), oid = S(fdata, 'oid');
  const asked = await attempt(() => mutate(pid, staff, s => {
    const o = needOwner(s, oid), ch: string[] = [];
    const name = S(fdata, 'name'), phone = S(fdata, 'phone'), email = S(fdata, 'email'), pos = S(fdata, 'possession');
    if (name && name !== o.name) { ch.push(`name ${o.name} → ${name}`); o.name = name; }
    if (phone !== o.phone) { ch.push(`WhatsApp ${o.phone || 'none'} → ${phone || 'none'}`); o.phone = phone; o.noPhone = !phone; o.invalidPhone = !phone; }
    if (email !== o.email) o.email = email;
    // CNIC details (21 Nov 2026): optional here (customers from before may not have given them yet), checked when given.
    if (fdata.has('cnic')) {
      const raw = S(fdata, 'cnic'), cnic = raw ? normCnic(raw) : null, exp = S(fdata, 'cnicExpiry'), addr = S(fdata, 'cnicAddress').replace(/\s+/g, ' ');
      if (raw && !cnic) throw new Error('The CNIC number needs 13 digits, e.g. 12345-1234567-1');
      if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) throw new Error('Check the CNIC expiry date');
      if ((cnic || null) !== (o.cnic || null)) ch.push(`CNIC ${o.cnic || 'none'} → ${cnic || 'none'}`);
      if ((exp || null) !== (o.cnicExpiry || null)) ch.push(`CNIC expiry ${o.cnicExpiry ? fd(o.cnicExpiry) : 'none'} → ${exp ? fd(exp) : 'none'}`);
      if ((addr || null) !== (o.cnicAddress || null)) ch.push('address on CNIC changed');
      o.cnic = cnic; o.cnicExpiry = exp || null; o.cnicAddress = addr || null;
      if (!o.customerId) keepCustIds();
    }
    // 7 Dec 2026: messages to the tenant instead of the owner (the accountant changes it here; it saves straight away).
    if (fdata.has('tenantName') || fdata.has('tenantOn')) {
      const on = fdata.get('tenantOn') === 'on', tn = S(fdata, 'tenantName').replace(/\s+/g, ' ').slice(0, 80), tpRaw = S(fdata, 'tenantPhone'), tp = tpRaw ? normPhone(tpRaw) : '';
      if (on && !tn) throw new Error('Enter the tenant\'s name');
      if (on && waDigits(tpRaw).length < 10) throw new Error('Enter the tenant\'s WhatsApp number, with the country code, e.g. +92.');
      const was = o.tenant || null, next = tn || tp ? { name: tn, phone: tp, on } : null;
      if (JSON.stringify(was) !== JSON.stringify(next)) {
        ch.push(on ? `WhatsApp messages now go to the tenant ${tn} (${tp})` : was?.on ? 'WhatsApp messages go to the owner again' : `tenant ${tn || 'removed'}`);
        o.tenant = next;
      }
    }
    o.abroad = fdata.get('abroad') === 'on';
    if (staff.role === 'admin') { const ex = fdata.get('exempt') === 'on'; if (ex !== o.exempt) { ch.push(ex ? 'now exempt' : 'no longer exempt'); o.exempt = ex; if (!ex) o.exemptWhy = null; } }
    if (ch.length) log(s.today, at(15), 'admin', `${o.apt} edited by ${staffName(staff)}: ${ch.join('; ')}`, o.id);
    // What the flat is charged (billing plan, own monthly fee): an accountant's change waits for an admin's approval.
    const out: ChangeResult[] = [], why = S(fdata, 'why');
    const plan = S(fdata, 'plan');
    const ty = S(fdata, 'type');
    if (ty && ty !== o.type) out.push(changeOrRequest(o, 'apttype', { type: ty }, why));
    if (pos && (pos !== o.possession || !o.possessionKnown)) out.push(changeOrRequest(o, 'posdate', { possession: pos }, why));
    if (plan && ['monthly', 'quarterly', 'sixmonthly', 'annual'].includes(plan)) out.push(changeOrRequest(o, 'plan', { plan }, why));
    if (fdata.has('ownRate')) { const r = Math.max(0, Math.round(+S(fdata, 'ownRate').replace(/[,\s]/g, '') || 0)); out.push(changeOrRequest(o, 'rate', { rate: r || null, apply: S(fdata, 'apply') === 'current' ? 'current' : 'next' }, why)); }
    return out.filter(x => x.done === 'requested').map(x => x.summary);
  }, { send: false }));
  if (failed(asked)) go(ownerPath(pid, oid, fdata) + '?m=edit', `Not saved: ${asked.error}`);
  const list = asked as string[];
  go(ownerPath(pid, oid, fdata), list.length ? `Saved. Sent to an admin for approval: ${list.join('; ')}. It applies once approved.` : 'Saved');
}
export async function pickAction(fdata: FormData) {
  await requireRole('accountant');
  redirect(ownerPath(S(fdata, 'pid'), S(fdata, 'oid')) + '?m=send');
}

/* ---------- to do ---------- */
export async function verifyAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), id = S(fdata, 'id'), amt = Math.round(+S(fdata, 'amt') || 0), back = S(fdata, 'back');
  if (staff.role === 'manager') go(back || `/p/${pid}/todo`, 'Payments are confirmed by the Accountant');
  const p = await mutate(pid, staff, s => { const pr = s.proofs.find(x => x.id === id); if (!pr || pr.status !== 'pending') return null; return verifyProof(pr, s.today, at(15), staffName(staff), amt); });
  if (!p) go(back || `/p/${pid}/todo`, 'Already handled');
  if (back) go(back, `Payment recorded: receipt ${p!.receipt}`);
  redirect(`/p/${pid}/todo?doc=receipt:${p!.id}&flash=proof`);
}
export async function rejectAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), id = S(fdata, 'id'), back = S(fdata, 'back');
  if (staff.role === 'manager') go(back || `/p/${pid}/todo`, 'Payments are confirmed by the Accountant');
  const kind = await mutate(pid, staff, s => { const pr = s.proofs.find(x => x.id === id); if (!pr || pr.status !== 'pending') return null; rejectProof(pr, s.today, at(15), staffName(staff), S(fdata, 'reply')); return pr.kind || 'transfer'; });
  if (!kind) go(back || `/p/${pid}/todo`, 'Already handled');
  go(back || `/p/${pid}/todo`, kind === 'cash' ? 'Marked as not received. The building manager sees your note.' : 'Owner told on WhatsApp');
}
export async function alertDoneAction(fdata: FormData) {
  // A follow-up: the Accountant marks it done (since 25 Nov 2026 it is his work, not the building manager's).
  const staff = await requireRole('accountant'), pid = S(fdata, 'pid'), id = S(fdata, 'id');
  await mutate(pid, staff, s => { const a = s.alerts.find(x => x.id === id); if (a) a.done = true; return a; }, { send: false, what: (_s, a) => a ? `Alert for ${ownerById(a.ownerId)?.apt || 'an apartment'} marked done by ${staffName(staff)}: ${a.text.slice(0, 120)}` : null });
  go(`/p/${pid}/todo`);
}
export async function retryMessageAction(fdata: FormData) {
  const staff = await requireRole('accountant'), pid = S(fdata, 'pid'), id = S(fdata, 'id'), back = S(fdata, 'back') || `/p/${pid}/messages`;
  await mutate(pid, staff, s => { const m = s.messages.find(x => x.id === id); if (m && (m.status === 'failed' || m.status === 'skipped')) { m.status = 'pending'; m.error = null; log(s.today, at(15), 'message', `Message ${m.id} to ${ownerById(m.ownerId)?.apt} put back in Send on WhatsApp by ${staffName(staff)}`, m.ownerId); } });
  go(back, 'Added to Send on WhatsApp, ready to send by hand');
}

/* ---------- settings (admins) ---------- */
export async function targetOptionAction(fdata: FormData) {
  const staff = await requireAdmin(), pid = S(fdata, 'pid');
  await mutate(pid, staff, () => { setTargetOption(S(fdata, 'key') as 'disc' | 'exempt', fdata.get('all') ? null : S(fdata, 'id'), !!fdata.get('on')); }, { send: false });
  revalidatePath(`/p/${pid}`, 'layout');
}
export async function ratesAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), from = S(fdata, 'from'), back = `/p/${pid}/settings`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) go(back, 'Pick the date the new rates start');
  // An admin's rates apply now; an accountant's wait for an admin's approval.
  const r = await attempt(() => mutate(pid, staff, () => {
    const rates: Record<string, number> = {};
    for (const ty of [...new Set([...rateTypes().filter(t => !t.endsWith(GEN)), GEN_FEE, ...S(fdata, 'newtype').split(',').map(x => x.trim()).filter(Boolean)])]) { if (!fdata.has('r:' + ty)) continue; const v = Math.round(+S(fdata, 'r:' + ty) || 0); if (v > 0 || (ty === GEN_FEE && rateTypes().includes(GEN_FEE))) rates[ty] = v; }
    return changeOrRequest(null, 'rates', { from, rates, apply: S(fdata, 'apply') === 'current' ? 'current' : 'next' }, S(fdata, 'why'));
  }, { send: false }));
  go(back, failed(r) ? r.error : r.done === 'applied' ? 'Rates saved. Use a mass announcement to tell owners.' : r.text);
}
export async function rulesAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), back = `/p/${pid}/settings`;
  const n = (k: string, lo: number, hi: number, def: number) => { const v = Math.round(+S(fdata, k)); return Number.isFinite(v) && v >= lo && v <= hi ? v : def; };
  const r = await attempt(() => mutate(pid, staff, s => {
    const r0 = s.settings.rules;
    const remindOn = [...new Set(S(fdata, 'remindOn').split(/[,\s]+/).map(x => Math.round(+x)).filter(x => x >= 1 && x <= 28))].sort((x, y) => x - y);
    const utilities = [...new Set(S(fdata, 'utilities').split(',').map(x => x.trim()).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1)))];
    const c = { billDay: r0.billDay, dueDays: r0.dueDays, remindOn: r0.remindOn, flagDays: r0.flagDays, utilities, graceDays: r0.graceDays, billLead: n('billLead', 1, 60, r0.billLead), warnAfter: n('warnAfter', 1, 60, r0.warnAfter) };
    void remindOn;
    return changeOrRequest(null, 'rules', c, S(fdata, 'why'));
  }, { send: false }));
  go(back, failed(r) ? r.error : r.text);
}
/** The fine %: optionally re-works every late owner's fine now and sends them their updated dues. An accountant's
 *  change waits for an admin's approval. */
export async function fineAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), pct = Math.round(+S(fdata, 'feePct') * 10) / 10, back = `/p/${pid}/settings`;
  if (!(pct >= 0 && pct <= 50)) go(back + '#fine', 'The fine must be between 0% and 50%');
  const c = { feePct: pct, fineArrears: !!fdata.get('fineArrears'), apply: !!fdata.get('apply'), send: !!fdata.get('send') };
  const r = await attempt(() => mutate(pid, staff, () => changeOrRequest(null, 'fine', c, S(fdata, 'why')), { send: c.send }));
  go(back, failed(r) ? r.error : r.text);
}
export async function announceAction(fdata: FormData) {
  const staff = await requireRole('accountant'), pid = S(fdata, 'pid'), back = `/p/${pid}/send?mode=announce`;
  if (!S(fdata, 'text')) go(back, 'Write the message first');
  const r = await attempt(() => mutate(pid, staff, () => changeOrRequest(null, 'announce', { aud: S(fdata, 'aud') || 'all', text: S(fdata, 'text') }, S(fdata, 'why'))));
  go(back, failed(r) ? r.error : r.text);
}
export async function projectBankAction(fdata: FormData) {
  const staff = await requireAdmin();
  const pid = S(fdata, 'pid'), store = await getStore(), all = S(fdata, 'all') === '1';
  const b = { title: S(fdata, 'title'), bank: S(fdata, 'bank'), account: S(fdata, 'account') };
  const value = b.account ? bankJoin(b) : '';
  for (const p of await store.listProjects()) if (p.id === pid || (all && p.live)) {
    p.bank = value; await store.saveProject(p);
    await staffLog(staff, `Bank account for ${p.name} ${value ? `set to ${b.bank} A/C ${b.account}` : 'removed'} by ${staffName(staff)}`, { project: p.id });
  }
  go(`/p/${pid}/settings`, value ? `Bank account saved${all ? ' for every building' : ''}` : 'Bank account removed');
}

/* ---------- staff (admins) ---------- */
/* ---------- staff (admins) ---------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const roleLabel = (r: string) => r === 'admin' ? 'Admin' : r === 'manager' ? 'Building manager' : 'Accountant';
const roleOf = (v: string): Staff['role'] => v === 'admin' ? 'admin' : v === 'manager' ? 'manager' : 'accountant';
/** The buildings ticked on the staff form (only kept for Building managers). */
/** A building manager's accountant: an active accountant, or none. */
const reportsOf = (f: FormData, role: string, list: Staff[]): string[] => role !== 'manager' ? []
  : [...new Set(f.getAll('accountants').map(String))].filter(v => list.some(x => x.id === v && x.role === 'accountant' && x.active && !x.leftOn));
const accNames = (ids: string[], list: Staff[]) => ids.map(i => list.find(x => x.id === i)?.name || i).join(', ');
const buildingsOf = (f: FormData, role: string) => role === 'manager' || role === 'accountant' ? f.getAll('projects').map(String).filter(Boolean) : [];
async function authAdmin() {
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
}

/** Ends every Supabase sign-in session of a staff member (migration 0015's end_user_sessions; service role only). */
async function endSessions(id: string) {
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await db.rpc('end_user_sessions', { p_user: id });
    if (error) { console.error('end sessions', error.message); return false; }
    return true;
  } catch (e) { console.error('end sessions', (e as Error).message); return false; }
}

/** Edit someone's name, email, role, access or password. Every change is in the activity log (never the password itself). */
export async function staffAction(fdata: FormData) {
  const me = await requireAdmin(), store = await getStore();
  const id = S(fdata, 'id'), list = await store.listStaff(), st = list.find(x => x.id === id), back = `/admin?edit=${encodeURIComponent(id)}`;
  if (!st) go('/admin', 'Not found');
  const name = S(fdata, 'name') || st!.name, email = S(fdata, 'email').toLowerCase() || st!.email, role = roleOf(S(fdata, 'role')), projects = buildingsOf(fdata, role),
    active = !!fdata.get('active'), password = String(fdata.get('password') ?? '');
  const reportsTo = reportsOf(fdata, role, list);
  if (!EMAIL_RE.test(email)) go(back, 'Enter a valid email');
  if (list.some(x => x.id !== id && x.email.toLowerCase() === email)) go(back, 'Someone else already signs in with that email');
  if (password && password.length < 8) go(back, 'The new password needs at least 8 characters');
  if (st!.id === me.id && (role !== 'admin' || !active)) go(back, 'You can\'t remove your own admin access');
  if (st!.role === 'admin' && (role !== 'admin' || !active) && list.filter(x => x.role === 'admin' && x.active && x.id !== id).length === 0) go(back, 'Keep at least one admin who can sign in');
  const ch: string[] = [];
  if (name !== st!.name) ch.push(`name ${st!.name} → ${name}`);
  if (email !== st!.email) ch.push(`email ${st!.email} → ${email}`);
  if (role !== st!.role) ch.push(`role ${roleLabel(st!.role)} → ${roleLabel(role)}`);
  if (role !== 'admin' && [...(st!.projects || [])].sort().join(',') !== [...projects].sort().join(',')) ch.push(`buildings: ${projects.join(', ')}`);
  if ((role === 'manager' || role === 'accountant') && !projects.length) go(back, 'Please select at least one building for this role before saving.');
  if (active !== st!.active) ch.push(active ? 'can sign in again' : 'sign-in turned off');
  if ([...reportsTo].sort().join(',') !== [...accountantsOf(st!)].sort().join(',')) ch.push(`reports to ${reportsTo.length ? accNames(reportsTo, list) : 'no accountant'}`);
  if (password) ch.push('password changed');
  // WhatsApp numbers this person sends from (20 Nov 2026): checked, and every change logged.
  let waNumbers: WaNumber[] = [], bad = '';
  // 26 Nov 2026: a building manager sends no WhatsApp messages: he has no numbers.
  if (role !== 'manager') try { waNumbers = parseNumbers(S(fdata, 'waNumbers'), st!.waNumbers || []); } catch (e) { bad = (e as Error).message; }
  if (bad) go(back, bad);
  if (numsText(st!.waNumbers || []) !== numsText(waNumbers)) ch.push(`WhatsApp numbers: ${numsText(waNumbers) || 'none'}`);
  // CNIC details and phone (21 Nov 2026): checked when given.
  const rawC = S(fdata, 'cnic'), cnic = rawC ? normCnic(rawC) : null, cnicExpiry = S(fdata, 'cnicExpiry') || null, cnicAddress = S(fdata, 'cnicAddress').replace(/\s+/g, ' ') || null, rawP = S(fdata, 'phone');
  if (rawC && !cnic) go(back, 'The CNIC number needs 13 digits, e.g. 12345-1234567-1');
  if (cnicExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(cnicExpiry)) go(back, 'Check the CNIC expiry date');
  if (rawP && waDigits(rawP).length < 10) go(back, 'Enter the phone number with the country code, e.g. +92 3xx xxx xxxx');
  const phone = rawP ? normPhone(rawP) : null;
  if ((cnic || null) !== (st!.cnic || null)) ch.push(`CNIC ${st!.cnic || 'none'} → ${cnic || 'none'}`);
  if ((cnicExpiry || null) !== (st!.cnicExpiry || null)) ch.push(`CNIC expiry ${st!.cnicExpiry || 'none'} → ${cnicExpiry || 'none'}`);
  if ((cnicAddress || null) !== (st!.cnicAddress || null)) ch.push('address on CNIC changed');
  if ((phone || null) !== (st!.phone || null)) ch.push(`phone ${st!.phone || 'none'} → ${phone || 'none'}`);
  // Employee IDs: everyone without a stored one keeps theirs from now on (so the numbers never move).
  const nos = staffNos(list), staffNo = st!.staffNo || nos.map.get(st!.id) || null;
  for (const x of list) if (!x.staffNo && x.id !== st!.id) await store.saveStaff({ ...x, staffNo: nos.map.get(x.id) || null });
  if (!ch.length) go('/admin', 'Nothing changed');
  if (store.kind === 'supabase' && (email !== st!.email || password)) {
    const { error } = await (await authAdmin()).updateUserById(id, { ...(email !== st!.email ? { email, email_confirm: true } : {}), ...(password ? { password } : {}) });
    if (error) go(back, `Couldn't update the login: ${error.message}`);
  } else if (password) go(back, 'Local mode has one shared password (LOCAL_PASSWORD). Connect Supabase to give each person their own.');
  await store.saveStaff({ ...st!, name, email, role, active, projects, waNumbers, staffNo, cnic, cnicExpiry, cnicAddress, phone, accountantIds: reportsTo, reportsTo: reportsTo[0] || null });
  // An accountant who stops being one: his building managers no longer report to him (the Admin is told on the page).
  if (st!.role === 'accountant' && role !== 'accountant') for (const x of list) if (reportsToAcc(x, st!.id)) await store.saveStaff(withoutAcc(x, st!.id));
  // A new password or login, or sign-in turned off: sign them out on every device at once (18 Nov 2026).
  let ended = false;
  if (store.kind === 'supabase' && (password || email !== st!.email || (!active && st!.active)) && st!.id !== me.id) ended = await endSessions(st!.id);
  await staffLog(me, `${name}'s account changed by ${staffName(me)}: ${ch.join('; ')}${ended ? ' (signed out on every device)' : ''}`);
  go('/admin', `${name} updated${password ? '. Give them the new password' : ''}`);
}

/** Add someone: a Supabase login (email + first password, confirmed) and their staff row with the role. */
export async function inviteAction(fdata: FormData) {
  const me = await requireAdmin();
  const email = S(fdata, 'email').toLowerCase(), name = S(fdata, 'name'), role = roleOf(S(fdata, 'role')), projects = buildingsOf(fdata, role), password = String(fdata.get('password') ?? '');
  if (!email || !name || password.length < 8) go('/admin?add=1', 'Enter a name, an email and a password of at least 8 characters');
  if ((role === 'manager' || role === 'accountant') && !projects.length) go('/admin?add=1', 'Please select at least one building for this role before creating the account.');
  if (!EMAIL_RE.test(email)) go('/admin?add=1', 'Enter a valid email');
  let waNumbers: WaNumber[] = [], bad = '';
  if (role !== 'manager') try { waNumbers = parseNumbers(S(fdata, 'waNumbers')); } catch (e) { bad = (e as Error).message; }
  if (bad) go('/admin?add=1', bad);
  // 21 Nov 2026: their CNIC details and phone (an expired CNIC only warns on the form).
  const cnic = normCnic(S(fdata, 'cnic')), cnicExpiry = S(fdata, 'cnicExpiry'), cnicAddress = S(fdata, 'cnicAddress').replace(/\s+/g, ' '), phone = S(fdata, 'phone');
  if (!cnic) go('/admin?add=1', 'Enter the CNIC number: 13 digits, e.g. 12345-1234567-1');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cnicExpiry)) go('/admin?add=1', 'Enter the CNIC expiry date');
  if (!cnicAddress) go('/admin?add=1', 'Enter the address on the CNIC');
  if (waDigits(phone).length < 10) go('/admin?add=1', 'Enter their phone number with the country code, e.g. +92 3xx xxx xxxx');
  const store = await getStore(), list = await store.listStaff();
  if (list.some(x => x.email.toLowerCase() === email)) go('/admin', `${email} is already on the staff list. Use Edit to change their details.`);
  // Employee IDs: the people already there keep theirs from now on; this person gets the next one.
  const nos = staffNos(list);
  for (const x of list) if (!x.staffNo) await store.saveStaff({ ...x, staffNo: nos.map.get(x.id) || null });
  const staffNo = nos.next;
  let id = 'local-' + Date.now();
  if (store.kind === 'supabase') {
    const auth = await authAdmin();
    const { data, error } = await auth.createUser({ email, password, email_confirm: true });
    if (error || !data.user) go('/admin?add=1', `Couldn't add: ${error?.message}`);
    id = data.user!.id;
  }
  const reportsTo = reportsOf(fdata, role, list);
  await store.saveStaff({ id, email, name, role, active: true, projects, waNumbers, staffNo, phone: normPhone(phone), cnic, cnicExpiry, cnicAddress, accountantIds: reportsTo, reportsTo: reportsTo[0] || null });
  const as = role === 'admin' ? 'an admin' : role === 'manager' ? `a building manager (${projects.join(', ')}${reportsTo.length ? `, reports to ${accNames(reportsTo, list)}` : ''})` : `an accountant (${projects.join(', ')})`;
  await staffLog(me, `${name} (${staffNo}, CNIC ${cnic}, ${email}) added as ${as} by ${staffName(me)}${waNumbers.length ? `; WhatsApp numbers: ${numsText(waNumbers)}` : ''}`);
  go('/admin', `${name} (${staffNo}) can now sign in as ${as}`);
}

/* ---------- WhatsApp daily limit (20 Nov 2026) ---------- */
const numsText = (l: WaNumber[]) => l.map(n => `${fmtNumber(n.number)} (${n.label}, ${n.limit} a day${n.active ? '' : ', not in use'})`).join('; ');

/** The Admin lets a number open chats with more customers for the next 24 hours, with a reason (logged). */
export async function waExtraAction(fdata: FormData) {
  const me = await requireAdmin(), number = normNumber(S(fdata, 'number')), amount = Math.round(+S(fdata, 'amount')), reason = S(fdata, 'reason').slice(0, 300);
  const back = `/admin?extra=${encodeURIComponent(number)}#wa`;
  if (!validNumber(number)) go('/admin#wa', 'That number isn\'t on anyone\'s details');
  if (!(amount >= 1 && amount <= MAX_LIMIT)) go(back, `Allow between 1 and ${MAX_LIMIT} more customers`);
  if (!reason) go(back, 'Write the reason (it goes in the activity log)');
  const store = await getStore(), who = (await store.listStaff()).filter(x => (x.waNumbers || []).some(n => n.number === number)).map(x => x.name);
  if (!who.length) go('/admin#wa', 'That number isn\'t on anyone\'s details');
  await store.waExtra({ number, amount, reason, byId: me.id, byName: staffName(me) });
  await staffLog(me, `${staffName(me)} allowed ${amount} more WhatsApp customers for the next 24 hours on ${fmtNumber(number)} (${who.join(', ')}): ${reason}`);
  go('/admin#wa', `${fmtNumber(number)} can message ${amount} more customer${amount === 1 ? '' : 's'} in the next 24 hours`);
}

/* ---------- start billing a flat that isn't billed (30 Nov 2026) ---------- */
/** Directors' flats and flats with nothing on the 2026 sheet are not billed. The accountant (or the Admin) can turn
 *  billing on for one at any time: it is billed from today (or from go-live, if later), never for the months before. */
export async function startBillingAction(fdata: FormData) {
  const staff = await requireRole('accountant', 'admin'), pid = S(fdata, 'pid'), oid = S(fdata, 'oid'), b0 = S(fdata, 'back');
  const back = /^\/(p\/|customers\/|\?|$)/.test(b0) && !b0.startsWith('//') ? b0 || '/' : '/';
  let msg = '';
  try {
    msg = await mutate(pid, staff, s => {
      const o = needOwner(s, oid);
      if (!o.exempt) return `${o.apt} is already billed`;
      const from = s.today > s.goLive ? s.today : s.goLive, who = staffName(staff);
      o.exempt = false; o.exemptWhy = null; o.billFrom = from;
      const text = `Billing turned on by ${who}: billed from ${fd(from)}${o.director ? ' (director\'s flat)' : ''}; nothing before that is charged.`;
      o.notes.push({ d: s.today, by: who, text }); log(s.today, at(15), 'admin', `${o.apt}: ${text}`, o.id);
      return `${o.apt} is billed from ${fd(from)}`;
    }, { send: false });
  } catch (e) { msg = `Not saved: ${(e as Error).message}`; }
  go(back, msg);
}
