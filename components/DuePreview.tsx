'use client';
// The schedule a customer will get (7 Dec 2026), worked out as the accountant picks the next due date and how often:
// each due date, the day its bill goes out (billLead days before) and the day of the late warning (warnAfter days after).
// Reads the date and plan fields of the Due date window (#du-d, #du-p). The server works out the real bills the same way.
import { useEffect, useState } from 'react';

const MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, sixmonthly: 6, annual: 12 };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(s + 'T00:00:00Z');
const addDays = (s: string, n: number) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
/** The same day n months later (the month's last day when it is shorter), like the billing engine. */
const addMonthsDay = (s: string, n: number) => {
  const y = +s.slice(0, 4), m = +s.slice(5, 7) - 1 + n, day = +s.slice(8), Y = y + Math.floor(m / 12), M = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate();
  return `${Y}-${String(M + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};
const fd = (s: string) => `${+s.slice(8)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;

export function DuePreview({ billLead, warnAfter, fromDay, today }: { billLead: number; warnAfter: number; fromDay: string; today: string }) {
  const [v, setV] = useState({ d: '', p: 'monthly' });
  useEffect(() => {
    const d = document.getElementById('du-d') as HTMLInputElement | null, p = document.getElementById('du-p') as HTMLSelectElement | null;
    const read = () => setV({ d: d?.value || '', p: p?.value || 'monthly' });
    read(); d?.addEventListener('input', read); d?.addEventListener('change', read); p?.addEventListener('change', read);
    return () => { d?.removeEventListener('input', read); d?.removeEventListener('change', read); p?.removeEventListener('change', read); };
  }, []);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.d)) return <div className="du-prev muted">Pick the next due date to see the schedule.</div>;
  const n = MONTHS[v.p] || 1, dues = [0, 1, 2].map(k => addMonthsDay(v.d, k * n)), start = addMonthsDay(v.d, -n);
  const first = fromDay < start ? fromDay : start, catchUp = v.d <= today;
  return <div className="du-prev">
    <div className="du-h">The schedule</div>
    <table className="du-tbl"><thead><tr><th>Due date</th><th>Bill goes out</th><th>Late warning</th><th>Covers</th></tr></thead><tbody>
      {dues.map((d, i) => { const from = i === 0 ? (fromDay > first ? fromDay : first) : addMonthsDay(v.d, (i - 1) * n);
        return <tr key={d}><td><b>{fd(d)}</b></td><td>{fd(d.slice(8) === '01' ? `${addMonthsDay(d, -1).slice(0, 7)}-15` : addDays(d, -billLead))}</td><td>{fd(addDays(d, warnAfter))}</td><td className="cell-sub">{from < d ? `${fd(from)} – ${fd(addDays(d, -1))}` : 'already billed'}</td></tr>; })}
    </tbody></table>
    <p className="cell-sub" style={{ margin: '8px 0 0' }}>Then every {n === 1 ? 'month' : n === 12 ? 'year' : `${n} months`} on the same day. {fromDay < start ? `The first bill also covers the days from ${fd(fromDay)} not billed yet, charged by the day. ` : ''}{catchUp ? 'This date has passed: its bill is made on the next daily run. ' : ''}Bills already made stay as they are.</p>
  </div>;
}
