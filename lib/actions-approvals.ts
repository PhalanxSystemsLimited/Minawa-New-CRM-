'use server';
// Approving or rejecting an accountant's change to an owner's charges (admins), or withdrawing your own request.
import { redirect } from 'next/navigation';
import { requireStaff, requireAdmin } from './session';
import { mutate } from './ops';
import { getStore } from './store';
import { decide, withdraw, undoApproval } from './approvals';

const S = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const back = (fd: FormData) => { const b = S(fd, 'back'); return b.startsWith('/') && !b.startsWith('//') ? b : '/approvals'; };
const go = (path: string, toast: string): never => redirect(path + (path.includes('?') ? '&' : '?') + 't=' + encodeURIComponent(toast));

async function decideAction(fdata: FormData, approve: boolean | 'changes') {
  const staff = await requireAdmin(), pid = S(fdata, 'pid'), id = S(fdata, 'id');
  if (approve === 'changes' && !S(fdata, 'reply')) go(back(fdata), 'Write what should change in the note first');
  let r: { ok: boolean; text: string };
  let proj: import('./types').Project | null = null, wasLive = true;
  try { r = await mutate(pid, staff, s => { wasLive = s.proj.live; const x = decide(id, approve, S(fdata, 'reply')); proj = s.proj; return x; }); }   // sends what an approved fine or announcement queued
  catch (e) { r = { ok: false, text: `Not approved: ${(e as Error).message}` }; }
  // An approved go-live: the project itself is saved as live from its start month (30 Nov 2026).
  const p = proj as import('./types').Project | null;
  if (p && !wasLive && p.live) await (await getStore()).saveProject(p);
  go(back(fdata), r.text);
}
export async function approveAction(fdata: FormData) { return decideAction(fdata, true); }
export async function rejectAction(fdata: FormData) { return decideAction(fdata, false); }
/** The Admin sends a request back with what should change; the person who asked sends a corrected one. */
export async function changesAction(fdata: FormData) { return decideAction(fdata, 'changes'); }

export async function withdrawApprovalAction(fdata: FormData) {
  const staff = await requireStaff(), pid = S(fdata, 'pid'), id = S(fdata, 'id');
  const r = await mutate(pid, staff, () => withdraw(id, staff.id, staff.role === 'admin'), { send: false });
  go(back(fdata), r.text);
}

/** The Admin undoes an approved rate, rate-card, discount or plan change (within 7 days, before any bill used it). */
export async function undoApprovalAction(fdata: FormData) {
  const staff = await requireAdmin(), pid = S(fdata, 'pid'), id = S(fdata, 'id');
  let r: { ok: boolean; text: string };
  try { r = await mutate(pid, staff, () => undoApproval(id), { send: false }); } catch (e) { r = { ok: false, text: (e as Error).message }; }
  go(back(fdata), r.text);
}
