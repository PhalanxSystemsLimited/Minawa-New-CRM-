// PDFs of bills, receipts, statements and clearance certificates, in the same look as the on-screen documents.
import path from 'node:path';
import fs from 'node:fs';
import React from 'react';
// Loaded on first use with import(), so command-line scripts (tsx) can load it too.
type RPDF = typeof import('@react-pdf/renderer');
let R: RPDF | null = null;
import type { DocData } from './docdata';

const pub = (...p: string[]) => path.join(process.cwd(), 'public', ...p);
let fonts = false;
// The brand fonts ship with the app (public/fonts, also bundled with the server via next.config.mjs). If they are
// ever missing on the server, the PDF still comes out, in the built-in Helvetica, instead of failing.
const haveFonts = () => ['inter-latin-400-normal.woff', 'inter-latin-600-normal.woff', 'inter-latin-700-normal.woff', 'space-grotesk-latin-500-normal.woff', 'space-grotesk-latin-700-normal.woff'].every(f => fs.existsSync(pub('fonts', f)));
function registerFonts(Font: RPDF['Font']) {
  if (fonts) return; fonts = true;
  if (!haveFonts()) { Font.registerHyphenationCallback(w => [w]); return; }
  Font.register({ family: 'Inter', fonts: [
    { src: pub('fonts', 'inter-latin-400-normal.woff'), fontWeight: 400 },
    { src: pub('fonts', 'inter-latin-600-normal.woff'), fontWeight: 600 },
    { src: pub('fonts', 'inter-latin-700-normal.woff'), fontWeight: 700 }] });
  Font.register({ family: 'Space Grotesk', fonts: [
    { src: pub('fonts', 'space-grotesk-latin-500-normal.woff'), fontWeight: 500 },
    { src: pub('fonts', 'space-grotesk-latin-700-normal.woff'), fontWeight: 700 }] });
  Font.registerHyphenationCallback(w => [w]);
}

// 7 Dec 2026: Minawa Construction's documents, redesigned: an accent strip and a letterhead (the building mark and the
// company name), the document's type and number on the right, details in a soft panel, tables with a shaded heading and
// a highlighted total, and a footer on every page (company line, page x of y).
const INK = '#14181C', ACCENT = '#B4552B', ACCENT_SOFT = '#FBF1EB', LINE = '#E4DFD6', MUTED = '#62696E', STONE = '#F6F4EF', GREEN = '#2F6B3F';
const TITLES: Record<DocData['kind'], string> = { bill: 'Maintenance bill', receipt: 'Payment receipt', statement: 'Bill voucher', clearance: 'Clearance certificate',
  history: 'Payment history', apthistory: 'Apartment history', account: 'Statement of account', closing: 'Closing statement' };
