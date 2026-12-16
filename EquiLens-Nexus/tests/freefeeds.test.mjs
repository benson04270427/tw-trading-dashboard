import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMis } from '../lib/providers/twsemis.mjs';
import { parseHistorical, historicalPath, parseWatchlist, parseChart, money } from '../lib/providers/nasdaq.mjs';

test('twse mis: stock and index rows', () => {
  const body = { rtcode: '0000', msgArray: [
    { c: '2330', ex: 'tse', d: '20261022', t: '13:30:00', z: '2385.0000', y: '2420.0000', o: '2435.0000', h: '2435.0000', l: '2385.0000', v: '22651', a: '2390.0000_2395.0000_', b: '2385.0000_2380.0000_' },
    { c: '6664', ex: 'otc', d: '20261022', t: '13:30:00', z: '-', trade: { z: '330.0000' }, y: '348.0000', o: '348.0000', h: '355.0000', l: '330.0000', v: '375' },
    { tv: '-', s: '-', c: '', z: '-' },
    { c: 't00', ex: 'tse', d: '20261022', t: '13:33:00', z: '46041.43', y: '46887.77', o: '46942.75', h: '47332.18', l: '46041.43', m: '11818813' },
  ] };
  const r = parseMis(body), tsmc = r.find(x => x.stock_id === '2330'), q = r.find(x => x.stock_id === '6664'), ix = r.find(x => x.stock_id === '001');
  assert.equal(r.length, 3);
  assert.equal(tsmc.close, 2385); assert.equal(tsmc.change_price, -35); assert.equal(tsmc.total_volume, 22651); assert.equal(tsmc.date, '2026-10-22 13:30:00'); assert.equal(tsmc.buy_price, 2385);
  assert.equal(q.close, 330); assert.equal(q.change_price, -18);
  assert.equal(ix.close, 46041.43); assert.equal(ix.total_volume, null); assert.equal(ix.total_amount, null); // m 是成交張數，不是金額
});

