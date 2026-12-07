'use client';
// The Search screen's box and results (7 Dec 2026). Light on purpose, for slow office computers: the server does the
// searching (/api/search) and sends only what is shown; typing waits for a short pause, a newer search cancels the
// older one, answers already fetched are reused, and the list is plain links (no animation). Arrow keys move through
// the results and Enter opens one. The words searched stay in the address, so Back returns to them.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Ic } from './icons';

type Hit = { title: string; sub: string; href: string; tag?: string; tone?: string };
type Found = { group: string; label: string; total: number; hits: Hit[] };
const ICON: Record<string, string> = { customers: 'users', apartments: 'building', payments: 'receipt', bills: 'file', requests: 'send', approvals: 'shieldok', handovers: 'wallet', clearances: 'okc', notices: 'megaphone', staff: 'user' };

export function GlobalSearch({ initial, admin }: { initial: string; admin: boolean }) {
  const r = useRouter();
  const [q, setQ] = useState(initial), [res, setRes] = useState<Found[] | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [more, setMore] = useState<Record<string, Hit[]>>({}), [act, setAct] = useState(0);
  const cache = useRef(new Map<string, Found[]>()), ctrl = useRef<AbortController | null>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null), box = useRef<HTMLInputElement>(null);
  const tooShort = (s: string) => s.trim().length < 2 && s.replace(/\D/g, '').length < 4;

  const run = (s: string) => {
    const key = s.trim().toLowerCase();
    try { history.replaceState(history.state, '', key ? `/search?q=${encodeURIComponent(s.trim())}` : '/search'); } catch { /* old browser */ }
    if (tooShort(s)) { ctrl.current?.abort(); setRes(null); setBusy(false); return; }
    const hit = cache.current.get(key); if (hit) { ctrl.current?.abort(); setRes(hit); setMore({}); setAct(0); setBusy(false); return; }
    ctrl.current?.abort(); const c = new AbortController(); ctrl.current = c; setBusy(true); setErr('');
    fetch(`/api/search?q=${encodeURIComponent(s.trim())}`, { signal: c.signal, cache: 'no-store' })
      .then(x => x.ok ? x.json() : Promise.reject(new Error(x.status === 401 ? 'Signed out: sign in again.' : 'Search failed. Try again.')))
      .then((j: { results: Found[] }) => { cache.current.set(key, j.results); if (cache.current.size > 40) cache.current.delete(cache.current.keys().next().value as string); setRes(j.results); setMore({}); setAct(0); setBusy(false); })
      .catch((e: Error) => { if (e.name !== 'AbortError') { setErr(e.message); setBusy(false); } });
  };
  useEffect(() => {
    // Back/forward: the words are in the address (the page itself may come from the browser's cache without them).
    let start = initial; try { start = new URLSearchParams(location.search).get('q') || initial; } catch { /* old browser */ }
    if (start !== q) setQ(start);
    if (start) run(start); box.current?.focus(); return () => { ctrl.current?.abort(); if (timer.current) clearTimeout(timer.current); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const change = (v: string) => { setQ(v); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => run(v), 220); };
  const showAll = (g: string) => fetch(`/api/search?q=${encodeURIComponent(q.trim())}&only=${g}`, { cache: 'no-store' }).then(x => x.json()).then((j: { results: Found[] }) => setMore(m => ({ ...m, [g]: j.results[0]?.hits || [] }))).catch(() => undefined);

  const groups = (res || []).map(f => ({ ...f, hits: more[f.group] || f.hits }));
  const flat = groups.flatMap(f => f.hits);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAct(a => Math.min(flat.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAct(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && flat[act]) { e.preventDefault(); r.push(flat[act].href); }
    else if (e.key === 'Escape') { change(''); }
  };
  useEffect(() => { document.querySelector(`.gs-hit[data-i="${act}"]`)?.scrollIntoView({ block: 'nearest' }); }, [act]);
  const total = groups.reduce((a, f) => a + f.total, 0);
  let i = -1;
  return <div className="gs">
    <div className="gs-box"><Ic n="search" s={20} />
      <input ref={box} type="search" value={q} onChange={e => change(e.target.value)} onKeyDown={key} autoComplete="off" spellCheck={false} enterKeyHint="search"
        placeholder={`Name, customer ID, apartment, phone, CNIC, receipt or bill no., transaction ID, amount…`} aria-label="Search everything" />
      {busy ? <span className="gs-busy" aria-live="polite">Searching…</span> : null}
    </div>
    <p className="gs-hint">Searches customers (current and past), apartments, receipts and payments, bills, payment requests, approvals, cash hand-overs, clearance certificates and notices{admin ? ', and staff' : ''}, in every building you can open. ↑ ↓ to move, Enter to open.</p>
    {err ? <div className="callout bad"><div>{err}</div></div> : null}
    {res === null ? (q.trim() && tooShort(q) ? <p className="gs-empty">Type at least 2 letters, or 4 digits.</p> : null)
      : !groups.length ? <p className="gs-empty">Nothing found for <b>{q.trim()}</b>. Check the spelling, or try part of a name, a phone number or an apartment number.</p>
      : <>
        <p className="gs-count">{total} result{total === 1 ? '' : 's'}</p>
        {groups.map(f => <section className="gs-group" key={f.group}>
          <div className="gs-gh"><span className="gs-gi"><Ic n={ICON[f.group] || 'search'} s={15} /></span><b>{f.label}</b><span className="gs-n">{f.total}</span>
            {f.total > f.hits.length ? <button type="button" className="link-btn gs-all" onClick={() => showAll(f.group)}>Show all {f.total > 60 ? 'first 60' : f.total}</button> : null}</div>
          <div className="gs-list">{f.hits.map(h => { i++; const n = i;
            return <Link key={h.href + n} href={h.href} prefetch={false} className={'gs-hit' + (n === act ? ' on' : '')} data-i={n} onMouseEnter={() => setAct(n)}>
              <span className="gs-t"><b>{h.title}</b><small>{h.sub}</small></span>{h.tag ? <span className={`tag ${h.tone || ''}`}>{h.tag}</span> : null}</Link>; })}</div>
        </section>)}
      </>}
  </div>;
}
