// 研究名單個股資料更新：依目前資料源的能力逐項取得日成交與還原股價、法人買賣超、營收、估值；
// 取不到的項目保留舊資料並記錄原因；同一天已成功的項目不重抓（可停止後續傳）。
import { data } from './providers/index.mjs';
import { minusDays } from './engine.mjs';
import { t } from './i18n.mjs';

// 各項資料回溯的日曆天數
export const LOOKBACK = { price: 400, adjusted: 400, institutions: 130, revenue: 580, valuation: 30 };

// 依資料源能力組成要抓的項目：{ keys, label, fetch(id, from, to) → rows 或 { key: rows } }
export function defaultSources(opts = {}) {
  const src = [];
  // session：首選資料源尚未收錄最近交易日時，data.daily 會改用其他支援日 K 的資料源
  if (data.has('daily')) src.push({ keys: ['price', 'adjusted'], label: 'daily', provider: data.pick('daily')?.id, fetch: (id, from, to, session) => data.daily(id, from, to, { ...opts, session }) });
  if (data.has('institutional') && data.pick('institutional')?.caps.institutional !== 'bulk') src.push({ keys: ['institutions'], label: 'institutional', provider: data.pick('institutional')?.id, fetch: (id, from, to) => data.institutional(id, from, to, opts) });
  if (data.has('revenue')) src.push({ keys: ['revenue'], label: 'revenue', provider: data.pick('revenue')?.id, fetch: (id, from, to) => data.revenue(id, from, to, opts) });
  if (data.has('valuation')) src.push({ keys: ['valuation'], label: 'valuation', provider: data.pick('valuation')?.id, fetch: (id, from, to) => data.valuation(id, from, to, opts) });
  return src;
}

// session（選用）：cutoff 當天或之前最近的交易日。日 K 最後一天早於 session 時（資料源尚未收錄），不記為「今天已成功」，下次更新再重抓。
export async function fetchStock(id, previous = {}, { cutoff, session = null, signal, onDataset = () => { }, sources = defaultSources({ signal }) } = {}) {
  const raw = { ...previous, errors: { ...(previous.errors || {}) }, checked: { ...(previous.checked || {}) }, checkedBy: { ...(previous.checkedBy || {}) } };
  for (const s of sources) {
    // 同一天已成功、且仍是同一個資料源取得的項目不重抓（換了資料源時重抓一次）
    const by = s.provider ?? null;
    // 日 K 已標記「今天成功」但最後一天仍早於 session（例如資料源當時尚未收錄就被標記）時照樣重抓，不讓日期卡住
    // （2026-11-17 美股：checked 為 11-16、日 K 停在 11-13，整天更新都略過）
    const lastOf = k => (raw[k] || []).reduce((m, r) => (r?.date > m ? r.date : m), '');
    const stuck = session && s.keys.some(k => (k === 'price' || k === 'adjusted') && lastOf(k) < session);
    if (!stuck && s.keys.every(k => raw.checked[k] === cutoff && (!by || raw.checkedBy[k] === by))) continue;
    onDataset(s.label);
    const from = minusDays(cutoff, Math.max(...s.keys.map(k => LOOKBACK[k] || 400)));
    try {
      const got = await s.fetch(id, from, cutoff, session);
      const byKey = Array.isArray(got) ? { [s.keys[0]]: got } : got || {};
      for (const key of s.keys) {
        const rows = byKey[key] || [];
        const behind = session && (key === 'price' || key === 'adjusted') && rows.length && rows.reduce((m, r) => (r?.date > m ? r.date : m), '') < session;
        if (rows.length && behind) { raw[key] = rows; delete raw.checked[key]; delete raw.errors[key]; }
        else if (rows.length) { raw[key] = rows; raw.checked[key] = cutoff; if (by) raw.checkedBy[key] = by; delete raw.errors[key]; }
        else { if (!raw[key]?.length) raw[key] = []; delete raw.checked[key]; raw.errors[key] = t('本次未回傳資料；既有資料保留原日期'); }
      }
      if (byKey.adjustedIsRaw) raw.adjustedIsRaw = true; else if (s.keys.includes('adjusted')) delete raw.adjustedIsRaw;
    } catch (e) { for (const key of s.keys) raw.errors[key] = e.message; if (e.fatal) { e.partial = raw; e.source = s.label; throw e; } }
  }
  raw.fetchedAt = new Date().toISOString(); return raw;
}

// 每日自動更新要不要重試：部分個股本來就沒有營收（外國發行人、ETF），「營收沒回傳」只有在全部個股都沒回傳時才算失敗
export function blockingJobErrors(errors = [], total = 0) {
  const noData = t('本次未回傳資料；既有資料保留原日期');
  const isEmptyRevenue = e => e.dataset === 'revenue' && e.message === noData;
  const empty = errors.filter(isEmptyRevenue).length;
  return empty >= Math.max(total, 1) ? errors : errors.filter(e => !isEmptyRevenue(e));
}

