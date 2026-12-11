// 資料源回應 → 衡析內部格式（以模擬回應測試，不連網）
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTwseDaily, parseTpexDaily, parseTwseInstitutional, parseTpexInstitutional } from '../lib/providers/twse.mjs';
import twelvedata, { parseQuotes } from '../lib/providers/twelvedata.mjs';
import fugle, { parseSnapshot, aggregateRow } from '../lib/providers/fugle.mjs';
import { parseNews } from '../lib/providers/alphavantage.mjs';
import { httpError, DataError, rocDate, weekdays } from '../lib/providers/common.mjs';
import { marketProfile } from '../lib/markets.mjs';

test('TWSE / TPEx whole-market daily rows: common stocks only, signed change, numbers without commas', () => {
  const twse = { tables: [{ title: '115年10月08日每日收盤行情(全部(不含權證、牛熊證))', data: [
    ['2330', '台積電', '12,345,678', '45,000', '31,481,478,900', '2,540.00', '2,560.00', '2,530.00', '2,550.00', '<p style= color:red>+</p>', '15.00'],
    ['2603', '長榮', '8,000,000', '6,000', '1,600,000,000', '201.00', '202.00', '198.00', '199.50', '<p style= color:green>-</p>', '2.50'],
    ['0050', '元大台灣50', '1,000', '10', '200,000', '200', '200', '200', '200', '', '0.00'],
    ['2888', '新光金', '0', '0', '0', '--', '--', '--', '--', '', ''],
  ] }] };
  const rows = parseTwseDaily(twse, '2026-10-08');
  assert.deepEqual(rows.map(r => r.stock_id), ['2330', '2603']);
  assert.deepEqual(rows[0], { date: '2026-10-08', stock_id: '2330', Trading_Volume: 12345678, Trading_money: 31481478900, open: 2540, max: 2560, min: 2530, close: 2550, spread: 15 });
  assert.equal(rows[1].spread, -2.5);
  const tpex = { tables: [{ data: [['6488', '環球晶', '420.00', '-5.50', '425.00', '428.00', '418.00', '422.10', '1,234,000', '520,000,000'], ['00679B', '債券ETF', '30.00', '0.10', '30', '30', '30', '30', '1', '30']] }] };
  assert.deepEqual(parseTpexDaily(tpex, '2026-10-08'), [{ date: '2026-10-08', stock_id: '6488', close: 420, spread: -5.5, open: 425, max: 428, min: 418, Trading_Volume: 1234000, Trading_money: 520000000 }]);
});

test('TWSE / TPEx institutional rows map to per-investor buy/sell rows', () => {
  const t86 = { data: [['2330 ', '台積電', '10,000', '4,000', '6,000', '100', '50', '50', '2,000', '500', '1,500', '0', '300', '100', '200', '50', '20', '30', '7,780']] };
  const rows = parseTwseInstitutional(t86, '2026-10-08');
  assert.deepEqual(rows.map(r => [r.name, r.buy, r.sell]), [['Foreign_Investor', 10000, 4000], ['Foreign_Dealer_Self', 100, 50], ['Investment_Trust', 2000, 500], ['Dealer_self', 300, 100], ['Dealer_Hedging', 50, 20]]);
  assert.ok(rows.every(r => r.stock_id === '2330' && r.date === '2026-10-08'));
  const r = ['6488', '環球晶', '1,000', '400', '600', '10', '5', '5', '1,010', '405', '605', '200', '50', '150', '30', '10', '20', '5', '2', '3', '35', '12', '23', '778'];
  assert.deepEqual(parseTpexInstitutional({ tables: [{ data: [r] }] }, '2026-10-08').map(x => [x.name, x.buy, x.sell]), [['Foreign_Investor', 1000, 400], ['Foreign_Dealer_Self', 10, 5], ['Investment_Trust', 200, 50], ['Dealer_self', 30, 10], ['Dealer_Hedging', 5, 2]]);
});

test('Twelve Data quotes: single and batch responses become snapshot rows', () => {
  const one = { symbol: 'AAPL', datetime: '2026-10-09', open: '250', high: '255', low: '249', close: '254', previous_close: '250', change: '4', volume: '1000', average_volume: '2000', timestamp: 1791575400 };
  const [a] = parseQuotes(one, ['AAPL'], 1, 'America/New_York');
  assert.equal(a.stock_id, 'AAPL'); assert.equal(a.close, 254); assert.equal(a.change_price, 4); assert.equal(a.total_amount, 254000); assert.equal(a.yesterday_volume, 2000);
  assert.match(a.date, /^2026-10-09 \d{2}:\d{2}:\d{2}$/);
  const batch = { AAPL: one, MSFT: { ...one, symbol: 'MSFT', close: '500', change: null, previous_close: '490' }, BAD: { symbol: 'BAD', close: '0' } };
  const rows = parseQuotes(batch, ['AAPL', 'MSFT', 'BAD']);
  assert.deepEqual(rows.map(r => [r.stock_id, r.change_price]), [['AAPL', 4], ['MSFT', 10]]);
});