test('nasdaq: historical, quotes and chart', () => {
  // todate 不含當天：多查一天
  assert.equal(historicalPath('INTC', '2026-11-01', '2026-11-18'), '/quote/INTC/historical?assetclass=stocks&fromdate=2026-11-01&todate=2026-11-20&limit=9999');
  assert.match(historicalPath('INTC', '2026-11-01', '2026-11-25'), /todate=2026-11-30&/); // 感恩節前一天：跳過休市日
  assert.match(historicalPath('INTC', '2026-11-01', '2026-11-20'), /todate=2026-11-24&/); // 週五：跳過週末
  assert.match(historicalPath('BRK.B', '2026-11-01', '2026-11-30'), /todate=2026-12-02&/);
  assert.equal(money('$1,207.82'), 1207.82); assert.equal(money('-12.51%'), -12.51); assert.equal(money('N/A'), null);
  const h = parseHistorical({ tradesTable: { rows: [{ date: '10/22/2026', close: '$207.82', volume: '12,538,390', open: '$223.15', high: '$224.56', low: '$204.38' }, { date: '10/21/2026', close: '$237.53', volume: '5,000,001', open: '$240.44', high: '$243.6357', low: '$232.8616' }] } }, 'COHR');
  assert.deepEqual(h.map(x => x.date), ['2026-10-21', '2026-10-22']); assert.equal(h[1].spread, -29.71); assert.equal(h[1].max, 224.56); assert.equal(h[1].Trading_Volume, 12538390);
  const q = parseWatchlist([{ symbol: 'COHR', lastSalePrice: '$207.82', netChange: '-29.71', percentageChange: '-12.51%', lastTradeTimestampDateTime: '2026-10-22T00:00:00', volume: '12,538,425', previousClosePrice: 237.53, openingPrice: 224.56, marketStatus: 'Market Closed' }], new Date('2026-10-23T06:00:00Z'));
  assert.equal(q[0].stock_id, 'COHR'); assert.equal(q[0].close, 207.82); assert.equal(q[0].change_price, -29.71); assert.equal(q[0].date, '2026-10-22 16:00:00'); assert.equal(q[0].open, 224.56);
  // 盤後時段：netChange 是盤後漲跌，今日漲跌要用收盤－昨收；盤中照用 netChange
  // 盤後時段 lastSalePrice 是盤後成交價：收盤＝lastSalePrice－netChange（2026-11-13 LITE 收盤 596.62、-4.49%）
  const ah = parseWatchlist([{ symbol: 'LITE', lastSalePrice: '$591.11', netChange: '-5.51', percentageChange: '-0.92%', lastTradeTimestampDateTime: '2026-11-13T16:14:17.78-05:00', volume: '100', previousClosePrice: 624.65, marketStatus: 'After Hours' }], new Date('2026-11-13T21:15:00Z'));
  assert.equal(ah[0].close, 596.62); assert.equal(ah[0].change_price, -28.03); assert.equal(ah[0].change_rate, -4.49);
  const op = parseWatchlist([{ symbol: 'MRVL', lastSalePrice: '$150', netChange: '8.80', percentageChange: '6.23%', lastTradeTimestampDateTime: '2026-11-09T11:00:00', volume: '100', previousClosePrice: '$141.20', marketStatus: 'Market Open' }], new Date('2026-11-09T16:00:00Z'));
  assert.equal(op[0].change_price, 8.8); assert.equal(op[0].change_rate, 6.23);
  // 收盤後狀態還是 Market Open、但最新成交已是盤後（16:04）：收盤＝成交價－netChange，漲跌用收盤－昨收
  const late = parseWatchlist([{ symbol: 'INTC', lastSalePrice: '$55.4208', netChange: '+0.2508', percentageChange: '+0.45%', lastTradeTimestampDateTime: '2026-11-17T16:04:10.1-05:00', volume: '100', previousClosePrice: 55.47, marketStatus: 'Market Open' }], new Date('2026-11-17T21:04:30Z'));
  assert.equal(late[0].close, 55.17); assert.equal(late[0].change_price, -0.3); assert.equal(late[0].change_rate, -0.54); assert.equal(late[0].date, '2026-11-17 16:00:00');
  // 收盤後狀態是 Market Open、成交時間也還沒過 16:01，但成交價已是盤後價、netChange 是盤後漲跌（2026-11-23 16:04 MRVL）
  const odd = parseWatchlist([{ symbol: 'MRVL', lastSalePrice: '$144.48', netChange: '-0.26', percentageChange: '-0.18%', lastTradeTimestampDateTime: '2026-11-23T16:00:00', volume: '100', previousClosePrice: 122.28, marketStatus: 'Market Open' }], new Date('2026-11-23T21:04:25Z'));
  assert.equal(odd[0].close, 144.74); assert.equal(odd[0].change_rate, 18.37); assert.equal(odd[0].date, '2026-11-23 16:00:00');
  // 同一時間還沒有盤後成交的個股（成交價－netChange＝昨收）照用成交價（LITE 544.38、+18.2%）
  const flat = parseWatchlist([{ symbol: 'LITE', lastSalePrice: '$544.38', netChange: '+83.84', percentageChange: '+18.20%', lastTradeTimestampDateTime: '2026-11-23T16:00:00', volume: '100', previousClosePrice: 460.54, marketStatus: 'Market Open' }], new Date('2026-11-23T21:04:25Z'));
  assert.equal(flat[0].close, 544.38); assert.equal(flat[0].change_rate, 18.2);
  // 收盤後 previousClosePrice 已換成今日收盤（2026-11-30 16:04 GLW）：昨收改用盤中看到的值，收盤用報價的「昨收」
  const memo = { day: '', by: new Map() };
  parseWatchlist([{ symbol: 'GLW', lastSalePrice: '$108.5', netChange: '+3.42', percentageChange: '+3.25%', lastTradeTimestampDateTime: '2026-11-30T15:58:00', volume: '100', previousClosePrice: 105.08, marketStatus: 'Market Open' }], new Date('2026-11-30T20:58:00Z'), memo);
  const rolled = parseWatchlist([{ symbol: 'GLW', lastSalePrice: '$108.91', netChange: '+0.29', percentageChange: '+0.27%', lastTradeTimestampDateTime: '2026-11-30T16:00:00', volume: '100', previousClosePrice: 108.62, marketStatus: 'Market Open' }], new Date('2026-11-30T21:04:00Z'), memo);
  assert.equal(rolled[0].close, 108.62); assert.equal(rolled[0].change_rate, 3.37); assert.equal(rolled[0].date, '2026-11-30 16:00:00');
  // 沒有盤中紀錄（例如收盤後才啟動）時照舊
  assert.equal(parseWatchlist([{ symbol: 'GLW', lastSalePrice: '$108.91', netChange: '+0.29', lastTradeTimestampDateTime: '2026-11-30T16:00:00', previousClosePrice: 108.62, marketStatus: 'Market Open' }], new Date('2026-11-30T21:04:00Z'), { day: '', by: new Map() })[0].close, 108.91);
  const c = parseChart({ chart: [{ x: Date.parse('2026-10-22T04:00:00Z'), y: 224.45 }, { x: Date.parse('2026-10-22T09:30:00Z'), y: 223.1 }, { x: Date.parse('2026-10-22T15:59:00Z'), y: 208 }] }, '2026-10-22');
  assert.deepEqual(c.map(x => x[0]), ['09:30', '15:59']);
});

