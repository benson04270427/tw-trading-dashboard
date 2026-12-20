# EquiLens architecture

```
Browser (desktop) ─▶ EquiLens Nexus  (Node, 127.0.0.1:4330) ─▶ data sources (TWSE/TPEx, FinMind, Fugle, Twelve Data, Alpha Vantage)
                         │  .local/ (config, groups, prices, records)          ─▶ AI service (Claude, OpenAI, Gemini, OpenAI-compatible)
Phone (PWA) ─▶ Cloudflare Tunnel ─▶ EquiLens Pocket (127.0.0.1:4340) ─▶ Nexus API (Pocket never touches data files)
```

Nexus is the only process that fetches or writes market data. Pocket is a thin, password-protected proxy with its own
mobile UI and Web Push relay. There is no database and no build step: plain ES modules on Node 22+ and in the browser.

## Nexus (`EquiLens-Nexus/`)

| Module | Role |
|---|---|
| `server.mjs` | HTTP server, API routes, schedulers (intraday monitor, close records, news push, AI report, daily update and its catch-up for a missed day, `catchupDue` in `lib/markets.mjs`; risk gauge catch-up for missed weekday slots, `riskCatchupDue`), market switching |
| `lib/config.mjs` | `.local/config.json`: market, language, enabled data sources and preferences, AI model, up/down colors, and remote access (Pocket connection mode and domains, push contact, desktop Cloudflare Access settings). Legacy installs and `remote.json` are migrated automatically |
| `lib/markets.mjs` | Market profiles: time zone, sessions (with lunch breaks), settle minutes, lot size, tick tables, price limits, symbol format, replay scales. All time / price rules come from here |
| `lib/secrets.mjs` | API keys via Windows DPAPI, macOS Keychain or Secret Service (file fallback); environment variables take priority |
| `lib/i18n.mjs` | Server-side translation with the same dictionaries as the UI; `UserError` marks messages safe to show |
| `lib/providers/` | Data sources and the capability router (see below) |
| `lib/research.mjs` | Per-stock research updates through the router (resumable, keeps old data on empty responses); bulk institutional data for sources that only offer whole-market days |
| `lib/engine.mjs` | Four-factor scoring; factors the current sources can't provide are excluded and weights renormalized |
| `lib/heatmap.mjs` | Sector heatmap from whole-market daily data, live snapshots or local research data |
| `lib/radar.mjs`, `lib/replay.mjs` | Intraday alerts and the per-minute time-machine recorder |
| `lib/sweeprec.mjs` | Whole-market sweep frames (Taiwan, TWSE MIS only): each movers sweep (every 90 s while the ranking is open, 3 min otherwise, market hours) is stored in the replay frame format in `.local/sweep/<date>.json` (2 trading days kept), so the intraday chart of stocks outside the research list/watchlist works after the close and until the next open |
| `lib/pricealerts.mjs` | Custom alerts: user rules per stock (price above/below, % up/down, projected volume ratio), checked on every snapshot or stream row; fires on the false→true crossing, one-time rules disable themselves, repeating rules re-arm with a 5-minute cooldown. Rules in `.local/price-alerts.json`; APIs `GET/POST /api/price-alerts`, `POST /api/price-alerts/delete` |
| `lib/warrants.mjs` | Warrant tracking (Taiwan, call warrants only, pure): FinMind warrant→underlying lookup (`TaiwanStockInfoWithWarrantSummary`, reused codes resolved by listing/last-trading date), TWSE `MI_INDEX` type 0999 and TPEx `tpex_warrant_daily_quts` quote parsing (`callWarrantQuotes` in `providers/twse.mjs`), issuer from the warrant name (the issuer head office's own warrants are excluded), per-branch aggregation by underlying (net amount, share of the underlying's call-warrant turnover, streaks; big-buy and consecutive-buy signals), and the per-stock warrant list. The broker watch queries `/taiwan_stock_warrant_trading_daily_report` once per tracked branch; APIs `GET /api/warrants?id=`, `GET /api/warrants/brokers?wid=&date=`; cache `.local/warrants/` |
| `lib/chipwatch.mjs` | Chip tracking (Taiwan, FinMind Sponsor): broker-branch tracking (one by-branch request per tracked branch after 18:30, `.local/broker-watch/<date>.json`, streaks; alerts for one-day dominance — net buying as a share of the day's volume plus a minimum amount — and multi-day accumulation as a share of total shares in custody) and the big-holder concentration ranking (whole-market shareholding table per week from the free TDCC open data CSV `getOD.ashx?id=1-5` via `providers/tdcc.mjs`, `.local/holders-all/<date>.json`, ~60 weeks kept; the watchlist/research/holdings get their previous 4 weeks backfilled once from the TDCC query page; 1- and 4-week change; works without FinMind Sponsor). APIs `/api/chipwatch*`, `/api/holders/rank*`; `POST /api/chipwatch/query` runs in the background (202) and the pages poll `GET /api/chipwatch?date=` for progress (`busy`, `query`) |
| `lib/stream.mjs` | Live-stream client (WebSocket): auth, per-channel batched subscriptions, heartbeat check, reconnect with backoff, events flushed in batches; `createStreamPool` spreads symbols over several connections |
| `lib/daytrade.mjs` | Day-trade engine (pure): per-stock state from trades / 1-minute bars / order book (or aggregates), VWAP, same-time volume baseline from the time machine, order-book imbalance, multi-timeframe score, three long opportunities and two risk alerts, exclusions, backfill, after-close evaluation and versioned review statistics |
| `lib/daytrade-context.mjs`, `lib/daytrade-history.mjs` | 30-session adjusted daily/minute history, completed 5m/60m aggregation, time-weighted full-depth book confirmation, watchlist history queue/cache |
| `lib/daytrade-market.mjs` | Day-trade market context (pure, record-only): per-index minute series (TAIEX / TPEx) fed from snapshot rows `001`/`101` or Fugle index candles, change, 15-minute change, time-weighted intraday average, breadth; tailwind / neutral / headwind and relative-strength rules; the `market` record stored with each signal and used to group the review |
| `lib/patterns.mjs`, `lib/pattern-service.mjs` | Pattern detection and the whole-market pattern snapshot. `GET /api/patterns` omits full bars but adds each stock's 90-session `[open, high, low, close]` bars (`ohlc`) and each match's range position (`zone`) so lists can draw thumbnails, plus per-stock chip notes (`chips`: 4-week 1,000-lot holder change from `holders-all/`, 20-day institutional net and foreign/trust streaks from `instflow/`; no extra requests) |
| `lib/pullback.mjs` | Pullback entries (pure): strength filter (1/3/6-month gain and cross-sectional rank), consolidation checks (higher lows, range contraction, 9/21-day EMA), support confluence (EMAs, AVWAP from the consolidation high, prior highs, unfilled gaps), trade plan, and a daily backtest (next-day break of the signal high, 3R partial, 9-day EMA exit). APIs `GET /api/pullback`, `GET`/`POST /api/pullback/backtest` (reads `cache/deep/long_*.json`, writes `pullback/backtest.json`) |
| `lib/shapes.mjs` | Pattern zones: zigzag swings and about 40 chart-pattern classifiers (bullish, bearish, neutral) over the pattern snapshot |
| `lib/grouprank.mjs` | Research-group ranking (turnover-weighted gain) |
| `lib/riskgauge.mjs` | Risk gauge (Taiwan, pure + fetch): six market indicators from FinMind (7 requests, ~420 days; anonymous quota when no key), one-year percentile scoring, weighted 0–100 risk, level and suggested exposure, 120-session history; `.local/risk/latest.json`, AI reading in `.local/risk/explain.json`. Updated 15:40 and 21:40 on weekdays; a level change adds a `risk` alert (pushed by Pocket). APIs `GET /api/risk`, `POST /api/risk/query`, `POST /api/risk/explain` |
| `lib/verdict.mjs` | Stock summary card (Taiwan, pure): limit-up/down state, previous-session pivot levels, 20-day institutional bars, margin; `GET /api/verdict?id=` (margin from FinMind, cached 30 min per stock) |
| `lib/zones.mjs` | Strategy zones (pure): Taiwan value/heating zones from value-screener rows (P/E sector percentile, monthly revenue MoM/YoY, PEG) and the closing heatmap; US zones from Finnhub fundamentals (`fundamentals` in `providers/finnhub.mjs`, cached in `zones/us-fund.json`). `runZones` after each research update writes `.local/zones/<date>.json`; `historyOf` builds per-stock entries. APIs `GET /api/zones`, `POST /api/zones/query`, `GET /api/zones/history?id=` |
| `lib/targets.mjs` | Price targets: per-broker targets extracted from 60 days of Google News RSS headlines (one recognised broker and one plausible price per headline, latest per broker), plus the Anue FactSet consensus (Taiwan) or Nasdaq `/analyst/{sym}/targetprice` consensus (US); 12-hour in-memory cache; `GET /api/targets?id=` |
| `lib/financials.mjs` | Financials and valuation river (pure): Taiwan quarters from FinMind statements (cash flow converted from year-to-date), US quarters from SEC companyfacts (3-month facts, YTD differences, annual minus three quarters; split-adjusted EPS) or Nasdaq financials; `buildRiver` five percentile multiples × trailing EPS / book value, weekly points |
| `lib/dividends.mjs` | Dividends (pure): FinMind dividend policy / results or Nasdaq dividends → events, yield, recovery days; TWSE/TPEx ex-rights notices → 30-day calendar for holdings and watchlist |
| `lib/ownership.mjs` | Ownership structure (pure, Taiwan): weekly 1,000+ lot holder share from the TDCC distribution (fetched by `providers/tdcc.mjs` from the free TDCC qryStock page, one request per stock-week, ~51 weeks available; weeks are kept forever in `.local/tdcc/<id>.json`, the latest 12 synchronously and the rest backfilled in the background; also used by the per-stock big-holder panel), monthly insider ratio from the saved director-holding files ÷ TDCC total shares, and the daily close; `GET /api/ownership?id=` |
| `lib/insiders.mjs` | Insiders (pure): TWSE/TPEx monthly director holdings (saved per month for month-over-month change) and daily transfer pre-filings; Nasdaq Form 4 trades |
| `lib/shorts.mjs` | Short interest (FinMind SBL / margin short balances, Nasdaq short interest) and peer tables (AI chain segment or sector; US sector peers with Finnhub fundamentals) |
| `lib/portfolio.mjs` | Portfolio check (pure): normalised holdings, P&L, weights, concentration warnings, one-year relative strength, exposure versus risk gauge, same-sector alternatives, stop/target alerts |
| `lib/backtest.mjs` | Backtest (pure): SuperTrend long trades from daily bars, fixed-hold trades from saved zone/pick lists priced by saved closing heatmaps, equal-weight daily equity curve, win rate, profit factor, max drawdown |
| `lib/contrarian.mjs` | Contrarian score (pure): CNN Fear & Greed, inverted risk-gauge factor percentiles and index-based fear (one-year position, 5-day return percentile) → score and exposure that rise with fear |
| `lib/macro.mjs` | Macro map (pure): ten-year seasonal projection (median and 25/75% quantiles of the following 40 sessions from the same calendar date), month statistics, rule-based events (FOMC schedule, revenue releases, settlements, earnings seasons). Index history from FinMind `TAIEX` or FRED `SP500` in `.local/macro/index.json`; optional LLM monthly outlook. APIs `GET /api/macro`, `POST /api/macro/query`, `POST /api/macro/explain` |
| `lib/picks.mjs` | Gainers/losers and daily picks (pure): `movers` from the latest closing heatmap (or the live heatmap when it covers ≥100 stocks), candidate pool (research, watchlist, AI chain, foreign/trust top-20 net buyers, most-traded gainers), rule-based `scoreStock` with reason strings, `choose` (top 5, ≤2 per chain/sector). `GET /api/movers`, `GET /api/picks`, `POST /api/picks/query`; `runPicks` runs after each research update, fetches two days of news for the top 12, stores `.local/picks/`, adds a `picks` alert |
| `lib/signal.mjs` | Signal panel (pure, any market, daily bars): SuperTrend(10, 3) flips as signals, ATR(14) 1.5× stop, 1.5/2.5/4R targets, day/week/month EMA alignment, ADX, ATR percentile, 20-day volume flow, confidence score, position sizing from `settings.signal` (`capital`, `riskPct`). `GET /api/signal?id=`, `POST /api/signal/settings`; after each research update `scanSignals` adds `signal` alerts for new signals on watchlist stocks (`.local/signal-seen.json`). UI `signalHTML` in the shared `public/riskvalue-ui.js` |
| `lib/riskgauge-us.mjs` | US risk gauge (pure + fetch): seven factors (VIX, VIX/VIX3M, HY OAS, 10Y 20-day bp change, broad dollar 20-day change, RSP−SPY 20-day relative return, S&P 500 trend) scored with the shared `scoreAt`/`assemble` in `riskgauge.mjs`; inputs from keyless FRED `fredgraph.csv` (5 series), Cboe history CSVs (VIX, VIX3M) and Nasdaq ETF history (RSP, SPY). The US instance refreshes at 08:40 and 20:40 Taipei time |
| `lib/aichain.mjs` | Hand-picked Taiwan AI supply-chain list grouped by chain position, electronics sector set and `scopeOf` used by the value screener's `scope` (`ai` default, `tech`, `all`; research-group stocks are added to `ai`) |
| `lib/valuescreen.mjs` | Value screener (Taiwan, pure): merges TWSE/TPEx open data from `providers/twse.mjs` `screenInputs` (8 requests) into per-stock rows, industry-relative P/E and P/B, estimated ROE, revenue growth and yield percentiles, three strategies; `.local/value/inputs.json`, refreshed after 18:40 on weekdays, and retried every 2 hours (weekends included) while its P/E date still lags the latest trading day (`valueRetryDue`). APIs `GET /api/value?strategy=&minTurnover=`, `POST /api/value/query`. UI shared by both apps in `public/riskvalue-ui.js` |
| `lib/llm.mjs`, `lib/report.mjs` | AI providers (structured JSON output) and the after-market report |
| `lib/instflow.mjs` | Institutional money map (Taiwan, pure): compact per-day files from whole-market institutional rows + whole-market daily quotes (`.local/instflow/<date>.json`, last 30 sessions, 2 requests per session via `institutionalAll` and `dailyAll`), sector aggregation by research group (multi-membership) or industry, 5-day flow vs 20-day normal quadrants, spike / side-flip insights, per-stock unusual net vs 20-day average, buy-weighted 20-day institutional cost and streaks. APIs `GET /api/instflow?date=&by=`, `POST /api/instflow/query` (background, 202), `GET /api/instflow/stock?id=`; the daily auto update fills the current day. Pocket proxies `api/instflow*` for its 籌碼 → 資金板塊 view and reads `instflow` from `/api/profile` |
| `lib/flows.mjs`, `lib/market-card.mjs`, `lib/insight.mjs` | Taiwan-specific modules built on FinMind datasets (institutional/options overview, report card, brokers, shareholding) |
| `lib/briefing.mjs`, `lib/newswatch.mjs` | Today's Brief (news, economic and earnings calendars) and news push (the data source's market news plus, for Taiwan, the cnyes news list via `lib/providers/cnyes.mjs`; the same article on both sources pushes once, a newly added source is recorded silently the first time) |
| `lib/scope.mjs`, `lib/watchgroups.mjs`, `lib/access.mjs` | Research groups, watchlist groups, Cloudflare Access JWT verification |