test('Twelve Data daily: end_date covers the whole last day so that day\'s bar is included', async () => {
  const orig = globalThis.fetch; let asked;
  globalThis.fetch = async u => { asked = new URL(String(u)); return new Response(JSON.stringify({ status: 'ok', values: [
    { datetime: '2026-11-10', open: '1', high: '1', low: '1', close: '12', volume: '1' }, { datetime: '2026-11-09', open: '1', high: '1', low: '1', close: '11', volume: '1' }, { datetime: '2026-11-06', open: '1', high: '1', low: '1', close: '10', volume: '1' }] }), { status: 200 }); };
  try {
    const got = await twelvedata.daily('COHR', '2026-10-01', '2026-11-09', { key: 'k', perMinute: 100, market: { id: 'US' } });
    assert.equal(asked.searchParams.get('end_date'), '2026-11-09 23:59:59');
    assert.deepEqual(got.price.map(r => r.date), ['2026-11-06', '2026-11-09']);
  } finally { globalThis.fetch = orig; }
});

test('Fugle snapshot: volume unit is detected (lots or shares) and normalized to lots', () => {
  const base = { date: '2026-10-08', data: [{ symbol: '2330', openPrice: 2540, highPrice: 2560, lowPrice: 2530, closePrice: 2550, lastPrice: 2550, change: 15, changePercent: 0.59, tradeVolume: 12345, tradeValue: 2550 * 12345 * 1000, lastUpdated: 1791523800000000 }] };
  assert.equal(parseSnapshot(base)[0].total_volume, 12345, 'already in lots');
  const shares = { ...base, data: [{ ...base.data[0], tradeVolume: 12345000 }] };
  assert.equal(parseSnapshot(shares)[0].total_volume, 12345, 'shares converted to lots');
  assert.match(parseSnapshot(base)[0].date, /^2026-10-08 \d{2}:\d{2}:\d{2}$/);
});

test('Fugle WebSocket aggregates: snapshot row with bid/ask volumes, units and timestamps normalized', () => {
  const at = Date.UTC(2026, 9, 8, 2, 30, 5); // 台北 10:30:05
  const d = { date: '2026-10-08', symbol: '2330', openPrice: 1450, highPrice: 1465, lowPrice: 1445, closePrice: 1460, lastPrice: 1460, change: 10, changePercent: 0.69, previousClose: 1450,
    bids: [{ price: 1455, size: 120 }], asks: [{ price: 1460, size: 80 }],
    total: { tradeValue: 1460 * 20000 * 1000, tradeVolume: 20000, tradeVolumeAtBid: 8000, tradeVolumeAtAsk: 12000, transaction: 30000 }, lastUpdated: at * 1000 };
  const r = aggregateRow(d);
  assert.deepEqual([r.stock_id, r.date, r.close, r.change_price, r.total_volume, r.buy_price, r.sell_price, r.volume_at_bid, r.volume_at_ask],
    ['2330', '2026-10-08 10:30:05', 1460, 10, 20000, 1455, 1460, 8000, 12000]);
  assert.equal(aggregateRow({ ...d, lastUpdated: at }).date, '2026-10-08 10:30:05', 'millisecond timestamps too');
  const shares = aggregateRow({ ...d, total: { ...d.total, tradeVolume: 20000000, tradeVolumeAtBid: 8000000, tradeVolumeAtAsk: 12000000 } });
  assert.deepEqual([shares.total_volume, shares.volume_at_bid, shares.volume_at_ask], [20000, 8000, 12000], 'shares converted to lots');
  const { change, ...noChange } = d;
  assert.equal(aggregateRow(noChange).change_price, 10, 'change derived from previous close');
  assert.equal(aggregateRow({ ...d, closePrice: null, lastPrice: null }), null);
  const tw = { tz: 'Asia/Taipei', lot: 1000 };
  assert.equal(fugle.stream.parse({ event: 'data', channel: 'aggregates', data: d }, tw).row.stock_id, '2330');
  assert.equal(fugle.stream.parse({ event: 'heartbeat', data: { time: 1 } }, tw), null);
  assert.equal(fugle.stream.parse({ event: 'data', channel: 'indices', data: d }, tw), null);
  assert.deepEqual(fugle.stream.subscribe(['2330']), { event: 'subscribe', data: { channel: 'aggregates', symbols: ['2330'] } });
  assert.deepEqual([fugle.stream.plans.basic.limit, fugle.stream.plans.developer.limit, fugle.stream.plans.advanced.limit], [5, 300, 2000]);
});

