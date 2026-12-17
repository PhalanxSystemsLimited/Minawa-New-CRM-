'use client';
// The discount form's fields (17 Dec 2026): the value box follows the type. "Percentage" asks for a percent (1 to 100),
// "Fixed amount" asks for rupees off each bill (up to the bill), "No discount" asks for nothing. A line underneath
// shows what one bill comes to with it, so a wrong figure is seen before it is sent. It also says that a discount works
// on bills still to come, not on what is owed already (that is an Adjustment › Credit).
import { useState } from 'react';

const rs = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US');

export function DiscountFields({ kind, value, until, fee, months, today, from, nextLabel, owes }: { kind: string; value: number; until: string; fee: number; months: number; today: string; from: string; nextLabel: string; owes: number }) {
  const [k, setK] = useState(kind === 'fixed' || kind === 'none' ? kind : 'pct');
  const [v, setV] = useState(value ? String(value) : '');
  const bill = fee * months, n = Math.max(0, Math.round(+v || 0));
  const off = k === 'pct' ? Math.round(bill * Math.min(n, 100) / 100) : k === 'fixed' ? Math.min(n, bill) : 0;
  const what = months === 1 ? 'monthly bill' : `bill (${months} months)`;
  const bad = k === 'pct' ? (n > 100 ? 'A percentage can be at most 100.' : '') : k === 'fixed' && bill > 0 && n > bill ? `That is more than the whole ${what} of ${rs(bill)}.` : '';
  return <>
    <div className="form-row"><label htmlFor="dc-k">Type</label>
      <select id="dc-k" name="kind" value={k} onChange={e => { setK(e.target.value); setV(''); }}>
        <option value="pct">Percentage of the monthly fee</option><option value="fixed">Fixed amount off each bill</option><option value="none">No discount</option>
      </select></div>
    {k === 'none' ? <input type="hidden" name="value" value="0" /> : <>
      <div className="form-row"><label htmlFor="dc-v">{k === 'pct' ? 'Discount (%)' : 'Amount off each bill (Rs)'}</label>
        <div className="dc-val">
          {k === 'fixed' ? <span className="dc-unit">Rs</span> : null}
          <input id="dc-v" name="value" type="number" required min="1" max={k === 'pct' ? 100 : bill || undefined} step="1" inputMode="numeric" value={v}
            placeholder={k === 'pct' ? 'e.g. 10' : 'e.g. 2000'} onChange={e => setV(e.target.value)} aria-invalid={!!bad} />
          {k === 'pct' ? <span className="dc-unit">%</span> : null}
        </div>
        {bad ? <p className="dc-bad">{bad}</p>
          : bill > 0 && n > 0 ? <p className="cell-sub dc-sum">{k === 'pct' ? `${n}% of the ${rs(fee)} monthly fee` : `${rs(off)} off each ${what}`}: the {what} of {rs(bill)} becomes <b>{rs(bill - off)}</b>.</p>
          : <p className="cell-sub dc-sum">{k === 'pct' ? `Enter the percent only, e.g. 10 for 10% (the monthly fee is ${rs(fee)}).` : `Enter the rupees taken off each ${what} (${rs(bill)}).`}</p>}
      </div>
      <div className="form-row"><label htmlFor="dc-u">Ends on (optional)</label><input id="dc-u" name="until" type="date" min={from > today ? from : today} defaultValue={until && until >= from ? until : ''} />
        <p className="cell-sub dc-sum">Leave empty to keep it until it is changed. An end date before {nextLabel} would mean it is never used.</p></div>
    </>}
    <div className="callout dc-what"><div>A discount comes off the <b>monthly bills from the {nextLabel} bill</b>.{owes > 0 ? <> It does not lower the <b>{rs(owes)}</b> owed now (old dues). To take something off that, use <a href="?m=adjust">Adjustment › Credit or waiver</a>.</> : null}</div></div>
  </>;
}
