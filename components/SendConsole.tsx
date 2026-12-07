'use client';
// Send on WhatsApp by hand. 1) What to send. 2) Who: one by one, a block, everyone who owes, or everyone.
// 3) One owner at a time: open the chat in WhatsApp Web with the message typed in and send it there. Coming back to the
//    CRM asks "Did you send the message?" (WaReturnPrompt); the answer is recorded and the next owner comes up.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { prepareSendAction, recordSentAction, dropPendingAction, fineAction, releaseSendAction } from '@/lib/actions-send';
import type { SendItem, SendType } from '@/lib/manual-send';
import { Wa, Ic } from './icons';
import { clearAwait, type WaAnswer } from './WaReturnPrompt';
import { openWhatsApp, savedFrom, saveFrom } from './wa-open';
import { PhotoField } from './PhotoField';
import type { WaUse } from '@/lib/types';

/** A sending number for the picker: its label and daily limit (20 Nov 2026). */
export interface FromNumber { number: string; label: string; limit: number; shown: string }

export interface SendRow {
  id: string; apt: string; block: string; name: string; phone: string; hold: boolean; bal: number; balTxt: string; overdue: boolean;
  waiting: string[]; last: string | null; sentToday: boolean; why: Record<SendType, string | null>;
}
type Scope = 'all' | 'owing' | 'overdue' | 'pick' | `block:${string}`;
type Done = 'saving' | 'sent' | 'skipped' | 'aside' | 'error' | 'notsent';
const VARS = '{{name}} {{apt}} {{block}} {{total}} {{due}} {{project}}';

