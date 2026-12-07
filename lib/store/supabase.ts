// Supabase store (production). Uses the service role on the server only; the browser never writes.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import type { State, Project, LogEntry, Staff, Template, ProjectSettings, Company, WaLog, WaTake, WaUse, ImageRec } from '../types';
import { TEMPLATES, defaultSettings } from '../defaults';
import { TABLES, STATE_TABLES, KEY, toCol, fromCol, natSort, type TableName } from './tables';
import { snapshot, changes, rowsOf, normalizeState, DEFAULT_COMPANY, useOf, type Store, type LoadOpts, type LogQuery, type WaLogQuery } from './index';

const toRow = (o: Record<string, unknown>, cols?: readonly string[]) => {
  const r: Record<string, unknown> = {};
  for (const k of cols || Object.keys(o)) r[toCol(k)] = o[k] === undefined ? null : o[k];
  return r;
};
const fromRow = <T>(r: Record<string, unknown>): T => {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) o[fromCol(k)] = v;
  return o as T;
};

export class SupabaseStore implements Store {
  kind = 'supabase' as const;
  db: SupabaseClient;
  constructor() {
    this.db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  /** Every row of a table (or a project's rows). Supabase hands out at most 1,000 rows at a time. 7 Dec 2026: the pages
   *  come in key order (so none is skipped or repeated) and, for a big table, all at once instead of one after another. */
  private async all(table: string, filter?: [string, string]) {
    const key = (KEY as Record<string, string>)[table], col = key ? toCol(key) : null;
    const page = (from: number) => { let q = this.db.from(table).select('*').range(from, from + 999); if (filter) q = q.eq(filter[0], filter[1]); if (col) q = q.order(col); return q; };
    const got = async (from: number) => { const { data, error } = await page(from); if (error) throw new Error(`${table}: ${error.message}`); return data || []; };
    const out: Record<string, unknown>[] = await got(0);
    if (out.length < 1000) return out;
    let from = 1000;
    if (col) {   // count the rest, then fetch those pages together
      let q = this.db.from(table).select('*', { count: 'exact', head: true }); if (filter) q = q.eq(filter[0], filter[1]);
      const { count, error } = await q; if (error) throw new Error(`${table}: ${error.message}`);
      const starts: number[] = []; for (let f = 1000; f < (count || 0); f += 1000) starts.push(f);
      for (const rows of await Promise.all(starts.map(got))) out.push(...rows);
      from = 1000 + starts.length * 1000;
      if (out.length < from) return out;   // the last page wasn't full: that's everything
    }
    for (; ; from += 1000) { const rows = await got(from); out.push(...rows); if (rows.length < 1000) break; }   // rows added meanwhile (or no key to order by)
    return out;
  }
  private async upsert(table: string, rows: Record<string, unknown>[], onConflict: string) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await this.db.from(table).upsert(rows.slice(i, i + 500), { onConflict });
      if (error) throw new Error(`${table}: ${error.message}`);
    }
  }
  async listProjects() {
    const rows = await this.all('projects');
    return rows.sort((a, b) => (a.sort as number) - (b.sort as number)).map(r => { const p = fromRow<Project & { sort?: number }>(r); delete p.sort; return p; });
  }
  async saveProject(p: Project) {
    const { error } = await this.db.from('projects').upsert(toRow(p as unknown as Record<string, unknown>), { onConflict: 'id' });
    if (error) throw new Error(error.message);
    await this.bump();   // a building's details are part of what screens keep (7 Dec 2026)
  }
  /** 7 Dec 2026 (speed): what was last read of each building, kept in this server's memory with the data's revision
   *  (counters.__rev, which every save changes). A screen re-reads the building only when the revision has moved on, or
   *  after a minute in any case (for changes made straight in the database). Changes always read afresh (o.fresh). */
  private static mem = new Map<string, { rev: number; at: number; json: string }>();
  private async readBuilding(pid: string) {
    const [company, projRows, tplRows, setRows, ctrRows, ...tables] = await Promise.all([
      this.getCompany(),
      this.db.from('projects').select('*').eq('id', pid).then(r => r.data || []),
      this.all('templates'), this.db.from('project_settings').select('*').eq('project', pid).then(r => r.data || []), this.all('counters'),
      // approvals arrived with migration 0007: until it has run, there are none (instead of every page failing).
      ...STATE_TABLES.map(t => t === 'approvals' || t === 'requests' ? this.all(t, ['project', pid]).catch(() => []) : this.all(t, ['project', pid]))
    ]);
    return { company, projRows, tplRows, setRows, ctrRows, tables };
  }
  async loadState(pid: string, o: LoadOpts): Promise<State> {
    const rev = await this.revision().catch(() => 0), hit = SupabaseStore.mem.get(pid);
    let raw: Awaited<ReturnType<SupabaseStore['readBuilding']>>;
    if (!o.fresh && rev && hit && hit.rev === rev && Date.now() - hit.at < 60_000) raw = JSON.parse(hit.json);
    else {
      raw = await this.readBuilding(pid);   // the revision was read first: a save made meanwhile moves it on, so this copy isn't reused after it
      if (rev && raw.projRows.length) SupabaseStore.mem.set(pid, { rev, at: Date.now(), json: JSON.stringify(raw) });
    }
    const { company, projRows, tplRows, setRows, ctrRows, tables } = raw;
    if (!projRows.length) throw new Error(`Unknown project ${pid}`);
    const proj = fromRow<Project & { sort?: number }>(projRows[0]); delete proj.sort;
    const templates: Record<string, Template> = JSON.parse(JSON.stringify(TEMPLATES));
    for (const r of tplRows) { const t = fromRow<Template>(r); templates[t.key] = t; }
    const set = defaultSettings(pid, setRows[0] ? fromRow<ProjectSettings>(setRows[0]) : null);
    const s = {
      project: pid, proj, today: o.today, goLive: proj.goLive || o.today, by: o.by || 'System', role: o.role || 'admin', templates, settings: set,
      log: [], seq: Object.fromEntries(ctrRows.map(r => [r.k as string, Number(r.n)]))
    } as unknown as State;
    STATE_TABLES.forEach((t, i) => { (s as unknown as Record<string, unknown>)[t] = natSort((tables[i] as Record<string, unknown>[]).map(r => fromRow(r))); });
    s.company = company;
    normalizeState(s);
    snapshot(s);
    return s;
  }
  async saveState(s: State) {
    const ch = changes(s);
    // Parents before children (owners before bills, entries, …) for the foreign keys.
    for (const t of STATE_TABLES) {
      const rows = ch.rows[t]; if (!rows) continue;
      await this.upsert(t, rows.map(r => toRow(r as Record<string, unknown>, TABLES[t])), toCol(KEY[t]));
    }
    if (ch.tpl) await this.saveTemplates(s.templates);
    if (ch.set) await this.saveSettings(s.settings);
    if (ch.seq.length) await this.upsert('counters', ch.seq.map(([k, n]) => ({ k, n })), 'k');
    if (s.log.length) { await this.appendLog(s.log); s.log = []; }
    snapshot(s);
    await this.bump();
  }
  /** Marks that something changed, so every open screen refreshes on its next check. */
  private async bump() { SupabaseStore.mem.clear(); try { await this.db.from('counters').upsert([{ k: '__rev', n: Date.now() }], { onConflict: 'k' }); } catch { /* only a hint for open screens */ } }
  async ping() { const { error } = await this.db.from('counters').select('k').limit(1); if (error) throw new Error(error.message); }
  async revision() { const { data } = await this.db.from('counters').select('n').eq('k', '__rev').limit(1); return Number(data?.[0]?.n || 0); }
  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const holder = randomUUID();
    for (let i = 0; ; i++) {
      const { data, error } = await this.db.rpc('acquire_lock', { p_name: 'engine', p_holder: holder, p_ttl: 120 });
      if (error) throw new Error(error.message);
      if (data) break;
      if (i > 60) throw new Error('The system is busy. Try again in a minute.');
      await new Promise(r => setTimeout(r, 500));
    }
    try { return await fn(); } finally { await this.db.rpc('release_lock', { p_name: 'engine', p_holder: holder }); }
  }
  async getLog(o: LogQuery) {
    let q = this.db.from('activity_log').select('*').order('n', { ascending: false }).limit(o.limit || 250);
    if (o.project) q = q.eq('project', o.project);
    if (o.kinds) q = q.in('kind', o.kinds);
    if (o.staffIds) q = o.staffIds.length ? q.in('staff_id', o.staffIds) : q.eq('id', '__none__');
    else if (o.staffOnly) q = q.not('staff_id', 'is', null);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []).map(r => { const e = fromRow<LogEntry & { createdAt?: string; n?: number }>(r); delete e.createdAt; delete e.n; return e; });
  }
  async appendLog(entries: LogEntry[]) { if (entries.length) await this.upsert('activity_log', entries.map(e => toRow(e as unknown as Record<string, unknown>)), 'id'); }
  async addWaLog(e: WaLog) { await this.upsert('whatsapp_log', [toRow(e as unknown as Record<string, unknown>)], 'id'); }
  async getWaLog(o: WaLogQuery) {
    let q = this.db.from('whatsapp_log').select('*').order('n', { ascending: false }).limit(o.limit || 300);
    if (o.project) q = q.eq('project', o.project);
    if (o.ownerId) q = q.eq('owner_id', o.ownerId);
    if (o.answer) q = q.eq('answer', o.answer);
    if (o.since) q = q.gte('d', o.since);
    if (o.staffIds) q = o.staffIds.length ? q.in('staff_id', o.staffIds) : q.eq('id', '__none__');
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []).map(r => { const e = fromRow<WaLog & { n?: number }>(r); delete e.n; return e as WaLog; });
  }
  async listStaff() { return (await this.all('staff')).map(r => { const s = fromRow<Staff & { createdAt?: string }>(r); delete s.createdAt; return s; }); }
  async saveStaff(st: Staff) { await this.upsert('staff', [toRow(st as unknown as Record<string, unknown>)], 'id'); await this.bump(); }
  async replaceProjectData(pid: string, s: State) {
    for (const t of [...STATE_TABLES].reverse()) { if (t === 'owners' || t === 'rates') continue; const { error } = await this.db.from(t).delete().eq('project', pid); if (error) throw new Error(`${t}: ${error.message}`); }
    await this.db.from('links').delete().eq('project', pid);   // old payment links (no longer used) still point at owners
    { const { error } = await this.db.from('owners').delete().eq('project', pid); if (error) throw new Error(error.message); }
    { const { error } = await this.db.from('rates').delete().eq('project', pid); if (error) throw new Error(error.message); }
    for (const t of STATE_TABLES) {
      const rows = rowsOf(s, t) as Record<string, unknown>[];
      if (rows.length) await this.upsert(t, rows.map(r => toRow(r, TABLES[t])), toCol(KEY[t]));
    }
    await this.saveSettings(s.settings);
    await this.saveTemplates(s.templates);
    if (Object.keys(s.seq).length) {
      const cur = await this.all('counters'), m = new Map(cur.map(r => [r.k as string, Number(r.n)]));
      await this.upsert('counters', Object.entries(s.seq).map(([k, n]) => ({ k, n: Math.max(n, m.get(k) || 0) })), 'k');
    }
    if (s.log.length) { await this.appendLog(s.log); s.log = []; }
    await this.bump();
  }
  async saveTemplates(t: Record<string, Template>) { await this.upsert('templates', Object.values(t).map(x => toRow(x as unknown as Record<string, unknown>)), 'key'); await this.bump(); }
  async saveSettings(st: ProjectSettings) { await this.upsert('project_settings', [toRow(st as unknown as Record<string, unknown>)], 'project'); await this.bump(); }
  async throttle(name: string, seconds: number) {
    const { data, error } = await this.db.rpc('acquire_lock', { p_name: name, p_holder: randomUUID(), p_ttl: seconds });
    if (error) throw new Error(error.message);
    return !!data;   // not released: the lock expiring is the throttle
  }
  async claim(name: string, holder: string, seconds: number) {
    const { data, error } = await this.db.rpc('acquire_lock', { p_name: name, p_holder: holder, p_ttl: seconds });
    if (error) throw new Error(error.message);
    if (data) return null;
    const { data: row } = await this.db.from('locks').select('holder').eq('name', name).limit(1);
    return String(row?.[0]?.holder || 'someone');
  }
  async release(name: string, holder: string) { await this.db.rpc('release_lock', { p_name: name, p_holder: holder }); }
  async paymentsSince(project: string, since: string) {
    const { data, error } = await this.db.from('payments').select('id,d,t').eq('project', project).gte('d', since).is('reversed', null).limit(1000);
    if (error) throw new Error(error.message);
    return (data || []).map(r => ({ id: String(r.id), d: String(r.d), t: String(r.t) }));
  }
  async waTake(i: { number: string; limit: number; to: string; staffId: string; staffName: string; project: string; ownerId: string }): Promise<WaTake> {
    const { data, error } = await this.db.rpc('wa_take', { p_number: i.number, p_limit: i.limit, p_to: i.to, p_staff_id: i.staffId, p_staff_name: i.staffName, p_project: i.project, p_owner: i.ownerId });
    if (error) throw new Error(error.message);
    const r = (data || {}) as { ok?: boolean; repeat?: boolean; used?: number; limit?: number; next_free?: string | null };
    return { ok: !!r.ok, repeat: !!r.repeat, used: Number(r.used || 0), limit: Number(r.limit || i.limit), nextFree: r.next_free || null };
  }
  async waUsage(nums: { number: string; limit: number }[]): Promise<WaUse[]> {
    const list = [...new Set(nums.map(n => n.number))];
    if (!list.length) return [];
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const [o, x] = await Promise.all([
      this.db.from('wa_opens').select('number,to_phone,at').in('number', list).gt('at', since).limit(20000),
      this.db.from('wa_extras').select('number,amount').in('number', list).gt('at', since).limit(1000)]);
    if (o.error) throw new Error(o.error.message); if (x.error) throw new Error(x.error.message);
    return useOf(nums, (o.data || []) as { number: string; to_phone: string; at: string }[], (x.data || []) as { number: string; amount: number }[]);
  }
  async waExtra(i: { number: string; amount: number; reason: string; byId: string; byName: string }) {
    const { error } = await this.db.from('wa_extras').insert({ number: i.number, amount: i.amount, reason: i.reason, by_id: i.byId, by_name: i.byName });
    if (error) throw new Error(error.message);
    await this.bump();
  }
  async saveImage(r: ImageRec) { const { error } = await this.db.from('images').insert(toRow(r as unknown as Record<string, unknown>)); if (error) throw new Error(error.message); }
  async getImage(id: string) { const { data, error } = await this.db.from('images').select('*').eq('id', id).limit(1); if (error) throw new Error(error.message); return data?.[0] ? fromRow<ImageRec>(data[0]) : null; }
  async linkImage(id: string, refId: string) { const { error } = await this.db.from('images').update({ ref_id: refId }).eq('id', id); if (error) throw new Error(error.message); }
  async getCompany() { const { data } = await this.db.from('company').select('*').eq('id', 1).limit(1); const r = data?.[0]; if (!r) return { ...DEFAULT_COMPANY }; const c = fromRow<Company & { id?: number }>(r); delete c.id; return { ...DEFAULT_COMPANY, ...c }; }
  async saveCompany(c: Company) { await this.upsert('company', [{ id: 1, ...toRow(c as unknown as Record<string, unknown>) }], 'id'); await this.bump(); }
}
// Keep TableName referenced for editors.
export type { TableName };
