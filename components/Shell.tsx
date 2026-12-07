'use client';
// Sidebar and top bar, the demo's markup (renderNav, renderTop). Client components only to know the current page.
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Ic, Wa } from './icons';
import { Go, GlobalSearch } from './client';

export interface NavProject { id: string; name: string; place: string; live: boolean; todo: number; pays?: number; nopos?: number }

export function Sidebar({ projects, admin, role, approvals = 0, me }: { projects: NavProject[]; admin: boolean; role?: string; approvals?: number; me?: { name: string; role: string; signOut: () => Promise<void> } }) {
  const path = usePathname();
  const home = path === '/';
  const pid = path.startsWith('/p/') ? path.split('/')[2] : null;
  const [open, setOpen] = useState(true);
  return (
    <aside className="side" id="side" aria-label="Main menu">
      <div className="side-brand"><span className="side-logo"><img src="/assets/minawa-mark.png" alt="" /></span><div><div className="sb1">Minawa Construction</div><div className="sb2">ERP · Phase 1</div></div></div>
      <nav className="side-nav" id="nav" aria-label="Sections">
        <div className="side-h">Main</div>
        <Go href="/" className="side-i" current={home}><Ic n="dash" /><span className="side-l">Dashboard</span></Go>
        <div className="side-h">Modules</div>
        <button className={'side-i grp' + (pid ? ' in' : '')} aria-expanded={open} aria-controls="navMaint" onClick={() => setOpen(!open)}><Ic n="tool" /><span className="side-l">Maintenance</span><span className="chev" aria-hidden="true"><Ic n="chev" s={16} /></span></button>
        <div className="side-sub" id="navMaint" hidden={!open}>
          {projects.map(p => (
            <Go key={p.id} href={`/p/${p.id}`} className={'side-p' + (p.live ? '' : ' off')} current={pid === p.id}>
              <span className="side-l">{p.name}<small>{p.place}{p.live ? '' : ' · not set up'}</small></span>{p.pays && !path.startsWith(`/p/${p.id}/payments`) ? <span className="side-pay" title={`${p.pays} new payment${p.pays === 1 ? '' : 's'}: open Payments to see them`}>{p.pays}</span> : null}{p.todo ? <span className="side-b" title={`${p.todo} to do`}>{p.todo}</span> : null}
            </Go>))}
        </div>
        <div className="side-h">System</div>
        {role !== 'manager' ? <Go href="/search" className="side-i si si-srch" current={path.startsWith('/search')}><span className="si-ic" aria-hidden="true"><Ic n="search" /></span><span className="side-l">Search</span></Go> : null}
        <Go href="/whatsapp" className="side-i si si-wa" current={path.startsWith('/whatsapp') || path.startsWith('/messages')}><span className="si-ic" aria-hidden="true"><Wa /></span><span className="side-l">WhatsApp</span></Go>
        <Go href="/approvals" className="side-i si si-apv" current={path.startsWith('/approvals')}><span className="si-ic" aria-hidden="true"><Ic n="shieldok" /></span><span className="side-l">Approvals</span>{approvals ? <span className="side-b" title={admin ? `${approvals} waiting for your approval` : `${approvals} of your changes waiting`}>{approvals}</span> : null}</Go>
        {(() => { const n = admin ? 0 : projects.reduce((a, p) => a + (p.todo || 0), 0); return <Go href="/tasks" className="side-i si si-todo" current={path.startsWith('/tasks')}><span className="si-ic" aria-hidden="true"><Ic n="clip" /></span><span className="side-l">{admin ? 'Team To do' : 'To do'}</span>{n ? <span className="side-b" title={`${n} task${n === 1 ? '' : 's'} for you`}>{n}</span> : null}</Go>; })()}
        {role !== 'manager' ? <Go href="/statements" className="side-i si si-st" current={path.startsWith('/statements')}><span className="si-ic" aria-hidden="true"><Ic n="file" /></span><span className="side-l">Statements</span></Go> : null}
        {role !== 'manager' ? <Go href="/collect" className="side-i si si-col" current={path.startsWith('/collect')}><span className="si-ic" aria-hidden="true"><Ic n="wallet" /></span><span className="side-l">Collect payments</span></Go> : null}
        <Go href="/customers" className="side-i si si-cus" current={path.startsWith('/customers')}><span className="si-ic" aria-hidden="true"><Ic n="users" /></span><span className="side-l">Customers</span></Go>
        <Go href="/apartments" className="side-i si si-pos" current={path.startsWith('/apartments') || path.startsWith('/possession')}><span className="si-ic" aria-hidden="true"><Ic n="building" /></span><span className="side-l">Apartments</span></Go>
        <Go href="/payments" className="side-i si si-cash" current={path === '/payments' || path.startsWith('/cash') || path.startsWith('/received')}><span className="si-ic" aria-hidden="true"><Ic n="cash" /></span><span className="side-l">Payments</span></Go>
        <Go href="/reports" className="side-i si si-rpt" current={path.startsWith('/reports')}><span className="si-ic" aria-hidden="true"><Ic n="chart" /></span><span className="side-l">Reports</span></Go>
        <Go href="/log" className="side-i si si-log" current={path.startsWith('/log') || path.startsWith('/admin/activity')}><span className="si-ic" aria-hidden="true"><Ic n="history" /></span><span className="side-l">Activity</span></Go>
        {admin ? <Go href="/admin" className="side-i si si-adm" current={path === '/admin'}><span className="si-ic" aria-hidden="true"><Ic n="users" /></span><span className="side-l">Staff & connections</span></Go> : null}
      </nav>
      {me ? <div className="side-me"><span className="me-av">{me.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}</span><div className="side-me-t"><b>{me.name}</b><span>{me.role}</span></div><form action={me.signOut}><button type="submit" className="btn sm" title="Sign out"><Ic n="logout" s={14} /> Sign out</button></form></div> : null}
      <div className="side-foot">Phase 1 · Maintenance dues</div>
    </aside>
  );
}

