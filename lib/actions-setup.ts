'use server';
// Setting a building up in the CRM (30 Nov 2026), for the accountant and the Admin, before it bills: its monthly fees,
// its apartments (lib/actions-people addAptAction) and its customers one by one, each with what they owed before
// (the opening balance). Billing starts only with the Admin's approval of the go-live month (approvals 'golive');
// the Admin may start it directly. Nothing here works once the building is billing.
import { redirect } from 'next/navigation';
import { requireRole, staffName } from './session';
import { mutate } from './ops';
import { getStore } from './store';
import { log, at, nid, rateTypes, ownerById } from './engine';
import { flatByApt, keepCustIds, normCnic } from './people';
import { changeOrRequest } from './approvals';
import { normPhone } from './importer';
import { blankOwner } from './seed';
import { NEW_PLANS, type Plan, type Project } from './types';
import { rs, waDigits } from './fmt';

const S = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const go = (pid: string, tab: string, toast: string, extra = ''): never => redirect(`/p/${pid}?st=${tab}${extra}&t=${encodeURIComponent(toast)}`);
const money = (v: string) => Math.round(+v.replace(/[,\s]/g, '') || 0);
const notLive = (p: Project) => { if (p.live) throw new Error(`${p.name} is billing already: change it from its own screens`); };

/** A monthly fee for an apartment type (added, or its amount changed), from the start of this year. */
export async function setupRateAction(f: FormData) {
  const staff = await requireRole('accountant', 'admin'), pid = S(f, 'pid'), type = S(f, 'type').replace(/\s+/g, ' '), amount = money(S(f, 'amount'));
  if (!type || type.length > 40) go(pid, 'fees', 'Write the apartment type, e.g. 2-Bed');
  if (!(amount > 0)) go(pid, 'fees', 'Enter the monthly fee');
  let msg = '';
  try {
    msg = await mutate(pid, staff, s => {
      notLive(s.proj);
      const from = `${s.today.slice(0, 4)}-01-01`, ex = s.rates.find(r => r.type.toLowerCase() === type.toLowerCase());
      if (ex) { const was = ex.amount; ex.amount = amount; log(s.today, at(15), 'admin', `Set-up: ${ex.type} monthly fee ${rs(was)} → ${rs(amount)} (${staffName(staff)})`); return `${ex.type}: ${rs(amount)} a month`; }
      s.rates.push({ id: `${pid}:${type}:${from}`, project: pid, type, from, amount });
      log(s.today, at(15), 'admin', `Set-up: ${type} added at ${rs(amount)} a month (${staffName(staff)})`);
      return `${type} added: ${rs(amount)} a month`;
    }, { send: false });
  } catch (e) { msg = `Not saved: ${(e as Error).message}`; }
  go(pid, 'fees', msg);
}

/** A customer in one of the building's apartments, with what they owed before billing starts (or their advance). */
export async function setupCustomerAction(f: FormData) {
  const staff = await requireRole('accountant', 'admin'), pid = S(f, 'pid'), oid = S(f, 'oid'), apt = S(f, 'apt');
  const again = (msg: string): never => go(pid, 'customers', msg, `&nc=${encodeURIComponent(oid || apt || '1')}`);
  const name = S(f, 'name').replace(/\s+/g, ' '), phone = S(f, 'phone'), pos = S(f, 'possession'), cnicRaw = S(f, 'cnic');
  const plan = ((NEW_PLANS as string[]).includes(S(f, 'plan')) ? S(f, 'plan') : 'monthly') as Plan;
  const owed = Math.round(+S(f, 'owed').replace(/[,\s]/g, '') || 0), own = money(S(f, 'ownRate')), gen = f.get('generator') === 'on';
  if (!apt && !oid) again('Choose the apartment');
  if (!name) again('Write the customer\'s full name');
  if (phone && waDigits(phone).length < 10) again('That WhatsApp number looks too short. Include the country code, e.g. +92.');
  if (pos && !/^\d{4}-\d{2}-\d{2}$/.test(pos)) again('Check the possession date');
  const cnic = cnicRaw ? normCnic(cnicRaw) : null;
  if (cnicRaw && !cnic) again('The CNIC number needs 13 digits, e.g. 12345-1234567-1');
  let msg = '';
  try {
    msg = await mutate(pid, staff, s => {
      notLive(s.proj);
      if (pos && pos > s.today) throw new Error('The possession date can\'t be in the future');
      const who = staffName(staff), ph = phone ? normPhone(phone) : '';
      const set = (o: import('./types').Owner) => {
        Object.assign(o, { name, phone: ph, noPhone: !ph, invalidPhone: !ph, possession: pos || '2000-01-01', possessionKnown: !!pos, plan,
          opening: Math.max(0, owed), openingLeft: Math.max(0, owed), credit: Math.max(0, -owed), rate: own || null, generator: gen, cnic });
      };
      if (oid) {
        const o = ownerById(oid); if (!o) throw new Error('Customer not found');
        set(o); log(s.today, at(15), 'admin', `Set-up: ${o.apt} customer details changed by ${who}`, o.id);
        return `${o.apt} · ${name} saved`;
      }
      const fl = flatByApt(apt);
      if (!fl) throw new Error(`${apt} isn't one of the apartments: add it first`);
      if (fl.owner) throw new Error(`${fl.apt} already has a customer (${fl.owner.name})`);
      if (!rateTypes().includes(fl.type)) throw new Error(`${fl.type} has no monthly fee yet: add it under Monthly fees`);
      const o = blankOwner({ id: 'O' + nid('o'), project: pid, apt: fl.apt, block: fl.block, floor: fl.floor || '', type: fl.type, name, phone: '', email: '', possession: '2000-01-01', possessionKnown: false,
        notes: [{ d: s.today, by: who, text: `Added during set-up by ${who}${owed ? `. Owed before billing starts: ${owed < 0 ? rs(-owed) + ' advance' : rs(owed)}` : ''}.` }] });
      set(o); s.owners.push(o); keepCustIds();
      log(s.today, at(15), 'admin', `Set-up: customer ${name} added to ${fl.apt} by ${who}${owed ? ` (opening ${owed < 0 ? rs(-owed) + ' credit' : rs(owed)})` : ''}`, o.id);
      return `${fl.apt} · ${name} added`;
    }, { send: false });
  } catch (e) { again(`Not saved: ${(e as Error).message}`); }
  go(pid, 'customers', msg);
}

/** Ask the Admin to start billing from a month (the Admin starts it at once). */
export async function setupGoLiveAction(f: FormData) {
  const staff = await requireRole('accountant', 'admin'), pid = S(f, 'pid'), m = S(f, 'month'), why = S(f, 'why');
  if (!/^\d{4}-\d{2}$/.test(m)) go(pid, 'start', 'Choose the month billing starts');
  let msg = '', proj: Project | null = null;
  try {
    const r = await mutate(pid, staff, s => { notLive(s.proj); const x = changeOrRequest(null, 'golive', { goLive: `${m}-01` }, why || 'Set-up finished: please start billing'); proj = s.proj; return x; }, { send: false });
    msg = r.done === 'applied' ? r.text : r.done === 'requested' ? `Sent to the Admin for approval: start billing from ${m}. Billing starts once approved.` : r.text;
  } catch (e) { msg = `Not sent: ${(e as Error).message}`; }
  const p = proj as Project | null;
  if (p && p.live) { await (await getStore()).saveProject(p); redirect(`/p/${pid}?t=${encodeURIComponent(msg)}`); }
  go(pid, 'start', msg);
}