// 法人買賣超只能以「全市場單日」取得的資料源（例如證交所開放資料）：逐日取得近 days 個交易日並存檔（同一天只抓一次），
// 再分配給研究名單個股；回傳 Map(id → rows)。今天的資料公布前不存檔，下次再試。
export const isBulkInstitutional = () => data.has('institutionalAll') && data.pick('institutional')?.caps.institutional === 'bulk';
// 籌碼分數使用近 20 個交易日，取 22 日即可（逐日請求，數量與天數成正比）
export async function bulkInstitutions(ids, cutoff, { signal, days = 22, onProgress = () => { }, store } = {}) {
  const dates = (await data.calendar(minusDays(cutoff, days * 2 + 20), { signal })).filter(d => d <= cutoff).slice(-days);
  const want = new Set(ids), byId = new Map(ids.map(id => [id, []]));
  let done = 0;
  for (const date of dates) {
    if (signal?.aborted) break;
    // store（選用）：get(date, ids) 只在已存的資料涵蓋這些股票時回傳；set 時只存這些股票的列（避免整個市場佔用空間）
    let rows = store?.get(date, want);
    if (!rows) {
      onProgress({ done, total: dates.length, current: date });
      rows = (await data.institutionalAll(date, { signal })).filter(r => want.has(r.stock_id));
      if (rows.length) store?.set(date, rows, want);
    }
    for (const r of rows) if (want.has(r.stock_id)) byId.get(r.stock_id).push(r);
    done++;
  }
  return byId;
}

// 個股近三個日曆日新聞（資料源一次一天）
export async function fetchNews(id, previous = [], { cutoff, signal } = {}) {
  const rows = [...previous];
  for (let i = 0; i < 3; i++) rows.push(...await data.news(id, minusDays(cutoff, i), { signal }));
  return [...new Map(rows.filter(r => String(r.date).slice(0, 10) >= minusDays(cutoff, 90)).map(r => [r.link || r.title, r])).values()];
}

// 櫃買興櫃行情：每筆帶行情日期（date），避免把前一天的行情當成今天
// 1) 網站「興櫃股票當日行情表」（每分鐘更新，date 如「115年11月25日 13:43:03」）
// 2) OpenAPI tpex_esb_latest_statistics（前一交易日收盤後才更新，Date 如「1151124」），只在 1) 失敗時備援
const rocIso=s=>{const m=String(s||'').match(/(\d{2,3})\D*?(\d{1,2})\D*?(\d{1,2})/);if(!m)return null;const y=Number(m[1])+1911;return `${y}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;};
const esbNum=v=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)&&n>0?n:null;};
export function parseEsbLatest(body){
  const t=(body?.tables||[]).find(x=>/興櫃/.test(x.title||''))||body?.tables?.[0];if(!t?.data?.length)return new Map();
  const f=t.fields||[],ix=(re,d)=>{const i=f.findIndex(x=>re.test(x));return i>=0?i:d;},date=rocIso(t.date||t.fileTime);
  const ci=ix(/^代號/,0),ni=ix(/^名稱/,1),pi=ix(/前日均價/,2),li=ix(/^成交$/,10);
  return new Map(t.data.map(r=>[String(r[ci]).trim(),{name:String(r[ni]||'').trim(),close:esbNum(r[li]),prev:esbNum(r[pi]),date}]));
}
export function parseEsbOpenApi(rows){
  const d=s=>{const m=String(s||'').match(/^(\d{3})(\d{2})(\d{2})$/);return m?`${Number(m[1])+1911}-${m[2]}-${m[3]}`:null;};
  return new Map((rows||[]).map(r=>[String(r.SecuritiesCompanyCode).trim(),{name:String(r.CompanyName||'').trim(),close:esbNum(r.LatestPrice),prev:esbNum(r.PreviousAveragePrice),date:d(r.Date)}]));
}
// 研究名單／自選中的興櫃股票：上市櫃日資料查不到，改存興櫃最新成交價（每天一筆、逐日累積），不再每天記為更新失敗
export function esbRaw(prev={},q,date){
  const row={date,open:q.close,max:q.close,min:q.close,close:q.close},keep=(prev.price||[]).filter(r=>r.date!==date&&r.date<date);
  const price=[...keep,row].slice(-400);
  return{...prev,price,adjusted:price,adjustedIsRaw:true,institutions:[],revenue:prev.revenue||[],valuation:[],esb:{name:q.name,close:q.close,date},errors:{},checked:{...(prev.checked||{}),price:date,adjusted:date},fetchedAt:new Date().toISOString()};
}
