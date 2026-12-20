import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatmap, queryHeatmap, normalizeSector, resolveSessions, validHeatDate, cacheableHeatmap, buildLiveHeatmap, liveWindow } from '../lib/heatmap.mjs';

const universe = [
  { id: '2330', name: '台積電', sector: '半導體業', market: '上市' },
  { id: '2454', name: '聯發科', sector: '半導體業', market: '上市' },
  { id: '3105', name: '穩懋', sector: '半導體業', market: '上櫃' },
  { id: '2317', name: '鴻海', sector: '其他電子業', market: '上市' },
  { id: '6147', name: '頎邦', sector: '其他電子類', market: '上櫃' },
];
const row = (id, date, close, spread, money, volume = 1e6) => ({ stock_id: id, date, close, spread, Trading_money: money, Trading_Volume: volume, open: close, max: close, min: close });

test('sector names from TWSE/TPEx are merged and suffixes normalized', () => {
  assert.equal(normalizeSector('其他電子類'), '其他電子業');
  assert.equal(normalizeSector('數位雲端類'), '數位雲端');
  assert.equal(normalizeSector('創新版股票'), '創新板股票');
  assert.equal(normalizeSector('半導體業'), '半導體業');
  assert.equal(normalizeSector(''), '未分類');
});

test('heatmap aggregates money, money-weighted change, breadth, limit moves and day-over-day money', () => {
  const d = '2026-09-21', p = '2026-09-18';
  const rows = [row('2330', d, 1000, 10, 300e8), row('2454', d, 1100, 100, 100e8), row('3105', d, 90, -10, 10e8), row('2317', d, 200, -2, 50e8), row('6147', d, 50, 0, 5e8),
    row('9999', d, 10, 1, 1e8), row('2330', '2026-09-18', 990, 0, 1e8), { ...row('0050', d, 100, 1, 1e8) }];
  const previous = [row('2330', p, 990, 0, 200e8), row('2454', p, 1000, 0, 100e8), row('2317', p, 202, 0, 100e8)];
  const h = buildHeatmap(d, { universe, rows, previous, previousDate: p });
  assert.equal(h.total.count, 5, 'only universe common stocks on the date');
  assert.equal(h.sectors[0].name, '半導體業');
  assert.equal(h.sectors.length, 2, 'TPEx 其他電子類 merged into 其他電子業');
  const semi = h.sectors[0];
  assert.equal(semi.money, 410e8);
  // 2330: 10/990=1.0101%, 2454: 100/1000=10%, 3105: -10/100=-10%
  const expected = (10 / 990 * 100 * 300 + 10 * 100 + -10 * 10) / 410;
  assert.ok(Math.abs(semi.change - Math.round(expected * 100) / 100) < 1e-9);
  assert.equal(semi.up, 2); assert.equal(semi.down, 1); assert.equal(semi.limitUp, 1); assert.equal(semi.limitDown, 1);
  assert.equal(semi.moneyChange, Math.round(((300 + 100) / (200 + 100) - 1) * 1000) / 10, 'only stocks traded both days');
  const other = h.sectors[1]; assert.equal(other.flat, 1); assert.equal(other.moneyChange, -50);
  assert.equal(h.total.limitUp, 1); assert.equal(h.total.twse.count, 3); assert.equal(h.total.tpex.count, 2);
  assert.ok(Math.abs(h.sectors.reduce((a, s) => a + s.share, 0) - 100) < 0.05);
  assert.deepEqual(semi.stocks.map(s => s.id), ['2330', '2454', '3105'], 'stocks ordered by money');
});

test('zero-volume and invalid rows are excluded, missing previous day leaves money change empty', () => {
  const d = '2026-09-21';
  const h = buildHeatmap(d, { universe, rows: [row('2330', d, 1000, 5, 0), row('2454', d, 0, 0, 1e8), row('2317', d, 100, 1, 1e8)] });
  assert.equal(h.total.count, 1); assert.equal(h.sectors[0].moneyChange, null); assert.equal(h.previousDate, null);
});

test('non-trading request date resolves to latest session and previous session', async () => {
  const calls = [];
  const calendar = ['2026-09-17', '2026-09-18', '2026-09-21', '2026-09-22'].map(date => ({ date }));
  const requestData = async (dataset, params) => { calls.push([dataset, params.start_date]); if (dataset === 'TaiwanStockTradingDate') return calendar; const date = params.start_date; return universe.map(u => row(u.id, date, 100, 1, 1e8)); };
  assert.deepEqual(resolveSessions(calendar, '2026-09-20'), { session: '2026-09-18', previous: '2026-09-17' });
  const h = await queryHeatmap('2026-09-20', { universe, requestData });
  assert.equal(h.date, '2026-09-18'); assert.equal(h.previousDate, '2026-09-17'); assert.equal(h.requestedDate, '2026-09-20');
  assert.deepEqual(calls.map(c => c[0]), ['TaiwanStockTradingDate', 'TaiwanStockPrice', 'TaiwanStockPrice']);
});