Front end (`public/`): `research-ui.js` (shared with Pocket: financials, river, dividends, insiders, short interest, peers, portfolio, backtest renderers), `portfolio.js` (portfolio and backtest pages), `app.js` (shell and pages), `setup.js` (setup wizard and system settings), `market.js`
(client-side market clock, colors and units), `i18n.js` (translation), plus page modules. `i18n.js`, `market.js`,
`insight-ui.js`, `report-card.js`, `flow-cards.js`, `save-image.js` and `intraday.js` are shared with Pocket as identical copies;
a test fails if they drift apart.

### Data source router

Every provider module (`lib/providers/*.mjs`) exports an object:

```js
{
  id, name, site, docs,
  markets: ['TW', ...],              // markets it covers
  key: 'required' | 'none', keyEnv,  // key requirement and environment-variable override
  interval,                          // minimum milliseconds between requests
  caps: { daily: 1, snapshot: 'paid', universe: ['US'], institutional: 'bulk', ... },
  snapshotMode: 'market' | 'symbols',// whole-market snapshot or per-symbol quotes
  stream: { url, plans, plan(info, setting), channels: { full, lite }, auth(key), subscribe(symbols, channel), batch, parse(msg, market) }, // optional live stream
  streamBackfill(id, ctx),           // REST catch-up after a reconnect (quote + 1-minute bars)
  async validate(key) { return { plan, tier: 'free' | 'paid' | 'sponsor', ... } },
  daily(id, from, to, ctx), snapshot(ids, ctx), ...   // one function per capability
}
```

