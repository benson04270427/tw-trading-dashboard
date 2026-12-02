// Nasdaq 官網公開資料（美股，免金鑰）：股票清單（含產業）、日 K、批次報價、當日走勢、交易日曆，
// 以及熱浪圖用的全市場收盤行情（篩選器一次取回約 7,000 檔；只有最新一個交易日，每天存一份到本機供之後比較）。
// 是 nasdaq.com 網頁使用的公開 API，沒有正式的服務條款保證；請求間隔至少 0.4 秒，批次報價每次 20 檔。
import fs from 'node:fs';
import path from 'node:path';
import { DataError, fetchJSON, sleep } from './common.mjs';
import { LOCAL } from '../storage.mjs';

const BASE = 'https://api.nasdaq.com/api';
const LABEL = 'Nasdaq';
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', Accept: 'application/json, text/plain, */*', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };
export const money = v => { if (v == null) return null; const s = String(v).replace(/[$,%\s]/g, ''); if (!s || s === 'N/A' || s === '--') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const usDate = s => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };

// 產業（Nasdaq 篩選器的 sector）→ 中文
export const SECTOR_ZH = { Technology: '科技', Telecommunications: '通訊', 'Health Care': '醫療保健', Finance: '金融', 'Real Estate': '不動產', 'Consumer Discretionary': '非必需消費', 'Consumer Staples': '必需消費', Industrials: '工業', 'Basic Materials': '原物料', Energy: '能源', Utilities: '公用事業', Miscellaneous: '其他' };
const sectorZh = s => SECTOR_ZH[String(s || '').trim()] || (String(s || '').trim() ? String(s).trim() : '未分類');

// 紐約證交所休市日（固定規則；遇週末依規則補假）
const ymdUTC = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const nthWeekday = (y, m, wd, n) => { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), d = 1 + (wd - first + 7) % 7 + (n - 1) * 7; return ymdUTC(y, m, d); };
const lastWeekday = (y, m, wd) => { const last = new Date(Date.UTC(y, m, 0)), d = last.getUTCDate() - (last.getUTCDay() - wd + 7) % 7; return ymdUTC(y, m, d); };
const observed = (y, m, d) => { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 6 ? ymdUTC(y, m, d - 1) : w === 0 ? ymdUTC(y, m, d + 1) : ymdUTC(y, m, d); };
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = (h + l - 7 * m + 114) % 31 + 1; return [mo, da]; }
export function nyseHolidays(y) {
  const [em, ed] = easter(y), gf = new Date(Date.UTC(y, em - 1, ed) - 2 * 864e5).toISOString().slice(0, 10);
  const list = [observed(y, 1, 1), nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), gf, lastWeekday(y, 5, 1), observed(y, 6, 19), observed(y, 7, 4), nthWeekday(y, 9, 1, 1), nthWeekday(y, 11, 4, 4), observed(y, 12, 25)];
  return new Set(list.filter(d => d.startsWith(String(y)))); // 元旦遇週六不補假（補到前一年 12/31 時排除）
}
export function nyseCalendar(from, to) {
  const out = [], hol = new Map();
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 864e5) {
    const d = new Date(t), w = d.getUTCDay(), y = d.getUTCFullYear(), ds = d.toISOString().slice(0, 10);
    if (!hol.has(y)) hol.set(y, nyseHolidays(y));
    if (w > 0 && w < 6 && !hol.get(y).has(ds)) out.push(ds);
  }
  return out;
}
const nyDate = (now = new Date()) => now.toLocaleString('sv-SE', { timeZone: 'America/New_York' }).slice(0, 10);

let last = 0, tail = Promise.resolve();
export async function get(path, ctx = {}) {
  const previous = tail; let release; tail = new Promise(r => release = r); await previous;
  try {
    const wait = Math.max(0, last + (ctx.interval || 400) - Date.now()); if (wait) await sleep(wait, ctx.signal);
    last = Date.now();
    const r = await fetchJSON(BASE + path, { headers: HEADERS, signal: ctx.signal, label: LABEL, timeout: 40000 });
    if (r.status === 429) throw new DataError('{label} 額度或頻率限制，稍後再試', { label: LABEL }, { fatal: true, code: 'quota' });
    if (!r.ok || !r.body) throw new DataError('{label}：資料服務回應 {status}', { label: LABEL, status: r.status });
    return r.body.data ?? null;
  } finally { release(); }
}

// 日 K 查詢網址：Nasdaq 的 todate 不含當天（2026-11-19 todate=11-18 只回到 11-17，研究名單日 K 每天停在前兩個交易日），
// 所以多查幾天、回來後再濾掉 to 之後的資料。todate 遇到休市日時連前一個交易日也不含（2026-11-26 感恩節：todate=11-26 只回到 11-24，
// 研究名單停在 11-24），所以 todate 取 to 之後第二個交易日，週末與休市日都不會吃掉 to 當天
export function historicalPath(id, from, to, assetclass = 'stocks') {
  const end = to ? nyseCalendar(minusDays(to, -1), minusDays(to, -10)).at(1) : to;
  return `/quote/${encodeURIComponent(id)}/historical?assetclass=${assetclass}&fromdate=${from}&todate=${end}&limit=9999`;
}
export function parseHistorical(data, id) {
  const rows = (data?.tradesTable?.rows || []).map(r => ({ date: usDate(r.date), stock_id: id, open: money(r.open), max: money(r.high), min: money(r.low), close: money(r.close), Trading_Volume: money(r.volume) ?? 0 }))
    .filter(r => r.date && r.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  let prev = null;
  for (const r of rows) { r.Trading_money = r.Trading_Volume * r.close; r.spread = prev != null ? Math.round((r.close - prev) * 1e4) / 1e4 : null; prev = r.close; }
  return rows;
}
// 批次報價（watchlist）→ 即時快照格式；美股量的單位為股
// 盤中（Market Open、16:00 前）看到的昨收：美東日期 → 代號 → 昨收，用來辨認收盤後 previousClosePrice 已換成今日收盤
const seenPrev = { day: '', by: new Map() };
export function parseWatchlist(list, now = new Date(), memo = seenPrev) {
  const tzNow = now.toLocaleString('sv-SE', { timeZone: 'America/New_York' }), today = tzNow.slice(0, 10), hm = tzNow.slice(11, 16);
  if (memo.day !== today) { memo.day = today; memo.by = new Map(); }
  return (Array.isArray(list) ? list : []).map(q => {
    const sym = String(q.symbol).toUpperCase(), quotedPrev = money(q.previousClosePrice), open = money(q.openingPrice), vol = money(q.volume) ?? 0, nc = money(q.netChange);
    const last = money(q.lastSalePrice), stampDay = String(q.lastTradeTimestampDateTime || '').slice(0, 10) || today;
    if (hm < '16:00' && /open/i.test(q.marketStatus || '') && stampDay === today && quotedPrev > 0) memo.by.set(sym, quotedPrev);
    // 收盤後幾分鐘內，有些個股的 previousClosePrice 已換成今日收盤、成交價與 netChange 是盤後值，狀態卻仍是 Market Open
    // （2026-11-30 16:04 GLW：成交 108.91、netChange +0.29、昨收 108.62，畫面顯示 +0.27%；實際收盤 108.60、昨收 105.08、+3.35%；
    // MRVL、COHR 同樣變成 +0.03%）。昨收和盤中看到的不同時，報價的「昨收」其實是今日收盤，昨收改用盤中看到的值
    const known = memo.by.get(sym), rolled = hm >= '16:00' && stampDay === today && known > 0 && quotedPrev > 0 && Math.abs(quotedPrev - known) > 0.005;
    const prev = rolled ? known : quotedPrev;
    // 盤後時段（After Hours）lastSalePrice 是盤後成交價、netChange 是「盤後價－今日收盤」，今日收盤＝lastSalePrice－netChange
    // （2026-11-13 INTC：批次報價 59.0905／-0.5695，個股頁收盤 59.66）
    // 收盤後幾分鐘內 marketStatus 可能還沒切到 After Hours，但最新成交已是 16:01 之後的盤後成交、netChange 也已改成盤後漲跌
    // （2026-11-17 16:04 INTC：批次報價 55.4208／+0.45%，實際收盤 55.17／-0.54%）：最新成交時間在 16:01 以後一律視為盤後
    // 2026-11-23 16:04 MRVL：狀態仍是 Market Open、最新成交時間也還沒過 16:01，但成交價 144.48 已是盤後價、netChange／percentageChange（-0.18%）
    // 是「盤後價－今日收盤」（實際收盤 144.74、+18.37%）。美東 16:00 以後同一天的報價，只要「成交價－netChange」對不上昨收，
    // 就表示 netChange 是相對今日收盤的盤後漲跌，一律視為盤後
    const stamp = String(q.lastTradeTimestampDateTime || ''), pre = /pre/i.test(q.marketStatus || '');
    const afterClose = tzNow.slice(11, 16) >= '16:00' && (stamp.slice(0, 10) || tzNow.slice(0, 10)) === tzNow.slice(0, 10);
    const offPrev = last != null && nc != null && prev > 0 && Math.abs(last - nc - prev) > 0.005;
    const extended = rolled || !pre && (/after/i.test(q.marketStatus || '') || /T\d{2}:\d{2}/.test(stamp) && stamp.slice(11, 16) >= '16:01' || afterClose && offPrev);
    const close = rolled ? quotedPrev : extended && last != null && nc != null ? Math.round((last - nc) * 1e4) / 1e4 : last;
    const day = stamp.slice(0, 10) || tzNow.slice(0, 10);
    const time = /open/i.test(q.marketStatus || '') && !extended && day === tzNow.slice(0, 10) ? tzNow.slice(11, 19) : '16:00:00';
    // 非盤中 netChange／percentageChange 不是今日漲跌（盤後時段是盤後漲跌），一律用「收盤－昨收」
    const byPrev = close != null && prev > 0 ? Math.round((close - prev) * 1e4) / 1e4 : null, closed = extended || !/open/i.test(q.marketStatus || '');
    const ch = closed && byPrev != null ? byPrev : nc ?? byPrev;
    const rate = closed && byPrev != null ? Math.round(byPrev / prev * 1e4) / 100 : money(q.percentageChange);
    return close > 0 ? { stock_id: String(q.symbol).toUpperCase(), date: `${day} ${time}`, open, high: null, low: null, close, change_price: ch, change_rate: rate, total_volume: vol, total_amount: vol * close, yesterday_volume: null, buy_price: null, sell_price: null } : null;
  }).filter(Boolean);
}
// 當日走勢（每分鐘一點，x 為美東時間的時鐘值）→ [時:分, 開, 高, 低, 收, 量]，只保留 09:30–16:00
export function parseChart(data, date) {
  const out = new Map();
  for (const p of data?.chart || []) {
    const d = new Date(p.x), ymd = d.toISOString().slice(0, 10), hm = d.toISOString().slice(11, 16);
    if (ymd !== date || hm < '09:30' || hm > '16:00' || !(p.y > 0)) continue;
    out.set(hm, [hm, p.y, p.y, p.y, p.y, 0]);
  }
  return [...out.values()];
}

// ---- 全市場：篩選器（約 7,000 檔，收盤後的資料；盤中仍是前一交易日）----
let screenerCache = { at: 0, rows: null };
async function screener(ctx) {
  if (screenerCache.rows && Date.now() - screenerCache.at < 5 * 60e3) return screenerCache.rows;
  const rows = (await get('/screener/stocks?tableonly=true&download=true', ctx))?.rows || [];
  if (rows.length) screenerCache = { at: Date.now(), rows };
  return rows;
}
// 篩選器沒有日期：與幾檔大型股的即時報價比對，價格等於「最新成交」就是最新交易日，等於「昨收」就是前一交易日。
// 盤前（marketStatus 為 Pre Market）報價的成交日已是今天，但 previousClosePrice 仍是前前一交易日的收盤、lastSalePrice 是盤前價，
// 兩者都對不上篩選器；此時篩選器一定是今天之前最近的交易日。
// 美東 16:00 收盤前篩選器不可能是今天的資料（例如 11/27 凌晨 00:00 補抓時報價成交日已換成今天、價格仍是 11/25 收盤，舊判斷會把 11/25 存成 11/27）。
export function screenerSession(rows, quotes, calendar, today, time = '16:00') {
  const d = screenerSessionRaw(rows, quotes, calendar, today);
  return d && d >= today && time < '16:00' ? calendar.filter(x => x < today).at(-1) || null : d;
}
function screenerSessionRaw(rows, quotes, calendar, today) {
  const by = new Map(rows.map(r => [String(r.symbol).toUpperCase(), [money(r.lastsale), money(r.netchange)]]));
  let sameLast = 0, samePrev = 0, sameBase = 0, lastDay = null, preMarket = false;
  for (const q of quotes) {
    const [v, vn] = by.get(String(q.symbol).toUpperCase()) || [], lp = money(q.lastSalePrice), pc = money(q.previousClosePrice); if (v == null) continue;
    const day = String(q.lastTradeTimestampDateTime || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(day)) lastDay = day;
    if (/pre/i.test(q.marketStatus || '')) preMarket = true;
    if (lp != null && Math.abs(v - lp) < 1e-6) sameLast++; else if (pc != null && Math.abs(v - pc) < 1e-6) samePrev++;
    // 篩選器的「收盤－漲跌」＝報價的昨收：篩選器與報價是同一個交易日（盤後時段最新成交是盤後價，只能這樣比）
    else if (pc != null && vn != null && Math.abs(v - vn - pc) < 0.006) sameBase++;
  }
  const days = calendar.filter(d => d <= (lastDay || today));
  if (preMarket && lastDay) return calendar.filter(d => d < lastDay).at(-1) || null;
  if (!lastDay) return days.at(-1) || null;
  // 三種比對都對不上：無法判斷，不可當成最新交易日（2026-11-30 16:20 篩選器仍是 11/27 的資料、報價的昨收已換成今日收盤，
  // 舊判斷把 11/27 存成 11/30）。回傳 null，等下次再查
  if (!sameLast && !samePrev && !sameBase) return null;
  return sameLast + sameBase >= samePrev ? (days.includes(lastDay) ? lastDay : days.at(-1)) : days.filter(d => d < lastDay).at(-1) || null;
}
export function screenerRows(rows, date, re = /^[A-Z][A-Z0-9.\-]{0,9}$/) {
  const out = [];
  for (const r of rows) {
    const id = String(r.symbol || '').trim().toUpperCase().replace('/', '.'), close = money(r.lastsale), vol = money(r.volume) ?? 0;
    if (!re.test(id) || !(close > 0)) continue;
    out.push({ date, stock_id: id, close, spread: money(r.netchange), Trading_Volume: vol, Trading_money: vol * close, open: null, max: null, min: null });
  }
  return out;
}
const DIR = () => path.join(LOCAL, 'nasdaq-daily');
const saveDay = (date, rows) => { try { fs.mkdirSync(DIR(), { recursive: true }); fs.writeFileSync(path.join(DIR(), date + '.json'), JSON.stringify(rows.map(r => [r.stock_id, r.close, r.spread, r.Trading_Volume]))); const files = fs.readdirSync(DIR()).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); for (const f of files.slice(0, -30)) fs.unlinkSync(path.join(DIR(), f)); } catch { } };
const loadDay = date => { try { return JSON.parse(fs.readFileSync(path.join(DIR(), date + '.json'), 'utf8')).map(([id, close, spread, vol]) => ({ date, stock_id: id, close, spread, Trading_Volume: vol, Trading_money: vol * close, open: null, max: null, min: null })); } catch { return []; } };
// 篩選器與本機已存的某一天收盤價幾乎相同（市值前 100 檔有 9 成以上一樣）＝篩選器仍是那一天的資料。
// 收盤後（盤後時段）報價的最新成交是盤後價、昨收不一定是前一交易日，比對失準時會把舊資料標成今天，熱浪圖就變成前一天的複本。
export function sameCloses(rows, saved, top = 100) {
  const by = new Map(saved.map(r => [r.stock_id, r.close]));
  const big = rows.map(r => [String(r.symbol || '').trim().toUpperCase().replace('/', '.'), money(r.lastsale), money(r.marketCap) ?? 0]).filter(([id, c]) => c > 0 && by.has(id)).sort((a, b) => b[2] - a[2]).slice(0, top);
  if (big.length < 20) return false;
  return big.filter(([id, c]) => Math.abs(by.get(id) - c) < 1e-6).length >= big.length * 0.9;
}
// 用大型股的日 K（有日期）辨認篩選器是哪一天：篩選器收盤等於某天日 K 收盤、且「收盤－漲跌」等於前一天收盤，就是那一天；
// 日 K 還沒收錄篩選器那天時，「收盤－漲跌」等於日 K 最後一天收盤，篩選器就是下一個交易日。
// 報價比對在開盤前不可靠（2026-12-02 09:11 篩選器仍是 11/30 的資料，舊判斷當成前一交易日 12/01 存檔，熱浪圖 12/01 其實是 11/30）。
// 回傳日期；有足夠日 K 但對不上時回傳 null（不存檔）；日 K 不足 3 檔時回傳 undefined（改用報價比對）
export function historicalSession(rows, hist, calendar) {
  const by = new Map(rows.map(r => [String(r.symbol || '').trim().toUpperCase(), [money(r.lastsale), money(r.netchange)]]));
  const near = (a, b) => a != null && b != null && Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.002);
  const votes = new Map(); let n = 0;
  for (const [sym, list] of Object.entries(hist || {})) {
    const [v, vn] = by.get(sym) || []; if (!(v > 0) || !list?.length) continue;
    n++;
    const base = vn != null ? v - vn : null;
    let day = null;
    for (let i = list.length - 1; i >= 0 && !day; i--) if (near(v, list[i].close) && (base == null || i === 0 || near(base, list[i - 1].close))) day = list[i].date;
    if (!day && near(base, list.at(-1).close)) day = calendar.find(d => d > list.at(-1).date) || null;
    if (day) votes.set(day, (votes.get(day) || 0) + 1);
  }
  if (n < 3) return undefined;
  const [best, count] = [...votes].sort((a, b) => b[1] - a[1])[0] || [];
  return best && count >= Math.ceil(n / 2) && count > n - count ? best : null;
}
const ANCHORS = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL'];
let anchorCache = { at: 0, hist: null };
async function anchorHistory(ctx) {
  if (anchorCache.hist && Date.now() - anchorCache.at < 10 * 60e3) return anchorCache.hist;
  const today = nyDate(), hist = {};
  for (const sym of ANCHORS) { try { const rows = parseHistorical(await get(historicalPath(sym, minusDays(today, 20), today), ctx), sym).filter(r => r.date <= today); if (rows.length) hist[sym] = rows; } catch (e) { if (ctx?.signal?.aborted) throw e; } }
  if (Object.keys(hist).length >= 3) anchorCache = { at: Date.now(), hist };
  return hist;
}
const savedDays = () => { try { return fs.readdirSync(DIR()).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.slice(0, 10)).sort(); } catch { return []; } };
async function heatAll(date, ctx) {
  const rows = await screener(ctx), cal = nyseCalendar(minusDays(nyDate(), 20), nyDate());
  const quotes = (await get(`/quote/watchlist?${['aapl', 'msft', 'nvda', 'amzn', 'googl'].map(s => `symbol=${s}%7cstocks`).join('&')}`, ctx)) || [];
  const ny = new Date().toLocaleString('sv-SE', { timeZone: 'America/New_York' }), anchored = historicalSession(rows, await anchorHistory(ctx), cal);
  // 有大型股日 K 時以日 K 判斷（不會晚於今天，16:00 收盤前也不會是今天）；日 K 取不到時才用報價比對
  const session = anchored === undefined ? screenerSession(rows, quotes, cal, ny.slice(0, 10), ny.slice(11, 16)) : anchored && (anchored < ny.slice(0, 10) || ny.slice(11, 16) >= '16:00') ? anchored : null;
  if (session === date) {
    const prev = savedDays().filter(d => d < date).at(-1);
    if (prev && sameCloses(rows, loadDay(prev))) return loadDay(date);
    const out = screenerRows(rows, date, ctx.market?.symbolRe); if (out.length > 1000) saveDay(date, out); return out;
  }
  // 篩選器還停在較早的交易日時，本機存的「較新一天」若與篩選器相同，就是之前誤存的複本（2026-11-30 的檔案其實是 11/27），不使用
  const saved = loadDay(date);
  if ((session ? date > session : date >= ny.slice(0, 10)) && saved.length && sameCloses(rows, saved)) return [];
  return saved;
}
const minusDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
// 盤中熱浪：研究名單與自選之外，再加上市值最大的 500 檔
let topCache = { at: 0, ids: [] };
async function topCaps(ctx, n = 500) {
  if (topCache.ids.length && Date.now() - topCache.at < 6 * 3600e3) return topCache.ids;
  try { const re = ctx.market?.symbolRe || /^[A-Z][A-Z0-9.\-]{0,9}$/; topCache = { at: Date.now(), ids: (await screener(ctx)).map(r => [String(r.symbol || '').trim().toUpperCase().replace('/', '.'), money(r.marketCap) ?? 0]).filter(([id, c]) => re.test(id) && c > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id) }; } catch { }
  return topCache.ids;
}

export default {
  id: 'nasdaq', name: 'Nasdaq 公開資料', site: 'https://www.nasdaq.com', docs: 'https://www.nasdaq.com/market-activity', markets: ['US'],
  key: 'none', interval: 400,
  caps: { universe: 1, calendar: 1, daily: 1, heatAll: 1, snapshot: 1, intraday: 1 },
  snapshotMode: 'symbols',
  snapshotLimit: () => 700,
  // 加上市值前 500 大後約 30 個請求（每次 0.4 秒），每分鐘更新一次
  snapshotEvery: () => 60e3,
  universe: async ctx => {
    const rows = await screener(ctx), re = ctx.market?.symbolRe || /^[A-Z][A-Z0-9.\-]{0,9}$/;
    const seen = new Map();
    for (const r of rows) { const id = String(r.symbol || '').trim().toUpperCase().replace('/', '.'); if (re.test(id) && !seen.has(id)) seen.set(id, { id, name: String(r.name || id).replace(/\s+(Common Stock|Ordinary Shares|Class [A-Z] .*)$/i, '').trim(), sector: sectorZh(r.sector), market: 'US' }); }
    if (!seen.size) throw new DataError('{label}：股票清單為空', { label: LABEL });
    return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
  },
  daily: async (id, from, to, ctx) => {
    const price = parseHistorical(await get(historicalPath(id, from, to), ctx), id).filter(r => !to || r.date <= to);
    return { price, adjusted: price, adjustedIsRaw: true };
  },
  calendar: async (from, ctx) => nyseCalendar(from || minusDays(nyDate(), 400), nyDate()),
  heatAll,
  snapshot: async (ids, ctx) => {
    ids = [...new Set([...ids, ...await topCaps(ctx)])].slice(0, 700);
    const out = [];
    for (let i = 0; i < ids.length; i += 20) {
      const q = ids.slice(i, i + 20).map(s => `symbol=${encodeURIComponent(s.toLowerCase() + '|stocks')}`).join('&');
      out.push(...parseWatchlist(await get(`/quote/watchlist?${q}`, ctx)));
    }
    return out;
  },
  intraday: async (id, date, ctx) => parseChart(await get(`/quote/${encodeURIComponent(id)}/chart?assetclass=stocks`, ctx), date),
};