test('unpublished session is an error and never cached; date validation rejects traversal', async () => {
  const requestData = async dataset => dataset === 'TaiwanStockTradingDate' ? [{ date: '2026-09-21' }] : [];
  await assert.rejects(queryHeatmap('2026-09-21', { universe, requestData }), /尚未公布/);
  await assert.rejects(queryHeatmap('2026-09-21', { universe: [], requestData }), /股票基本資料/);
  assert.equal(validHeatDate('../../x'), false); assert.equal(validHeatDate('2026-02-30'), false); assert.equal(validHeatDate('2026-09-21', '2026-09-29'), true); assert.equal(validHeatDate('2026-09-30', '2026-09-29'), false);
  assert.equal(cacheableHeatmap(buildHeatmap('2026-09-21', { universe, rows: [row('2330', '2026-09-21', 1, 0, 1)] })), false);
});

const tick = (id, date, close, change, amount, vol) => ({ stock_id: id, date, close, change_price: change, total_amount: amount, total_volume: vol, open: close, high: close, low: close, change_rate: 0 });
test('live snapshot builds an intraday heatmap from cumulative amount, skipping stale and non-universe rows', () => {
  const t = '2026-09-30';
  const snap = [tick('2330', `${t} 10:31:23.098000`, 1010, 10, 300e8, 30000), tick('2454', `${t} 10:31:20.000000`, 1100, 100, 100e8, 9000),
    tick('2317', '2026-09-29 13:30:00.000000', 200, -2, 50e8, 25000), tick('001', `${t} 10:31:25.000000`, 22000, 100, 1e12, 1), tick('3105', `${t} 10:30:00.000000`, 0, 0, 0, 0)];
  const h = buildLiveHeatmap(snap, { universe, today: t });
  assert.equal(h.live, true); assert.equal(h.date, t); assert.equal(h.asOf, `${t}T10:31:23`);
  assert.equal(h.total.count, 2, 'stale 2317, index 001 and untraded 3105 excluded');
  assert.equal(h.total.money, 400e8); assert.equal(h.sectors[0].stocks[0].volume, 30000, 'total_volume is in lots');
  assert.equal(h.sectors[0].stocks[0].change, 1, '10 / (1010 - 10)');
  assert.equal(h.total.moneyChange, null, 'no intraday vs full-day comparison');
  assert.throws(() => buildLiveHeatmap(snap.slice(2, 3), { universe, today: t }), /尚無盤中行情/);
});
test('live window is weekdays 09:00-13:35 Taipei', () => {
  const at = s => liveWindow(new Date(s));
  assert.equal(at('2026-09-30T01:00:00Z'), true);  // Wed 09:00
  assert.equal(at('2026-09-30T00:59:00Z'), false); // 08:59
  assert.equal(at('2026-09-30T05:34:00Z'), true);  // 13:34
  assert.equal(at('2026-09-30T05:35:00Z'), false); // 13:35
  assert.equal(at('2026-10-03T02:00:00Z'), false); // Sat
});

test('catch-up after a missed after-close update: weekends and next morning, once per day, not intraday', async () => {
  const { catchupDue, prevWeekday } = await import('../lib/markets.mjs');
  assert.equal(prevWeekday('2026-10-25'), '2026-10-23');
  assert.equal(prevWeekday('2026-10-24'), '2026-10-23');
  assert.equal(prevWeekday('2026-10-26'), '2026-10-23');
  assert.equal(prevWeekday('2026-10-27'), '2026-10-26');
  const o = { updateTime: '19:30', open: 540, close: 810 };
  const at = (date, weekday, hm) => ({ date, weekday, hm, minute: Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) });
  // 週六：最新資料停在週四 → 補抓；已是週五 → 不用
  assert.equal(catchupDue(at('2026-10-24', 6, '10:00'), { ...o, newest: '2026-10-22' }), true);
  assert.equal(catchupDue(at('2026-10-24', 6, '10:00'), { ...o, newest: '2026-10-23' }), false);
  // 同一天只補一次
  assert.equal(catchupDue(at('2026-10-24', 6, '10:00'), { ...o, newest: '2026-10-22', last: '2026-10-24' }), false);
  // 平日早上（開盤前）：前一個平日的資料沒抓到 → 補抓；盤中與收盤後 90 分鐘內不補；更新時間後交給每日更新
  assert.equal(catchupDue(at('2026-10-27', 2, '08:00'), { ...o, newest: '2026-10-23' }), true);
  assert.equal(catchupDue(at('2026-10-27', 2, '10:00'), { ...o, newest: '2026-10-23' }), false);
  assert.equal(catchupDue(at('2026-10-27', 2, '14:00'), { ...o, newest: '2026-10-23' }), false);
  assert.equal(catchupDue(at('2026-10-27', 2, '16:00'), { ...o, newest: '2026-10-23' }), true);
  assert.equal(catchupDue(at('2026-10-27', 2, '20:00'), { ...o, newest: '2026-10-23' }), false);
  assert.equal(catchupDue(at('2026-10-27', 2, '08:00'), { ...o, newest: null }), false);
  // 補抓查的是前一個平日，不是今天（平日開盤前今天的行情尚未公布）
  const { catchupDate } = await import('../lib/markets.mjs');
  assert.equal(catchupDate('2026-11-09'), '2026-11-06');
  assert.equal(catchupDate('2026-11-07'), '2026-11-06');
  assert.equal(catchupDate('2026-11-10'), '2026-11-09');
});