Capability values: `1` available, `'paid'` / `'sponsor'` only when the verified tier allows it, an array limits it to
some markets, `'bulk'` (institutional) means research updates use whole-market days. `providers/index.mjs` picks a
provider per capability (preferred source first, then the enabled order), injects the key, interval and market into
`ctx`, and exposes `data.<capability>()` to the rest of the app. `capabilityMap()` tells the UI which features exist.
Two capabilities fall back to the next enabled provider: monthly `revenue` when the first source is still missing last
month after the 11th, and `daily` when the caller passes `opts.session` and the first source has not yet published that
session (research updates do; another source is used only if it has the session, enough rows, and real adjusted prices
whenever the first source had them).

Capability `heatAll` (latest-session whole-market close used only by the heatmap; earlier days come from the provider's own local record) lets the US instance build a whole-market heatmap without switching pattern screening to whole-market mode. Keyless providers added in this fork: `twsemis` (TWSE MIS real-time quotes, Taiwan, symbols-mode `snapshot`, 40 symbols per request plus TAIEX/TPEx as `001`/`101`) and `nasdaq` (nasdaq.com public API, US: `universe` with sectors, `daily`, symbols-mode `snapshot` 20 per request, `intraday` from the day chart). Key-based US providers: `finnhub` (news, market news, valuation), `fmp` (valuation; quarterly revenue on paid plans) and `sec` (SEC EDGAR companyfacts, quarterly revenue from calendar-aligned `CY####Q#` frames with Q4 derived from the annual value, IFRS `Revenue` for 20-F filers; its "key" is the user's contact email, sent only as the SEC-required User-Agent).