export function Topbar({ todo, firstTodo, bell, roleLabel, initials, name, defaultPid, signOut, projects = [] }: { todo: number; firstTodo: string | null; bell?: { href: string; label: string }; roleLabel: string; initials: string; name: string; defaultPid: string; signOut: () => Promise<void>; projects?: { id: string; name: string }[] }) {
  const path = usePathname(), sp = useSearchParams();
  const pid = path.startsWith('/p/') ? path.split('/')[2] : defaultPid;
  const onApts = path === `/p/${pid}/apartments`;
  // The bell rings when the number waiting goes up: while the page is open, and since this browser last looked.
  const prev = useRef<number | null>(null);
  useEffect(() => {
    let was = prev.current;
    if (was === null) { try { const v = sessionStorage.getItem('minawa.bell'); was = v === null ? todo : +v; } catch { was = todo; } }
    prev.current = todo;
    try { sessionStorage.setItem('minawa.bell', String(todo)); } catch { /* private mode */ }
    if (todo > was) { const t = setTimeout(() => ringBell(), 500); return () => clearTimeout(t); }
  }, [todo]);
  return (
    <div className="top-in" id="topbar">
      <button className="icon-btn only-m" data-a="side-open" aria-label="Open menu"><Ic n="menu" /></button>
      <Go href="/" className="m-logo" ariaLabel="Dashboard"><img src="/assets/minawa-mark.png" alt="" /></Go>
      <label className="gsearch"><Ic n="search" s={16} /><GlobalSearch key={onApts ? 'a' : path} base={`/p/${pid}/apartments`} defaultValue={onApts ? sp.get('q') || '' : ''} /></label>
      <span className="top-sp"></span>
      <ThemeSwitch />
      <QuickActions projects={projects} pid={path.startsWith('/p/') ? path.split('/')[2] : null} role={roleLabel} />
      <Go href={bell?.href || (firstTodo ? `/p/${firstTodo}/todo` : `/p/${pid}/todo`)} className={'icon-btn bell-btn' + (todo ? ' has' : '')} title={bell?.label || 'To do'} ariaLabel={`${bell?.label || 'To do'}${todo ? `, ${todo} waiting` : ''}`}><Bell />{todo ? <span className="dot-n" key={todo}>{todo}</span> : null}</Go>
      <details className="more me-menu"><summary className="me"><span className="me-av">{initials}</span><div className="me-t"><div className="me-n">{roleLabel}</div><div className="me-r">Minawa Construction</div></div></summary>
        <div className="menu menu-r"><div className="menu-who"><b>{name}</b><span>{roleLabel}</span></div><SoundToggle /><FastToggle /><form action={signOut}><button type="submit">Sign out</button></form></div>
      </details>
    </div>
  );
}