import { parseNews as fhNews, parseMetric } from '../lib/providers/finnhub.mjs';
import { parseIncome } from '../lib/providers/fmp.mjs';
test('finnhub and fmp parsers', () => {
  const n = fhNews([{ datetime: 1792680000, headline: 'Coherent falls', url: 'https://x/a', source: 'Reuters', related: 'COHR' }, { headline: '' }], 'America/New_York', 'COHR');
  assert.equal(n.length, 1); assert.equal(n[0].stock_id, 'COHR'); assert.match(n[0].date, /^2026-10-2\d \d\d:\d\d:\d\d$/);
  assert.deepEqual(parseMetric({ metric: { peTTM: 56.3, pbQuarterly: 4.2, currentDividendYieldTTM: 0 } }, 'COHR', '2026-10-22'), [{ date: '2026-10-22', stock_id: 'COHR', PER: 56.3, PBR: 4.2, dividend_yield: 0 }]);
  assert.deepEqual(parseMetric({}, 'X', 'd'), []);
  const q = parseIncome([{ date: '2026-06-30', period: 'Q4', fiscalYear: '2026', revenue: 1.6e9, filingDate: '2026-08-15' }, { date: '2025-12-31', period: 'FY', fiscalYear: '2025', revenue: 6e9 }], 'COHR');
  assert.equal(q[1].revenue_quarter, 4); assert.equal(q[0].revenue_quarter, 4); assert.equal(q[1].create_time, '2026-08-15');
});

import { parseFacts } from '../lib/providers/sec.mjs';
test('SEC EDGAR companyfacts → 季營收（合併標籤、第 4 季由全年扣前三季）', () => {
  const v = (start, end, val, filed = end) => ({ start, end, val, filed });
  const facts = { facts: { 'us-gaap': {
    Revenues: { units: { USD: [v('2022-01-01', '2022-03-31', 1)] } },
    RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: [
      v('2024-01-01', '2024-03-31', 100), v('2024-04-01', '2024-06-30', 110), v('2024-07-01', '2024-09-30', 120),
      v('2024-01-01', '2024-12-31', 460), v('2024-01-01', '2024-06-30', 210), v('2025-01-01', '2025-03-31', 139, '2025-04-30'), v('2025-01-01', '2025-03-31', 140, '2025-07-30')] } } } } };
  const rows = parseFacts(facts, 'COHR');
  assert.deepEqual(rows.map(r => [r.revenue_year, r.revenue_quarter, r.revenue]), [[2022, 1, 1], [2024, 1, 100], [2024, 2, 110], [2024, 3, 120], [2024, 4, 130], [2025, 1, 140]]);
  assert.equal(rows[0].stock_id, 'COHR');
  assert.deepEqual(parseFacts({ facts: { 'ifrs-full': { Revenue: { units: { USD: [v('2025-04-01', '2025-06-30', 50)] } } } } }, 'NBIS').map(r => r.revenue), [50]);
  assert.deepEqual(parseFacts({}, 'X'), []);
});
test('SEC EDGAR：6 月結帳的公司，換標籤後的季度與年報推得的第 4 季', () => {
  const v = (start, end, val) => ({ start, end, val, filed: end });
  const facts = { facts: { 'us-gaap': {
    RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: [v('2024-12-29', '2025-03-29', 425), v('2024-06-30', '2025-06-28', 1645), v('2025-06-29', '2026-06-27', 3014)] } },
    RevenueFromContractWithCustomerIncludingAssessedTax: { units: { USD: [v('2025-06-29', '2025-09-27', 534), v('2025-09-28', '2025-12-27', 665), v('2025-06-29', '2026-03-28', 2007), v('2025-12-28', '2026-03-28', 808), v('2025-06-29', '2026-06-27', 3014)] } } } } };
  assert.deepEqual(parseFacts(facts, 'LITE').map(r => [r.revenue_year, r.revenue_quarter, r.revenue]), [[2025, 1, 425], [2025, 3, 534], [2025, 4, 665], [2026, 1, 808], [2026, 2, 1007]]);
});