Capabilities: `universe, calendar, daily, adjusted, dailyAll, snapshot, stream, dayTrade, intraday, news, marketNews,
valuation, revenue, institutional, institutionalAll, brokers, holders, flows, futures, margin`.

`stream` (Fugle WebSocket) only drives the intraday radar and live board. During the session `server.mjs` opens it for
the watchlist first, then the research list, up to `stream.limit` for the verified plan, and refreshes the list when it
changes. Stream rows use the live-snapshot format plus `volume_at_bid` / `volume_at_ask`; the radar takes stream rows
for subscribed stocks and snapshot rows for the rest, and quotes use whichever row is newer. The heatmap and time machine
keep using snapshots. The key is sent only in the auth message, never in the URL.

Day-trade monitoring (Taiwan): with day-trade monitoring on and enough subscriptions (e.g. Fugle Advanced), the stream
runs in full mode — trades, 1-minute bars and order book per stock, split over two connections by sorted symbol — and
`lib/daytrade.mjs` turns the events into snapshot rows (so the radar and board keep working) plus scores and signals.
Otherwise it runs in lite mode (aggregates). `auto` plan tries full mode and falls back to lite for the day when the
subscriptions come up short. Pre-market data comes from the `dayTrade` capability (FinMind: day-trade list,
suspensions, sell-first bans, reference prices) and TWSE/TPEx disposition lists. After a reconnect (or a mid-session
start) every stock is backfilled through `streamBackfill` before it can signal again. Signals go to the radar
(`dt-*` alert types) and push; after the close they are evaluated against 1-minute bars and stored in
`.local/daytrade/<date>.json`. APIs: `GET /api/daytrade`, `GET /api/daytrade/review`, `POST /api/daytrade/settings`.
V2 scans all research groups plus the watchlist by default (`scope: watchlist` limits it to the watchlist). Full mode prioritizes the watchlist; missing history, incomplete candles, stale books or failed backfill pause entry alerts. Risk alerts bypass entry scores and continue until 13:25. See the linked guide for exact defaults and limitations.
Market context (record only): every signal stores a `market` record for its own index — TAIEX for listed stocks, TPEx
for OTC stocks — taken from the snapshot index rows every 10 seconds (no extra requests); when the snapshot has no index
rows for 90 seconds, or a mid-session start misses the open, the server polls Fugle index quote + 1-minute candles at most
once a minute per index. `GET /api/daytrade` returns the current `market` state; `GET /api/daytrade/review` groups v2 long
signals by regime and relative strength. Scores, thresholds and alerts do not use it.
Details and formulas: [DAYTRADE.zh-TW.md](DAYTRADE.zh-TW.md), [features/daytrade-market.md](features/daytrade-market.md).