/** The bell: the body swings, the clapper swings the other way, and two sound waves spread out while it rings. */
export function Bell() {
  return <svg className="ico bell" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="bl-w bl-w1" d="M3.2 9.500a9.500 9.500 0 0 1 2.400-5.200" /><path className="bl-w bl-w2" d="M20.800 9.500a9.500 9.500 0 0 0-2.400-5.200" />
    <g className="bl-body"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /></g>
    <path className="bl-clap" d="M10.300 21a1.940 1.940 0 0 0 3.400 0" />
  </svg>;
}
/** Rings the bell in the top bar (LivePayments calls this when a notification arrives). */
export function ringBell() {
  const b = document.querySelector<HTMLElement>('.bell-btn'); if (!b) return;
  b.classList.remove('ringing'); void b.offsetWidth; b.classList.add('ringing');
  setTimeout(() => b.classList.remove('ringing'), 2600);
}

/** Quick actions. Inside a project they act on that project. Elsewhere (Dashboard, WhatsApp, Approvals, Activity) each
 *  action first asks which project, and the export covers every project. */
function QuickActions({ projects, pid, role }: { projects: { id: string; name: string }[]; pid: string | null; role: string }) {
  const path = usePathname(), ref = useRef<HTMLDetailsElement>(null), [pick, setPick] = useState<string | null>(null);
  useEffect(() => { ref.current?.removeAttribute('open'); setPick(null); }, [path]);   // close after going somewhere
  const here = pid ? projects.find(p => p.id === pid) : null;
  // Sending on WhatsApp is the Accountant's work (25 Nov 2026); payments are entered by building managers and accountants.
  const mgr = role === 'Accountant', all: [string, string, (id: string) => string][] = [
    ['link', 'Send dues on WhatsApp', id => `/p/${id}?m=sendpick`],
    ['pay', 'Record a payment', id => `/p/${id}/apartments?f=owing`],
    ['ann', 'Send an announcement', id => `/p/${id}/send?mode=announce`],
    ['notice', 'Send a maintenance notice', id => `/p/${id}/send?mode=notice`]
  ];
  const acts = all.filter(([k]) => k === 'pay' ? role !== 'Admin' : mgr);
  return <details ref={ref} className="more qa" onToggle={e => { if (!(e.currentTarget as HTMLDetailsElement).open) setPick(null); }}>
    <summary className="btn primary"><Ic n="plus" s={16} /><span className="lbl">Quick actions</span></summary>
    <div className="menu menu-r qa-menu">
      {here ? <>
        <div className="qa-h">{here.name}</div>
        {acts.map(([k, l, href]) => <Go key={k} href={href(here.id)}>{l}</Go>)}
        <a href={`/api/export/payments?project=${here.id}&per=all`} className="menu-a">Export this project&apos;s payments (Excel)</a>
        <hr />
        <div className="qa-h">All projects</div>
      </> : <>
        <div className="qa-h">Choose a project</div>
        {acts.map(([k, l, href]) => projects.length === 1 ? <Go key={k} href={href(projects[0].id)}>{l}</Go> : <div key={k} className="qa-grp">
          <button type="button" className="qa-open" aria-expanded={pick === k} onClick={() => setPick(pick === k ? null : k)}>{l}<span aria-hidden="true">{pick === k ? '▾' : '›'}</span></button>
          {pick === k ? <div className="qa-sub">{projects.map(p => <Go key={p.id} href={href(p.id)}>{p.name}</Go>)}</div> : null}
        </div>)}
        <hr />
        <div className="qa-h">All projects</div>
      </>}
      <a href="/api/export/payments?per=all" className="menu-a">Export all payments (Excel)</a>
      <Go href="/whatsapp">WhatsApp log</Go>
      <Go href="/approvals">Approvals</Go>
    </div>
  </details>;
}