/** wa.me numbers: digits only, 03xx… → 923xx… */
const digits = (p: string) => { let d = p.replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0') && d.length === 11) d = '92' + d.slice(1); return d; };

export function SendConsole({ pid, rows, blocks, types, start, ids, go, notice, waiting, only = '', numbers = [], usage = [], plan }: {
  pid: string; rows: SendRow[]; blocks: string[]; types: { key: SendType; label: string; hint: string }[]; start: SendType; ids: string[]; go: boolean; notice: string; waiting: number; only?: string;
  numbers?: FromNumber[]; usage?: WaUse[]; plan?: string | null;
}) {
  const router = useRouter();
  const [type, setType] = useState<SendType>(start);
  const [scope, setScope] = useState<Scope>(ids.length ? 'pick' : 'all');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(ids));
  const [q, setQ] = useState(''), [showOut, setShowOut] = useState(false);
  const [title, setTitle] = useState('Message from Minawa Construction'), [text, setText] = useState(''), [pay, setPay] = useState(false);
  const [step, setStep] = useState<'pick' | 'run' | 'done'>('pick'), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [items, setItems] = useState<SendItem[]>([]), [left, setLeft] = useState<{ apt: string; why: string }[]>([]), [test, setTest] = useState<string | null>(null);
  const [i, setI] = useState(0), [opened, setOpened] = useState(false), [edits, setEdits] = useState<Record<string, string>>({}), [done, setDone] = useState<Record<string, Done>>({});
  const [via, setVia] = useState<'web' | 'app'>('web');
  // The WhatsApp number this person sends from, and how much of its daily limit is used (updated after each chat).
  const [from, setFrom] = useState(numbers[0]?.number || '');
  const [uses, setUses] = useState<Record<string, { used: number; limit: number; nextFree: string | null }>>(() => Object.fromEntries(usage.map(u => [u.number, { used: u.used, limit: u.limit + u.extra, nextFree: u.nextFree }])));
  const [opening, setOpening] = useState(false), [blocked, setBlocked] = useState('');
  useEffect(() => { const v = savedFrom(); if (v && numbers.some(n => n.number === v)) setFrom(v); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const pickFrom = (n: string) => { setFrom(n); saveFrom(n); setErr(''); };
  const fromN = numbers.find(n => n.number === from), fromU = uses[from] || (fromN ? { used: 0, limit: fromN.limit, nextFree: null } : null);
  const fromBar = numbers.length ? <div className={'sc-from' + (fromU && fromU.used >= fromU.limit ? ' full' : '')}>
    <span className="sc-from-l"><Wa /> Sending from</span>
    {numbers.length > 1 ? <select aria-label="Sending from" value={from} onChange={e => pickFrom(e.target.value)}>{numbers.map(n => <option key={n.number} value={n.number}>{n.shown} · {n.label}</option>)}</select> : <b className="num">{fromN?.shown} <span className="cell-sub">{fromN?.label}</span></b>}
    {fromU ? <span className="sc-from-u"><span className="sc-from-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, 100 * fromU.used / Math.max(1, fromU.limit))}%` }}></i></span>
      <b className="num">{fromU.used} of {fromU.limit}</b> customers in the last 24 hours{fromU.used >= fromU.limit ? <span className="tag bad">Limit reached</span> : null}</span> : null}
    {plan ? <span className="sc-from-plan">{plan}</span> : null}
  </div> : <div className="callout warn sc-from-none"><div><b>You have no WhatsApp number in the CRM yet.</b> Chats can&apos;t be opened until the Admin adds your number in Staff &amp; connections (with its daily limit).</div></div>;
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {   // phones can't use WhatsApp Web: open the app there unless the accountant chose otherwise
    let v: string | null = null; try { v = localStorage.getItem('minawa.waVia'); } catch { /* private mode */ }
    if (v === 'app' || v === 'web') setVia(v); else if (window.matchMedia?.('(pointer: coarse)').matches) setVia('app');
  }, []);
  const setViaSave = (v: 'web' | 'app') => { setVia(v); try { localStorage.setItem('minawa.waVia', v); } catch { /* ignore */ } };

  const inScope = (r: SendRow, s: Scope = scope) => s === 'all' || s === 'pick' ? true : s === 'owing' ? r.bal > 0 : s === 'overdue' ? r.overdue : r.block === s.slice(6);
  const can = useMemo(() => rows.filter(r => !r.why[type]), [rows, type]);
  const out = useMemo(() => rows.filter(r => r.why[type] && inScope(r)), [rows, type, scope]);   // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => can.filter(r => inScope(r) && (!q || `${r.apt} ${r.name} ${r.phone} ${r.block}`.toLowerCase().includes(q.toLowerCase()))), [can, scope, q]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Changing what or who: everyone eligible in that group is ticked (none when choosing one by one).
  const reset = (t: SendType, s: Scope) => setPicked(new Set(s === 'pick' ? [] : rows.filter(r => !r.why[t] && inScope(r, s)).map(r => r.id)));
  const chooseType = (t: SendType) => { setType(t); reset(t, scope); setErr(''); };
  const chooseScope = (s: Scope) => { setScope(s); reset(type, s); };
  useEffect(() => { if (!ids.length) reset(type, scope); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = can.filter(r => picked.has(r.id));
  const allTicked = list.length > 0 && list.every(r => picked.has(r.id));
  const toggleAll = () => setPicked(p => { const n = new Set(p); for (const r of list) allTicked ? n.delete(r.id) : n.add(r.id); return n; });

  async function begin(forIds = chosen.map(r => r.id)) {
    if (!forIds.length && !(type === 'queue' && (notice || only))) return;
    if (type === 'custom' && !text.trim()) { setErr('Write the message first.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await prepareSendAction({ pid, type, ids: forIds, title, text, pay, notice: notice || undefined, only: only || undefined });
      setItems(r.items); setLeft(r.left); setTest(r.test); setI(0); setOpened(false); setEdits({}); setDone({});
      setStep(r.items.length ? 'run' : 'done');
      if (!r.items.length && !r.left.length) setErr('Nothing to send for these owners.');
    } catch (e) { setErr((e as Error).message || 'Something went wrong. Try again.'); }
    setBusy(false);
  }
  // From To do: a notice or one kind of message for everyone waiting (no ids), or for the owners given (one receipt).
  useEffect(() => { if (go) begin(type === 'queue' && (notice || only) && !ids.length ? [] : ids); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const it = items[i], body = it ? (edits[it.key] ?? it.text) : '';
  const [fineBusy, setFineBusy] = useState(false);
  const toggleFine = async (add: boolean) => {
    if (!it) return; setFineBusy(true); setErr('');
    try {
      const r = await fineAction({ pid, item: it, add });
      if (!r.ok) setErr(r.error || 'Could not change the fine');
      else { setItems(xs => xs.map((x, j) => j === i ? { ...x, text: r.text || x.text, fine: r.fine ?? x.fine } : x)); setEdits(e => { const n = { ...e }; delete n[it.key]; return n; }); }
    } catch { setErr('Could not change the fine. Try again.'); }
    setFineBusy(false);
  };
  const to = it ? (test || digits(it.to || it.phone)) : '';
  const chatUrl = it ? (via === 'web' ? `https://web.whatsapp.com/send?phone=${to}&text=${encodeURIComponent(body)}` : `https://wa.me/${to}?text=${encodeURIComponent(body)}`) : '';
  const openChat = async () => {
    if (opening) return;
    setOpening(true); setErr(''); setBlocked('');
    const r = await openWhatsApp({ pid, item: { ...it, text: body }, to, url: chatUrl, from });
    setOpening(false);
    if (r.from && r.used != null && r.limit != null) setUses(u => ({ ...u, [r.from!]: { used: r.used!, limit: r.limit!, nextFree: r.nextFree ?? u[r.from!]?.nextFree ?? null } }));
    if (!r.ok) { setErr(r.error || 'The chat could not be opened.'); return; }
    if (r.blocked) setBlocked(chatUrl);
    setOpened(true);
  };
  const next = () => { setOpened(false); setBlocked(''); setErr(''); if (i + 1 < items.length) setI(i + 1); else { setStep('done'); router.refresh(); } };
  const mark = (k: string, v: Done) => setDone(d => ({ ...d, [k]: v }));
  const sent = () => {
    const item = { ...it, text: body, from: from || null }; clearAwait(item.key); mark(item.key, 'saving');
    // Saved in the background, in order, so the next chat can open straight away.
    chain.current = chain.current.then(() => recordSentAction({ pid, item, via: 'button' }).then(r => { mark(item.key, r.ok ? 'sent' : 'error'); if (!r.ok) setErr(`${item.apt}: not saved (${r.error}). Mark it again from the list.`); }, () => mark(item.key, 'error')));
    next();
  };
  const skip = () => { clearAwait(it.key); mark(it.key, 'skipped'); next(); };
  // The answer to "Did you send the message?" (already saved by the prompt): Yes moves on, No stays on this owner.
  const onAnswer = useRef<(a: WaAnswer) => void>(() => undefined);
  onAnswer.current = a => {
    if (a.sent) { mark(a.key, 'sent'); if (it?.key === a.key) next(); }
    else { mark(a.key, 'notsent'); if (it?.key === a.key) setOpened(false); }
  };
  useEffect(() => {
    const f = (e: Event) => onAnswer.current((e as CustomEvent<WaAnswer>).detail);
    window.addEventListener('minawa:wa-answer', f); return () => window.removeEventListener('minawa:wa-answer', f);
  }, []);
  const aside = () => { clearAwait(it.key); const k = it.key, ids2 = (it.parts?.length ? it.parts : [it]).flatMap(x => [x.fromMsg, ...x.replaces]).filter((x): x is string => !!x); mark(k, 'aside'); chain.current = chain.current.then(() => dropPendingAction({ pid, ids: ids2 })); next(); };
  const n = (v: Done) => Object.values(done).filter(x => x === v).length;
  const sentN = n('sent') + n('saving');

  if (step === 'pick') return <div className="card sc">
    {fromBar}
    <h3>1. What to send</h3>
    <div className="nc-types">{types.map(t => <button type="button" key={t.key} className="chipbtn" aria-pressed={type === t.key} onClick={() => chooseType(t.key)}>{t.label}{t.key === 'queue' ? <> <span className="n">{waiting}</span></> : null}</button>)}</div>
    <p className="cell-sub sc-hint">{types.find(t => t.key === type)?.hint}.{type === 'queue' && !waiting ? ' Nothing is waiting right now: bills, reminders and receipts appear here as the CRM makes them.' : ''}</p>
    {type === 'custom' ? <div className="sc-custom">
      <div className="form-row"><label htmlFor="sc-t">Title (for the history)</label><input id="sc-t" type="text" value={title} onChange={e => setTitle(e.target.value)} /></div>
      <div className="form-row"><label htmlFor="sc-m">Message</label><textarea id="sc-m" value={text} onChange={e => setText(e.target.value)} placeholder={'Dear {{name}}, …'} style={{ minHeight: 110 }}></textarea>
        <span className="cell-sub">Filled in for each owner: {VARS}. For water, lift or electricity notices use <a href={`/p/${pid}/send?mode=notice`}>Maintenance notice</a> above.</span></div>
      <label className="tg-row" style={{ border: 0, padding: 0 }}><input type="checkbox" checked={pay} onChange={e => setPay(e.target.checked)} /><span className="t">Add the amount due and how to pay, for owners who owe</span></label>
    </div> : null}

    <h3 style={{ marginTop: 18 }}>2. Who gets it</h3>
    <div className="nc-types">
      {([['all', 'Everyone'], ['owing', 'Owing'], ['overdue', 'Overdue'], ['pick', 'Choose one by one']] as [Scope, string][]).map(([k, l]) =>
        <button type="button" key={k} className="chipbtn" aria-pressed={scope === k} onClick={() => chooseScope(k)}>{l} <span className="n">{rows.filter(r => !r.why[type] && inScope(r, k)).length}</span></button>)}
      {blocks.length ? <select className="sc-block" aria-label="Block" value={scope.startsWith('block:') ? scope : ''} onChange={e => e.target.value && chooseScope(e.target.value as Scope)}>
        <option value="">By block…</option>{blocks.map(b => <option key={b} value={`block:${b}`}>Block {b} ({rows.filter(r => !r.why[type] && r.block === b).length})</option>)}</select> : null}
    </div>
    <div className="sc-bar"><input className="search" type="search" placeholder="Find apartment, owner or number" value={q} onChange={e => setQ(e.target.value)} aria-label="Find" />
      <label className="sc-all"><input type="checkbox" checked={allTicked} onChange={toggleAll} disabled={!list.length} /> Tick all shown</label></div>
    <div className="tg-list sc-list">{list.length ? list.map(r =>
      <label className="tg-row sc-row" key={r.id}><input type="checkbox" checked={picked.has(r.id)} onChange={e => setPicked(p => { const s2 = new Set(p); e.target.checked ? s2.add(r.id) : s2.delete(r.id); return s2; })} />
        <span className="t"><b>{r.apt}</b> · {r.name}<span className="cell-sub"> {r.phone}</span></span>
        <span className="sc-tags">{r.waiting.length && type === 'queue' ? <span className="tag info">{r.waiting.join(', ')}</span> : null}{r.overdue ? <span className="tag bad">Overdue</span> : null}{r.sentToday ? <span className="tag warn" title="Something was already sent to this owner today">Messaged today</span> : null}</span>
        <span className={`num sc-bal${r.bal > 0 ? '' : ' muted'}`}>{r.balTxt}</span></label>) : <p className="empty" style={{ margin: 14 }}>{q ? 'Nobody matches.' : 'Nobody here can get this message.'}</p>}</div>
    {out.length ? <div className="sc-out"><button type="button" className="link-btn" onClick={() => setShowOut(!showOut)}>{showOut ? 'Hide' : 'Show'} {out.length} who can&apos;t get this</button>
      {showOut ? <ul>{out.map(r => <li key={r.id}><b>{r.apt}</b> {r.name}: {r.why[type]}</li>)}</ul> : null}</div> : null}
    {err ? <div className="callout bad" style={{ marginTop: 12 }}><div>{err}</div></div> : null}
    <div className="m-actions" style={{ marginTop: 14 }}><span className="muted" style={{ fontSize: 12.5, marginRight: 'auto', alignSelf: 'center' }}>{chosen.length} owner{chosen.length === 1 ? '' : 's'} ticked</span>
      <button type="button" className="btn wa" disabled={!chosen.length || busy || !numbers.length} onClick={() => begin()}><Wa /> {busy ? 'Preparing…' : `Start sending to ${chosen.length}`}</button></div>
  </div>;

  if (step === 'done' || !it) return <div className="card sc">
    <h3>Done</h3>
    <p>{sentN} sent{n('skipped') ? `, ${n('skipped')} skipped` : ''}{n('aside') ? `, ${n('aside')} set aside` : ''}{n('notsent') ? `, ${n('notsent')} not sent` : ''}{n('error') ? `, ${n('error')} not saved` : ''}. Each sent message is on the owner&apos;s history.</p>
    {left.length ? <div className="sc-out"><b>Not included ({left.length})</b><ul>{left.map((x, k) => <li key={k}><b>{x.apt}</b>: {x.why}</li>)}</ul></div> : null}
    {err ? <div className="callout bad"><div>{err}</div></div> : null}
    <div className="m-actions"><button type="button" className="btn primary" onClick={() => { setStep('pick'); router.refresh(); }}>Send something else</button></div>
  </div>;

  return <div className="sc-run">
    <div className="card sc-main">
      {fromBar}
      <div className="card-row"><h3>{i + 1} of {items.length}</h3><span className="muted" style={{ fontSize: 12.5 }}>{sentN} sent{n('skipped') ? ` · ${n('skipped')} skipped` : ''}</span></div>
      <div className="sc-prog" aria-hidden="true"><span style={{ width: `${100 * i / items.length}%` }}></span></div>
      <div className="wa-to"><span className="wa-logo"><Wa /></span><div style={{ minWidth: 0 }}><div className="cell-sub">To</div><b className="num">+{to}</b>
        <div className="cell-sub">{it.parts?.length ? 'Apartments' : 'Apartment'} {it.apt}, {it.name}{test ? ` · testing, the owner's number is ${it.phone}` : ''}</div></div></div>
      {it.parts?.length ? <div className="callout info sc-combo"><div><b>One message for {new Set(it.parts.map(p => p.ownerId)).size} apartments on this number.</b> Each has its own bill link in the message; send it once.
        <div className="sc-combo-l">{it.parts.map(p => <span key={p.key}>{p.apt}: {p.title}{p.pdfHref ? <> · <a href={p.pdfHref} download>PDF</a></> : null}</span>)}</div></div></div> : null}
      <div className="form-row"><label htmlFor="sc-body">{it.title} <span className="cell-sub">(you can edit it here before opening the chat)</span></label>
        <textarea id="sc-body" value={body} onChange={e => setEdits(x => ({ ...x, [it.key]: e.target.value }))} style={{ minHeight: 210 }}></textarea></div>
      {it.fine && (it.fine.offer > 0 || it.fine.added > 0) ? <div className={`sc-fine${it.fine.added ? ' on' : ''}`}>
        <div className="t"><b>{it.fine.added ? `Fine added: Rs ${it.fine.added.toLocaleString('en-US')}` : `Add a fine? ${it.fine.pct}% of what is late = Rs ${it.fine.offer.toLocaleString('en-US')}`}</b>
          <span className="cell-sub">{it.fine.added ? 'It is in the message and on the customer\'s account.' : 'Your decision: send with the fine, or without it.'}</span></div>
        <button type="button" className={`btn sm${it.fine.added ? '' : ' primary'}`} disabled={fineBusy} onClick={() => toggleFine(!it.fine?.added)}>{fineBusy ? 'Saving…' : it.fine.added ? 'Remove fine' : 'Add fine'}</button>
      </div> : null}
      {it.pdfHref ? <div className="wa-att"><span className="pdf-ic" aria-hidden="true">PDF</span><div className="t"><b>{it.pdf?.kind === 'receipt' ? 'Receipt' : it.pdf?.kind === 'bill' ? 'Bill' : 'Statement'} PDF</b><span className="cell-sub">Optional: download it and attach it in the chat</span></div>
        <a className="btn sm" href={it.pdfHref} download><Ic n="download" s={14} /> Download</a></div> : null}
      {it.billPhoto ? <div className="wa-att sc-photo">{it.billPhoto.id ? <a className="ph-thumb" href={`/api/img/${it.billPhoto.id}`} target="_blank" rel="noopener"><img src={`/api/img/${it.billPhoto.id}`} alt="Photo of the bill" /></a> : <span className="pdf-ic ph-ic" aria-hidden="true"><Ic n="camera" s={16} /></span>}
        <div className="t"><b>Photo of the bill</b><span className="cell-sub">{it.billPhoto.id ? 'It is printed on the bill PDF the customer opens from the message.' : it.billPhoto.photos ? 'Not added yet: add it now and it is printed on the bill PDF the customer opens.' : 'Photos aren\'t set up yet (Cloudinary).'}</span></div>
        {it.billPhoto.photos ? <PhotoField pid={pid} kind="bill" owner={it.ownerId} attach={{ billId: it.billPhoto.billId }} current={it.billPhoto.id} label="Photo of the bill" small /> : null}</div> : null}
      {done[it.key] === 'notsent' ? <div className="callout warn" style={{ marginTop: 10 }}><div>Saved as <b>not sent</b>. Open the chat again to send it, or Skip.</div></div>
        : !opened ? <p className="cell-sub" style={{ margin: '10px 0 0' }}>Open the chat, press Send in WhatsApp, then come back here: the CRM asks whether it went and records your answer.</p> : null}
      {err ? <div className="callout bad" style={{ marginTop: 10 }}><div>{err}</div></div> : null}
      <div className="sc-acts">
        <button type="button" className={`btn ${opened ? '' : 'wa'}`} onClick={openChat} disabled={opening || !numbers.length}><Wa /> {opening ? 'Checking the daily limit…' : opened ? 'Open the chat again' : 'Open chat in WhatsApp'}</button>
        {blocked ? <a className="btn wa" href={blocked} target="minawa-whatsapp" rel="noopener"><Wa /> The browser blocked the tab: open the chat</a> : null}
        <button type="button" className="btn" onClick={sent} title="If the question didn't appear when you came back"><Ic n="check" s={15} /> Mark as sent</button>
        <button type="button" className="btn" onClick={skip}>Skip</button>
        {it.fromMsg || it.parts?.some(x => x.fromMsg) ? <button type="button" className="link-btn" onClick={aside} title="Don't send this one at all; it leaves the Ready to send list">Don&apos;t send this</button> : null}
        {i > 0 ? <button type="button" className="link-btn" onClick={() => { setOpened(false); setI(i - 1); }}>Back</button> : null}
      </div>
      <div className="sc-via"><span className="cell-sub">Open chats in</span>
        <button type="button" className="chipbtn" aria-pressed={via === 'web'} onClick={() => setViaSave('web')}>WhatsApp Web</button>
        <button type="button" className="chipbtn" aria-pressed={via === 'app'} onClick={() => setViaSave('app')}>WhatsApp app</button>
        <button type="button" className="link-btn" style={{ marginLeft: 'auto' }} onClick={() => { releaseSendAction({ pid, ownerIds: items.slice(i).flatMap(x => x.parts?.length ? x.parts.map(p => p.ownerId) : [x.ownerId]) }).catch(() => {}); setStep('done'); router.refresh(); }}>Stop here</button></div>
    </div>
    <div className="card sc-side"><h3>Queue</h3>
      <ol className="sc-q">{items.map((x, k) => { const st = done[x.key];
        return <li key={x.key} className={k === i ? 'on' : ''}><button type="button" onClick={() => { setOpened(false); setI(k); }}><b>{x.apt}</b> <span className="cell-sub">{x.name}</span></button>
          {st === 'sent' ? <span className="tag good">Sent</span> : st === 'saving' ? <span className="tag">Saving…</span> : st === 'skipped' ? <span className="tag">Skipped</span> : st === 'aside' ? <span className="tag">Not sending</span> : st === 'notsent' ? <span className="tag warn">Not sent</span> : st === 'error' ? <span className="tag bad">Not saved</span> : null}</li>; })}</ol>
      {left.length ? <div className="sc-out"><b>Not included ({left.length})</b><ul>{left.map((x, k) => <li key={k}><b>{x.apt}</b>: {x.why}</li>)}</ul></div> : null}
    </div>
  </div>;
}