All providers return the internal row format (FinMind field names, so scoring and patterns work unchanged):

| Data | Row |
|---|---|
| Daily bar | `{ date, stock_id, open, max, min, close, Trading_Volume (shares), Trading_money, spread }` |
| Live snapshot | `{ stock_id, date 'YYYY-MM-DD HH:MM:SS' (market time), open, high, low, close, change_price, total_volume (display units), total_amount, yesterday_volume, buy_price, sell_price }` |
| Minute bar | `[HH:MM (start), open, high, low, close, volume (display units)]` |
| News | `{ date, stock_id, title, link, source }` |
| Valuation / revenue | `{ date, PER, PBR, dividend_yield }` / `{ date, revenue_year, revenue_month or revenue_quarter, revenue }` |

Errors are `DataError` with `code` `auth`, `quota` or `plan`, which the schedulers use to pause automatic requests.

### Storage

`EquiLens-Nexus/.local/` (or `EQUITY_DATA_DIR`): `config.json`, `settings.json`, `groups.json`, `watchlist.json`,
`universe.json`, `stocks/<symbol>.json`, `heatmap-*.json`, `replay/`, `alerts-*.json`, `reports/`, key files
(`*.dpapi` etc.). When the market is switched, the market-specific files move to `.local/markets/<MARKET>/` and the
target market's files move back.