/** Light or Dark (Frost removed 7 Dec 2026). The choice is kept in a cookie (read before the page paints, so there is no flash). On phones
 *  only the current theme shows; tapping it moves to the next one. */
type Theme = 'light' | 'dark';
const THEMES: [Theme, string, React.ReactNode][] = [
  ['light', 'Light', <svg key="l" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" /></svg>],
  ['dark', 'Dark', <svg key="d" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" /></svg>],
];
export function ThemeSwitch() {
  const [t, setT] = useState<Theme>('light');
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )minawa-theme=(dark)/), cur = (m ? m[1] : 'light') as Theme;
    if (/(?:^|; )minawa-theme=frost/.test(document.cookie)) document.cookie = 'minawa-theme=light;path=/;max-age=31536000;samesite=lax';   // Frost was removed
    if (cur === 'light') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = cur;
    setT(cur);
  }, []);
  const pick = (k: Theme, e?: React.MouseEvent) => {
    const next = k === t ? THEMES[(THEMES.findIndex(x => x[0] === t) + 1) % THEMES.length][0] : k;
    setT(next);
    const h = document.documentElement;
    const apply = () => { if (next === 'light') delete h.dataset.theme; else h.dataset.theme = next; };
    const vt = (document as unknown as { startViewTransition?: (f: () => void) => { finished: Promise<void> } }).startViewTransition;
    if (vt && !('fast' in h.dataset) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const r = (e?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect();
      h.style.setProperty('--vt-x', `${r ? r.left + r.width / 2 : innerWidth - 300}px`); h.style.setProperty('--vt-y', `${r ? r.top + r.height / 2 : 50}px`);
      h.classList.add('vt-theme');
      vt.call(document, apply).finished.finally(() => h.classList.remove('vt-theme'));
    } else { h.classList.add('theme-swap'); setTimeout(() => h.classList.remove('theme-swap'), 450); apply(); }
    document.cookie = `minawa-theme=${next};path=/;max-age=31536000;samesite=lax`;
  };
  return <div className="thm" role="group" aria-label="Theme">
    {THEMES.map(([k, label, ic]) => <button key={k} type="button" className={`thm-b thm-${k}${t === k ? ' on' : ''}`} aria-pressed={t === k} title={`${label} theme`} aria-label={`${label} theme`} onClick={e => pick(k, e)}>{ic}<span>{label}</span></button>)}
  </div>;
}

/** Notification sound on or off, for this browser (the chime in LivePayments reads the same key). */
export function SoundToggle() {
  const [on, setOn] = useState(true);
  useEffect(() => { try { setOn(localStorage.getItem('minawa.sound') !== 'off'); } catch { /* private mode */ } }, []);
  const flip = () => { const v = !on; setOn(v); try { localStorage.setItem('minawa.sound', v ? 'on' : 'off'); } catch { /* private mode */ } };
  return <button type="button" className="menu-link" onClick={flip} aria-pressed={on}>Notification sound: {on ? 'on' : 'off'}</button>;
}