test('Alpha Vantage news: market suffix removed, optional single-symbol filter', () => {
  const body = { feed: [{ title: 'Earnings beat', url: 'https://news.example/1', source: 'Example', time_published: '20261009T143000', ticker_sentiment: [{ ticker: 'VOD.LON' }, { ticker: 'BP.LON' }] }] };
  const gb = marketProfile('GB');
  assert.deepEqual(parseNews(body, gb).map(r => [r.stock_id, r.date]), [['VOD', '2026-10-09 14:30:00'], ['BP', '2026-10-09 14:30:00']]);
  assert.deepEqual(parseNews(body, gb, 'BP').map(r => r.stock_id), ['BP']);
});

test('common helpers: HTTP errors carry pause codes; ROC dates; weekdays', () => {
  const auth = httpError('X', 401), quota = httpError('X', 429), other = httpError('X', 500);
  assert.ok(auth instanceof DataError && auth.code === 'auth' && auth.fatal);
  assert.ok(quota.code === 'quota' && quota.fatal);
  assert.ok(!other.code && !other.fatal);
  assert.equal(rocDate('1151008'), '2026-10-08'); assert.equal(rocDate('115/10/08'), '2026-10-08'); assert.equal(rocDate('x'), null);
  assert.deepEqual(weekdays('2026-10-09', '2026-10-13'), ['2026-10-09', '2026-10-12', '2026-10-13']);
});

test('monthly revenue: from the 11th, a source still missing last month counts as behind', async () => {
  const { revenueBehind } = await import('../lib/providers/index.mjs');
  const sep = [{ revenue_year: 2026, revenue_month: 9 }], oct = [...sep, { revenue_year: 2026, revenue_month: 10 }];
  assert.equal(revenueBehind(sep, '2026-11-10'), false);
  assert.equal(revenueBehind(sep, '2026-11-11'), true);
  assert.equal(revenueBehind(oct, '2026-11-11'), false);
  assert.equal(revenueBehind([{ revenue_year: 2026, revenue_month: 11 }], '2027-01-12'), true);
  assert.equal(revenueBehind([{ revenue_year: 2026, revenue_month: 12 }], '2027-01-12'), false);
  assert.equal(revenueBehind([], '2026-11-20'), true);
});

test('daily K: a primary source still missing the latest session falls back to another source that has it', async () => {
  const { dailyBehind, dailyAltUsable } = await import('../lib/providers/index.mjs');
  const days = (n, last) => Array.from({ length: n }, (_, i) => ({ date: i === n - 1 ? last : `2026-0${1 + Math.floor(i / 28)}-${String(1 + i % 28).padStart(2, '0')}`, close: 10 }));
  const stale = { price: days(160, '2026-12-09'), adjusted: days(160, '2026-12-09'), adjustedIsRaw: true };
  const fresh = { price: days(160, '2026-12-10'), adjusted: days(160, '2026-12-10'), adjustedIsRaw: true };
  assert.equal(dailyBehind(stale, '2026-12-10'), true);
  assert.equal(dailyBehind(fresh, '2026-12-10'), false);
  assert.equal(dailyBehind(stale, null), false);
  assert.equal(dailyAltUsable(stale, fresh, '2026-12-10'), true);
  assert.equal(dailyAltUsable(stale, stale, '2026-12-10'), false);
  // 筆數不足技術面所需時不採用
  assert.equal(dailyAltUsable(stale, { ...fresh, price: days(30, '2026-12-10') }, '2026-12-10'), false);
  // 首選有真正的還原股價（台股 FinMind）時，不拿只有原始價格的備援頂替
  assert.equal(dailyAltUsable({ ...stale, adjustedIsRaw: false }, fresh, '2026-12-10'), false);
});

test('research update passes the latest session to the daily source so it can fall back', async () => {
  const { fetchStock } = await import('../lib/research.mjs');
  let seen = null;
  const src = [{ keys: ['price', 'adjusted'], label: 'daily', fetch: async (id, from, to, session) => { seen = session; return { price: [{ date: '2026-12-10', close: 1 }], adjusted: [{ date: '2026-12-10', close: 1 }] }; } }];
  await fetchStock('COHR', {}, { cutoff: '2026-12-10', session: '2026-12-10', sources: src });
  assert.equal(seen, '2026-12-10');
});