## Pocket (`EquiLens-Pocket/`)

`server.mjs` serves the PWA and proxies `/m/api/*` to Nexus after password login (`lib/auth.mjs`). It relays new radar,
news and report events as Web Push notifications (`lib/push.mjs`, RFC 8291/8292 with Node's crypto). The interface
language, market profile, colors and remote-access settings come from Nexus `/api/profile`; translations are served from
Nexus `/locales/`.

Remote access (`lib/remote.mjs`): Pocket binds to `127.0.0.1`, so every external request arrives through a local tunnel or
reverse proxy. The connection mode chosen in Nexus (`auto`, `cloudflare-quick`, `cloudflare-named`, `custom`, `off`) decides
which hosts are allowed (the domains entered in Nexus, plus `*.trycloudflare.com` only for quick tunnels) and which headers
are trusted for the client IP and HTTPS (`CF-Connecting-IP` / `CF-Visitor` for Cloudflare, `X-Real-IP` or the last
`X-Forwarded-For` entry / `X-Forwarded-Proto` for a self-managed proxy). The latest settings are cached in
`.local/remote-cache.json`; an unknown host triggers at most one settings refresh every 15 seconds. The start scripts read
the same mode to decide whether to run `cloudflared`.

## Extending

**Add a data source** – create `lib/providers/<id>.mjs` following the shape above, register it in `PROVIDERS` in
`lib/providers/index.mjs`, add a description in `public/setup.js` (`PROVIDER_NOTES`), add tests with mocked responses,
and translate any new strings.

**Add a market** – add an entry to `MARKETS` in `lib/markets.mjs` (time zone, sessions, lot, ticks, limits, symbol
regex, replay scales, liquidity threshold), map it in the providers that cover it (e.g. Twelve Data `VENUE`), and
optionally add `data/templates/<MARKET>.json` sample groups.

**Add an AI service** – add it to `LLM_INFO`, `generateJSON` and `listModels` in `lib/llm.mjs`, and to
`LLM_PROVIDERS` in `lib/config.mjs`.

**Add a language** – add `public/locales/<lang>.json` (keys are the Traditional Chinese source strings, `{name}` /
`{0}` placeholders must match), add the code to `LANGUAGES` in `lib/config.mjs` and the language pickers in
`public/setup.js`, then run `node tools/i18n-keys.mjs --missing <lang>` until it reports 0. The UI translates text
nodes and `placeholder` / `title` / `aria-label` automatically; mark user data with `translate="no"`.

README screenshots live in `docs/images/` and are regenerated with `EquiLens-Nexus/tools/screenshots/` (synthetic sample data, a fixed clock and no outbound requests; see its README).

## Tests

`npm test` in each component. Nexus tests cover scoring, patterns, heatmap, radar, replay, providers' row handling,
market rules, the setup and market-switch APIs (on a temporary data folder and port), secrets and translations.