import { nyseCalendar, nyseHolidays, screenerSession, screenerRows, sameCloses, historicalSession, SECTOR_ZH } from '../lib/providers/nasdaq.mjs';
test('Nasdaq：篩選器仍是本機已存那天的資料時不當成新的一天', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ symbol: 'S' + i, lastsale: '$' + (100 + i), marketCap: String(1e9 * (30 - i)) }));
  const same = rows.map(r => ({ stock_id: r.symbol, close: Number(r.lastsale.slice(1)) }));
  assert.equal(sameCloses(rows, same), true);
  const moved = same.map((r, i) => ({ ...r, close: i < 5 ? r.close : r.close + 1 }));
  assert.equal(sameCloses(rows, moved), false);
  assert.equal(sameCloses(rows.slice(0, 10), same), false); // 可比對的檔數太少不下結論
});
test('Nasdaq：紐約證交所休市日與交易日曆', () => {
  assert.deepEqual([...nyseHolidays(2027)].sort(), ['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
  assert.deepEqual(nyseCalendar('2026-07-01', '2026-07-07'), ['2026-07-01', '2026-07-02', '2026-07-06', '2026-07-07']);
});
test('Nasdaq 篩選器：判斷資料日期、轉成熱浪圖行情', () => {
  const rows = [{ symbol: 'AAPL', lastsale: '$348.22', netchange: '4.23', volume: '46899225', marketCap: '1', sector: 'Technology' }, { symbol: 'MSFT', lastsale: '$500.00', netchange: '-1', volume: '100' }, { symbol: 'BRK/B', lastsale: '$1', netchange: '0', volume: '5' }];
  const cal = ['2026-10-21', '2026-10-22', '2026-10-23'];
  const live = [{ symbol: 'AAPL', lastSalePrice: '$347.26', previousClosePrice: '$348.22', lastTradeTimestampDateTime: '2026-10-23T12:11:55-04:00' }, { symbol: 'MSFT', lastSalePrice: '$498', previousClosePrice: '$500.00', lastTradeTimestampDateTime: '2026-10-23T12:11:55-04:00' }];
  assert.equal(screenerSession(rows, live, cal, '2026-10-23'), '2026-10-22'); // 盤中：篩選器是昨收
  const closed = [{ symbol: 'AAPL', lastSalePrice: '$348.22', previousClosePrice: '$344', lastTradeTimestampDateTime: '2026-10-22T16:00:00-04:00' }];
  assert.equal(screenerSession(rows, closed, cal, '2026-10-23'), '2026-10-22'); // 盤前：最新成交即昨收
  // 盤前（Pre Market）：成交日是今天，previousClosePrice 仍是前前一日收盤、lastSalePrice 是盤前價，都對不上篩選器
  const pre = [{ symbol: 'AAPL', lastSalePrice: '$348.00', previousClosePrice: 343.99, lastTradeTimestampDateTime: '2026-10-23T09:16:53.74-04:00', marketStatus: 'Pre Market' }];
  assert.equal(screenerSession(rows, pre, cal, '2026-10-23'), '2026-10-22');
  // 收盤前（例如假日後凌晨）報價成交日已換成今天、價格仍是前一交易日收盤：不可當成今天
  const midnight = [{ symbol: 'AAPL', lastSalePrice: '$348.22', previousClosePrice: '$344', lastTradeTimestampDateTime: '2026-10-23T00:00:00-04:00', marketStatus: 'Closed' }];
  assert.equal(screenerSession(rows, midnight, cal, '2026-10-23'), '2026-10-23');
  assert.equal(screenerSession(rows, midnight, cal, '2026-10-23', '00:00'), '2026-10-22');
  assert.equal(screenerSession(rows, [], cal, '2026-10-23', '09:15'), '2026-10-22');
  assert.equal(screenerSession(rows, midnight, cal, '2026-10-23', '16:05'), '2026-10-23');
  // 收盤後：篩選器仍是前一交易日、報價的昨收已換成今日收盤、成交價是盤後價，三種比對都對不上 → 無法判斷（2026-11-30 16:20）
  const rolledQ = [{ symbol: 'AAPL', lastSalePrice: '$350.10', previousClosePrice: '$351', lastTradeTimestampDateTime: '2026-10-23T16:20:00-04:00', marketStatus: 'After Hours' }];
  assert.equal(screenerSession(rows, rolledQ, cal, '2026-10-23', '16:20'), null);
  // 晚上：篩選器已是今天（收盤 348.22、漲跌 4.23）、成交價是盤後價、昨收 343.99 ＝ 篩選器收盤－漲跌 → 今天
  const night = [{ symbol: 'AAPL', lastSalePrice: '$347.50', previousClosePrice: '$343.99', lastTradeTimestampDateTime: '2026-10-23T19:59:00-04:00', marketStatus: 'After Hours' }];
  assert.equal(screenerSession(rows, night, cal, '2026-10-23', '20:30'), '2026-10-23');
  const r = screenerRows(rows, '2026-10-22');
  assert.equal(r.length, 3); assert.equal(r[0].Trading_money, 46899225 * 348.22); assert.equal(r[2].stock_id, 'BRK.B');
  assert.equal(SECTOR_ZH.Technology, '科技');
});
test('SEC EDGAR：銀行的 RevenuesNetOfInterestExpense 也算營收', () => {
  const v = (start, end, val) => ({ start, end, val, filed: end });
  const facts = { facts: { 'us-gaap': { Revenues: { units: { USD: [v('2020-07-01', '2020-09-30', 18862)] } }, RevenuesNetOfInterestExpense: { units: { USD: [v('2026-07-01', '2026-09-30', 21400)] } } } } };
  assert.deepEqual(parseFacts(facts, 'WFC').map(r => [r.revenue_year, r.revenue_quarter, r.revenue]), [[2020, 3, 18862], [2026, 3, 21400]]);
});

test('美股篩選器日期：以大型股日 K 辨認，開盤前不再把前前一天當成前一交易日（2026-12-02）', () => {
  const cal = nyseCalendar('2026-11-20', '2026-12-02');
  const k = (a, b, c) => [{ date: '2026-11-27', close: a }, { date: '2026-11-30', close: b }, { date: '2026-12-01', close: c }];
  const hist = { AAPL: k(100, 102, 101), MSFT: k(400, 410, 405), NVDA: k(180, 190, 185), AMZN: k(220, 221, 222) };
  const row = (symbol, lastsale, netchange) => ({ symbol, lastsale: `$${lastsale}`, netchange: String(netchange) });
  // 篩選器仍是 11/30：收盤＝11/30、收盤－漲跌＝11/27
  assert.equal(historicalSession([row('AAPL', 102, 2), row('MSFT', 410, 10), row('NVDA', 190, 10), row('AMZN', 221, 1)], hist, cal), '2026-11-30');
  // 篩選器是 12/01，日 K 已收錄
  assert.equal(historicalSession([row('AAPL', 101, -1), row('MSFT', 405, -5), row('NVDA', 185, -5), row('AMZN', 222, 1)], hist, cal), '2026-12-01');
  // 篩選器是 12/02、日 K 只到 12/01：收盤－漲跌＝12/01 收盤 → 下一個交易日
  assert.equal(historicalSession([row('AAPL', 103, 2), row('MSFT', 400, -5), row('NVDA', 186, 1), row('AMZN', 230, 8)], hist, cal), '2026-12-02');
  // 對不上任何一天：不存檔
  assert.equal(historicalSession([row('AAPL', 150, 1), row('MSFT', 300, 1), row('NVDA', 90, 1), row('AMZN', 50, 1)], hist, cal), null);
  // 日 K 不足 3 檔：改用報價比對
  assert.equal(historicalSession([row('AAPL', 102, 2)], { AAPL: hist.AAPL }, cal), undefined);
});