/** Swaps in Helvetica when the brand fonts aren't on the server. */
function withFonts<T extends Record<string, Record<string, unknown>>>(st: T): T {
  if (haveFonts()) return st;
  const out: Record<string, Record<string, unknown>> = { ...st };
  for (const k of Object.keys(out)) if (out[k].fontFamily) out[k] = { ...out[k], fontFamily: 'Helvetica' };
  return out as T;
}
const styles = () => withFonts({
  page: { paddingTop: 30, paddingHorizontal: 40, paddingBottom: 62, fontFamily: 'Inter', fontSize: 9.5, color: '#262D33' },   // (no lineHeight here: it stops the page-number footer from drawing)
  strip: { position: 'absolute', top: 0, left: 0, right: 0, height: 5, backgroundColor: ACCENT },
  doc: { display: 'flex', flexDirection: 'column', gap: 11 },
  // letterhead
  dh: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: LINE },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 40, height: 40, borderRadius: 6 },
  brand: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 15, color: INK, letterSpacing: 1.6 },
  brandSub: { color: MUTED, fontSize: 8, marginTop: 2, letterSpacing: 0.3 },
  docType: { fontSize: 7.5, fontWeight: 700, color: ACCENT, letterSpacing: 1.6, textTransform: 'uppercase', textAlign: 'right' },
  ref: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 14, color: INK, textAlign: 'right', marginTop: 3 },
  sub: { color: MUTED, fontSize: 8, marginTop: 2, textAlign: 'right' },
  // details panel
  kv: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 9, backgroundColor: STONE, borderRadius: 6, paddingVertical: 11, paddingHorizontal: 13 },
  kvItem: { width: '50%', paddingRight: 12 },
  kvLabel: { color: MUTED, fontSize: 6.8, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.9, marginBottom: 2 },
  kvVal: { fontSize: 9.5, fontWeight: 600, color: INK },
  // tables
  table: {},
  th: { flexDirection: 'row', backgroundColor: STONE, borderRadius: 4, paddingVertical: 5.5, paddingHorizontal: 8 },
  thText: { color: MUTED, fontSize: 7, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.9 },
  tr: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: LINE, paddingVertical: 6, paddingHorizontal: 8 },
  trBold: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: LINE, paddingVertical: 6, paddingHorizontal: 8, backgroundColor: '#FBFAF7' },
  tot: { flexDirection: 'row', backgroundColor: INK, borderRadius: 4, paddingVertical: 7, paddingHorizontal: 8, marginTop: 4 },
  totText: { color: '#FFFFFF', fontWeight: 700, fontSize: 10 },
  c1: { flexGrow: 1, flexShrink: 1, paddingRight: 8 }, c2: { width: 120, textAlign: 'right' },
  rowSub: { color: MUTED, fontSize: 7.8, marginTop: 1 },
  gridTitle: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 10.5, color: INK, marginBottom: 5, marginTop: 2 },
  // notices
  fine: { backgroundColor: '#FFF6E5', borderRadius: 6, borderLeftWidth: 3, borderLeftColor: '#D98A1C', paddingVertical: 8, paddingHorizontal: 10, color: '#6B4200', fontSize: 8.8, lineHeight: 1.4 },
  pay: { borderRadius: 6, borderWidth: 1, borderColor: LINE, borderLeftWidth: 3, borderLeftColor: ACCENT, paddingVertical: 9, paddingHorizontal: 11, gap: 3 },
  payH: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 10, color: INK, marginBottom: 2 },
  payRow: { flexDirection: 'row', gap: 6 },
  payN: { width: 12, height: 12, borderRadius: 6, backgroundColor: ACCENT_SOFT, color: ACCENT, fontSize: 7, fontWeight: 700, textAlign: 'center', paddingTop: 1.5 },
  // receipt band
  stamp: { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 8, backgroundColor: '#EEF6F0', borderWidth: 1, borderColor: '#CDE3D3', paddingVertical: 12, paddingHorizontal: 14 },
  stampSp: { backgroundColor: '#EEF6F0', borderColor: '#CDE3D3' },
  rsIc: { width: 26, height: 26, borderRadius: 13, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  rsTitle: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 12, color: '#1F4A2B' },
  rsText: { color: '#41604A', fontSize: 8.5, marginTop: 2 },
  rsAmtL: { fontSize: 6.8, fontWeight: 700, color: '#41604A', letterSpacing: 0.9, textTransform: 'uppercase', textAlign: 'right' },
  rsAmt: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 18, color: '#1F4A2B', textAlign: 'right' },
  // certificate
  certBox: { borderWidth: 1.5, borderColor: INK, borderRadius: 4, padding: 3 },
  certIn: { borderWidth: 0.75, borderColor: ACCENT, borderRadius: 2, paddingVertical: 18, paddingHorizontal: 16, alignItems: 'center', gap: 10 },
  cert: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 17, letterSpacing: 2.2, color: INK, textAlign: 'center' },
  certRule: { width: 60, height: 2, backgroundColor: ACCENT },
  certP: { fontSize: 10.5, textAlign: 'center', lineHeight: 1.55, color: '#2B3237' },
  signs: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 34 },
  sign: { width: 190, borderTopWidth: 1, borderTopColor: INK, paddingTop: 4, fontSize: 8, color: MUTED },
  foot: { color: MUTED, fontSize: 8.3, lineHeight: 1.4 },
  // bill voucher strip
  vch: { flexDirection: 'row', gap: 10 },
  vchB: { flexGrow: 1, flexBasis: 0, borderWidth: 1, borderColor: LINE, borderRadius: 8, paddingVertical: 11, paddingHorizontal: 13 },
  vchIn: { backgroundColor: INK, borderColor: INK },
  vchL: { color: MUTED, fontSize: 7, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.9 },
  vchV: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 19, color: INK, marginTop: 3 },
  vchS: { color: MUTED, fontSize: 8, marginTop: 2 },
  // office copy
  cut: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  cutLine: { flexGrow: 1, borderTopWidth: 1, borderTopColor: '#A3A8AB', borderStyle: 'dashed' },
  cutText: { color: '#8A9094', fontSize: 7, letterSpacing: 0.8, textTransform: 'uppercase' },
  cf: { borderWidth: 1, borderColor: LINE, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 13 },
  cfH: { fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 9.5, color: INK, marginBottom: 7 },
  cfLine: { borderBottomWidth: 1, borderBottomColor: '#9AA0A3', height: 14, width: 130 },
  // page footer
  pf: { position: 'absolute', left: 40, right: 40, bottom: 22, borderTopWidth: 0.75, borderTopColor: LINE, paddingTop: 6, flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  pfL: { color: '#80878B', fontSize: 7, flexShrink: 1 },
  pfR: { color: '#80878B', fontSize: 7, textAlign: 'right' }
});