test('heatmapCopyOf：前一交易日的複本不算當天已有收盤熱浪圖', async () => {
  const { heatmapCopyOf } = await import('../lib/heatmap.mjs');
  const prev = { total: { count: 6999, money: 787133967568.27, up: 4153, down: 2523 } };
  assert.equal(heatmapCopyOf({ previousDate: '2026-11-25', total: { ...prev.total } }, prev), true);
  assert.equal(heatmapCopyOf({ total: { ...prev.total, money: 512e9, up: 5100 } }, prev), false);
  assert.equal(heatmapCopyOf({ total: prev.total }, null), false);
  assert.equal(heatmapCopyOf(null, prev), false);
});

test('heatmapMissing：只有上市、沒有上櫃的熱浪圖不算完整', async () => {
  const { heatmapMissing } = await import('../lib/heatmap.mjs');
  const uni = [...Array.from({ length: 100 }, (_, i) => ({ id: `1${i}`, market: '上市' })), ...Array.from({ length: 80 }, (_, i) => ({ id: `6${i}`, market: '上櫃' })), { id: 'X', market: '興櫃' }];
  const h = (tw, tp) => ({ total: { exchanges: { ...(tw ? { 上市: { count: tw } } : {}), ...(tp ? { 上櫃: { count: tp } } : {}) } } });
  assert.deepEqual(heatmapMissing(h(98, 0), uni), ['上櫃']);
  assert.deepEqual(heatmapMissing(h(98, 78), uni), []);
  assert.deepEqual(heatmapMissing(h(0, 78), uni), ['上市']);
  assert.deepEqual(heatmapMissing(h(98, 0), []), []); // 股票清單還沒有資料時不判斷
  assert.deepEqual(heatmapMissing(null, uni), []);
});

test('indexWithMoney：指數沒有成交金額時用熱浪圖補上', async () => {
  const { indexWithMoney } = await import('../lib/market-card.mjs');
  const heat = { total: { twse: { count: 1076, money: 525e9 }, tpex: { count: 0, money: 0 } } };
  const r = indexWithMoney({ twse: { close: 36102.06, amount: null }, tpex: { close: 280.77, amount: null } }, heat);
  assert.equal(r.twse.amount, 525e9); assert.equal(r.tpex.amount, null);
  assert.equal(indexWithMoney({ twse: { close: 1, amount: 7 } }, heat).twse.amount, 7);
  assert.equal(indexWithMoney(null, heat), null);
});

test('risk gauge catch-up: missed weekday slots are re-run on weekends and next day, every 2 hours, capped per trading day', async () => {
  const { riskCatchupDue, RISK_CATCHUP_MS, RISK_CATCHUP_TRIES } = await import('../lib/markets.mjs');
  const now = 1e13;
  // 週日：熱浪圖已有週五，風控停在週四 → 補抓
  assert.equal(riskCatchupDue({ riskDate: '2026-12-17', latest: '2026-12-18', today: '2026-12-20', now }), true);
  // 已跟上、或缺資料時不補
  assert.equal(riskCatchupDue({ riskDate: '2026-12-18', latest: '2026-12-18', today: '2026-12-20', now }), false);
  assert.equal(riskCatchupDue({ riskDate: null, latest: '2026-12-18', today: '2026-12-20', now }), false);
  assert.equal(riskCatchupDue({ riskDate: '2026-12-17', latest: undefined, today: '2026-12-20', now }), false);
  // 今天的交易日交給平日 15:40／21:40 排程
  assert.equal(riskCatchupDue({ riskDate: '2026-12-17', latest: '2026-12-18', today: '2026-12-18', now }), false);
  // 2 小時內不重取；同一交易日次數上限
  assert.equal(riskCatchupDue({ riskDate: '2026-12-17', latest: '2026-12-18', today: '2026-12-20', lastTry: now - RISK_CATCHUP_MS + 1, now }), false);
  assert.equal(riskCatchupDue({ riskDate: '2026-12-17', latest: '2026-12-18', today: '2026-12-20', lastTry: now - RISK_CATCHUP_MS, now }), true);
  assert.equal(riskCatchupDue({ riskDate: '2026-12-17', latest: '2026-12-18', today: '2026-12-20', tries: RISK_CATCHUP_TRIES, now }), false);
});