/** Fast mode (7 Dec 2026), for this browser: on by itself on slower computers until someone turns it on or off here. It stops looping animations
 *  and blurred glass (styles/minawa-fast.css); nothing else changes. Kept in a cookie read before the page paints. */
export function FastToggle() {
  const [mode, setMode] = useState<'auto' | 'on' | 'off'>('auto'), [active, setActive] = useState(false);
  useEffect(() => { const m = document.cookie.match(/(?:^|; )minawa-fast=(on|off)/); setMode(m ? m[1] as 'on' | 'off' : 'auto'); setActive('fast' in document.documentElement.dataset); }, []);
  const flip = () => {
    const on = !active, next = on ? 'on' : 'off', h = document.documentElement;   // a choice made here replaces the automatic one
    document.cookie = `minawa-fast=${next};path=/;max-age=31536000;samesite=lax`;
    if (on) h.dataset.fast = next; else delete h.dataset.fast;
    setMode(next); setActive(on);
  };
  return <button type="button" className="menu-link" onClick={flip} aria-pressed={active} title="Stops looping animations and blurred glass, for slower computers">
    Fast mode: {active ? 'on' : 'off'}{mode === 'auto' ? ' (automatic)' : ''}</button>;
}

/** The building manager's bell (26 Nov 2026): how many payment requests are waiting for him; it rings when a new one
 *  arrives (with the sound from LivePayments). Browsers only play sound after the page has been clicked once, so until
 *  then a "Turn on sound" button shows beside it; pressing it turns the sound on and plays it once to check. */
export function ManagerBell({ n }: { n: number }) {
  const prev = useRef<number | null>(null), [locked, setLocked] = useState(false), [on, setOn] = useState(true);
  useEffect(() => {
    let was = prev.current;
    if (was === null) { try { const v = sessionStorage.getItem('minawa.bell.mgr'); was = v === null ? n : +v; } catch { was = n; } }
    prev.current = n;
    try { sessionStorage.setItem('minawa.bell.mgr', String(n)); } catch { /* private mode */ }
    if (n > was) { const t = setTimeout(() => ringBell(), 400); return () => clearTimeout(t); }
  }, [n]);
  useEffect(() => {
    try { setOn(localStorage.getItem('minawa.sound') !== 'off'); } catch { /* private mode */ }
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    setLocked(!(ua && ua.hasBeenActive));
    const free = (e: Event) => { if ((e.target as Element | null)?.closest?.('.mgr-snd')) return; setLocked(false); };   // the sound button decides itself
    window.addEventListener('pointerdown', free); window.addEventListener('keydown', free);
    return () => { window.removeEventListener('pointerdown', free); window.removeEventListener('keydown', free); };
  }, []);
  const sound = () => {
    const v = locked ? true : !on; setOn(v); setLocked(false);
    try { localStorage.setItem('minawa.sound', v ? 'on' : 'off'); } catch { /* private mode */ }
    if (v) setTimeout(() => window.dispatchEvent(new Event('minawa:testsound')), 120);
  };
  return <div className="mgr-bellbox">
    <button type="button" className={'mgr-snd' + (locked ? ' locked' : on ? '' : ' off')} onClick={sound} aria-pressed={on && !locked}
      title={locked ? 'Turn on the notification sound' : on ? 'Notification sound on (press to turn off)' : 'Notification sound off (press to turn on)'}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4V5z" />{on && !locked ? <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></> : <path d="m16 9 5 6M21 9l-5 6" />}
      </svg><span>{locked ? 'Turn on sound' : on ? 'Sound on' : 'Sound off'}</span></button>
    <Go href="/" className={'icon-btn bell-btn' + (n ? ' has' : '')} title="Payment requests to collect" ariaLabel={`Payment requests${n ? `, ${n} waiting` : ''}`}><Bell />{n ? <span className="dot-n" key={n}>{n}</span> : null}</Go>
  </div>;
}