function Doc({ d }: { d: DocData }) {
  const { Document } = R!;
  return <Document title={d.filename.replace(/\.pdf$/, '')} author={d.brand || BRAND}><DocPage d={d} /></Document>;
}
/** Several documents in one PDF (printed vouchers, 20 Nov 2026): each starts on its own page. */
function Docs({ list, title }: { list: DocData[]; title: string }) {
  const { Document } = R!;
  return <Document title={title} author={list[0]?.brand || BRAND}>{list.map((d, i) => <DocPage key={i} d={d} />)}</Document>;
}
const BRAND = 'Minawa Construction';
function DocPage({ d }: { d: DocData }) {
  const { Page, Text, View, Image, Svg, Path } = R!;
  const st = styles() as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const mark = fs.existsSync(pub('assets', 'minawa-mark.png')) ? pub('assets', 'minawa-mark.png') : null;
  const brand = d.brand || BRAND, where = d.project ? `Maintenance Department · ${d.project}` : 'Maintenance Department';
  const kvBox = (rows: [string, string][]) => <View style={st.kv}>{rows.map(([k, v]) => <View key={k} style={st.kvItem}><Text style={st.kvLabel}>{k}</Text><Text style={st.kvVal}>{v}</Text></View>)}</View>;
  return (
      <Page size="A4" orientation={d.grids?.length ? 'landscape' : 'portrait'} style={st.page}>
        <View style={st.strip} fixed />
        <View style={st.doc}>
          <View style={st.dh}>
            <View style={st.brandRow}>
              {/* eslint-disable-next-line jsx-a11y/alt-text */}{mark ? <Image src={mark} style={st.mark} /> : null}
              <View><Text style={st.brand}>{brand.toUpperCase()}</Text><Text style={st.brandSub}>{where}</Text></View>
            </View>
            <View><Text style={st.docType}>{TITLES[d.kind] || 'Document'}</Text><Text style={st.ref}>{d.refNo}</Text><Text style={st.sub}>{d.refSub}</Text></View>
          </View>
          {d.stamp ? <View style={d.stamp.sp ? [st.stamp, st.stampSp] : st.stamp}>
            <View style={st.rsIc}><Svg width={13} height={13} viewBox="0 0 24 24"><Path d="M5 12.5l4.2 4.2L19 7" stroke="#fff" strokeWidth={3.2} fill="none" /></Svg></View>
            <View style={{ flexShrink: 1 }}><Text style={st.rsTitle}>{d.stamp.title}</Text><Text style={st.rsText}>{d.stamp.text}</Text></View>
            <View style={{ marginLeft: 'auto' }}><Text style={st.rsAmtL}>Amount received</Text><Text style={st.rsAmt}>{d.stamp.amount}</Text></View>
          </View> : null}
          {d.certificate ? <View style={st.certBox}><View style={st.certIn}>
            <Text style={st.cert}>{d.certificate}</Text><View style={st.certRule} />
            {(d.paras || []).map((p, i) => <Text key={i} style={st.certP}>{p}</Text>)}
          </View></View> : null}
          {d.voucher ? <View style={st.vch}>
            <View style={[st.vchB, st.vchIn]}><Text style={[st.vchL, { color: '#C9CED1' }]}>Payable by {d.voucher.due}</Text><Text style={[st.vchV, { color: '#FFFFFF' }]}>{d.voucher.within}</Text><Text style={[st.vchS, { color: '#C9CED1' }]}>Voucher {d.voucher.no}</Text></View>
            <View style={st.vchB}><Text style={st.vchL}>After the due date</Text>{d.voucher.after ? <Text style={st.vchV}>{d.voucher.after}</Text> : null}<Text style={st.vchS}>{d.voucher.afterNote}</Text></View>
          </View> : null}
          {d.certificate ? null : (d.paras || []).map((p, i) => <Text key={i}>{p}</Text>)}
          {d.kv.length ? kvBox(d.kv) : null}
          {d.tables.map((t, i) => (
            <View key={i} style={st.table}>
              {t.head ? <View style={st.th}><Text style={[st.thText, st.c1]}>{t.head[0]}</Text><Text style={[st.thText, st.c2]}>{t.head[1]}</Text></View> : null}
              {t.rows.map((r, j) => r.tot
                ? <View key={j} style={st.tot} wrap={false}><View style={st.c1}><Text style={st.totText}>{r.label}</Text></View><Text style={[st.c2, st.totText]}>{r.amount}</Text></View>
                : <View key={j} style={r.bold ? st.trBold : st.tr} wrap={false}>
                  <View style={st.c1}><Text style={r.bold ? { fontWeight: 700, color: INK } : {}}>{r.label}</Text>{r.sub ? <Text style={st.rowSub}>{r.sub}</Text> : null}</View>
                  <Text style={[st.c2, r.bold ? { fontWeight: 700, color: INK } : {}]}>{r.amount}</Text>
                </View>)}
            </View>))}
          {(d.grids || []).map((g, i) => (
            <View key={'g' + i} style={st.table}>
              <Text style={st.gridTitle}>{g.title}</Text>
              <View style={st.th} fixed={false}>{g.cols.map((c, k) => <Text key={k} style={[st.thText, { letterSpacing: 0.3, flexGrow: g.widths?.[k] ?? 1, flexBasis: 0, textAlign: g.right?.includes(k) ? 'right' : 'left', paddingRight: 4 }]}>{c}</Text>)}</View>
              {g.rows.length ? g.rows.map((r, j) => { const total = j === g.rows.length - 1 && g.total;
                return <View key={j} style={[st.tr, j % 2 ? { backgroundColor: '#FBFAF7' } : {}, total ? { backgroundColor: STONE, borderBottomWidth: 0, borderTopWidth: 1, borderTopColor: INK } : {}]} wrap={false}>
                  {r.map((c, k) => <Text key={k} style={{ flexGrow: g.widths?.[k] ?? 1, flexBasis: 0, fontSize: 7.8, textAlign: g.right?.includes(k) ? 'right' : 'left', paddingRight: 4, fontWeight: total ? 700 : 400, color: total ? INK : '#262D33' }}>{c}</Text>)}
                </View>; }) : <Text style={[st.rowSub, { paddingHorizontal: 8, paddingTop: 5 }]}>{g.empty || 'None'}</Text>}
            </View>))}
          {(d.photos || []).filter(p => p.src).map(p => <View key={p.id} wrap={false} style={{ marginTop: 2 }}>
            <Text style={st.gridTitle}>{p.title}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}<Image src={p.src!} style={{ maxHeight: 230, maxWidth: 320, objectFit: 'contain', borderWidth: 1, borderColor: LINE, borderRadius: 4 }} />
          </View>)}
          {d.howToPay ? <View style={st.pay} wrap={false}><Text style={st.payH}>How to pay</Text>{d.howToPay.map((h, i) => <View key={i} style={st.payRow}><Text style={st.payN}>{i + 1}</Text><Text style={{ flexShrink: 1, fontSize: 8.8, lineHeight: 1.4 }}>{h}</Text></View>)}</View> : null}
          {d.fine ? <Text style={st.fine}>{d.fine}</Text> : null}
          {d.foot ? <Text style={st.foot}>{d.foot}</Text> : null}
          {d.kind === 'clearance' ? <View style={st.signs}><Text style={st.sign}>Authorised signature</Text><Text style={st.sign}>Company stamp</Text></View> : null}
          {d.counterfoil ? <View wrap={false}>
            <View style={st.cut}><View style={st.cutLine} /><Text style={st.cutText}>Cut here</Text><View style={st.cutLine} /></View>
            <View style={[st.cf, { marginTop: 6 }]}><Text style={st.cfH}>Office copy · kept by the building manager</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 7 }}>{d.counterfoil.map(([k, v]) => <View key={k} style={[st.kvItem, { width: '33.3%' }]}><Text style={st.kvLabel}>{k}</Text>{v ? <Text style={st.kvVal}>{v}</Text> : <View style={st.cfLine} />}</View>)}</View></View>
          </View> : null}
        </View>
        <View style={st.pf} fixed>
          <Text style={st.pfL}>{d.org || brand} · Computer-generated document</Text>
          <Text style={st.pfR} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
  );
}

export async function renderPdf(d: DocData): Promise<Buffer> {
  if (!R) R = await import('@react-pdf/renderer');
  registerFonts(R.Font);
  return R.renderToBuffer(<Doc d={d} />);
}

export async function renderPdfMany(list: DocData[], title: string): Promise<Buffer> {
  if (!R) R = await import('@react-pdf/renderer');
  registerFonts(R.Font);
  return R.renderToBuffer(<Docs list={list} title={title} />);
}
