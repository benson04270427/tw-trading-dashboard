# EquiLens (衡析) · Taiwan stock trading dashboard

**A self-hosted Taiwan stock trading dashboard and research desk (tw-trading-dashboard).** EquiLens runs on your own computer: it ranks the companies you choose to
research, shows where money is flowing, watches the market during the session, recognizes chart patterns and
writes an after-market report with the AI model of your choice. You bring your own data sources and API keys;
nothing is sent to anyone else.

[繁體中文說明](README.zh-TW.md) · [Feature guides (zh-TW)](docs/features/README.md) · [Changelog (zh-TW)](docs/CHANGELOG.zh-TW.md) · [Architecture](docs/ARCHITECTURE.md) · [Day-trade monitoring (zh-TW)](docs/DAYTRADE.zh-TW.md)

> EquiLens is a research tool. Scores rank research, they are not trading signals, price targets or return
> predictions. Nothing here is investment advice.

![Research overview: four-factor scores, 30-day sparklines and group pulse](docs/images/desktop-overview.webp)

<sub>All screenshots use synthetic sample data, not real market data. The interface is shown in Traditional Chinese; English is also available.</sub>

---

## What's inside

| Component | What it is | Default address |
|---|---|---|
| **EquiLens Nexus** (`EquiLens-Nexus/`) | The desktop app and the only data engine: research scores, sector heatmap, intraday radar, pattern scanner, AI report, settings | http://127.0.0.1:4330 |
| **EquiLens Pocket** (`EquiLens-Pocket/`) | Optional mobile web app (PWA) that reads from Nexus, protected by a password, reachable from your phone through a Cloudflare Tunnel; supports push notifications | http://127.0.0.1:4340 |

Both servers bind to `127.0.0.1` only. Your settings, research groups and cached market data live in each
component's `.local/` folder; API keys are encrypted by the operating system (see [Security](#security)).

### Features

- **Research overview** – a four-factor score (technical, institutional flows, topic evidence, industry trend) for every
  stock in *your* research groups, with transparent reasons, missing-data handling and an effective-weight disclosure.
- **Sector heatmap** – turnover-sized, change-colored treemap of the whole market (or of your research groups when the
  data source has no whole-market data), live during the session, with a per-minute **time machine** replay.
- **Institutional money map** (Taiwan) – whole-market institutional net buying × close over the last 21 trading days:
  sector quadrants (surge / rotation / wait / ebb), where the money goes, unusual heavy buying and selling, and the
  institutional / foreign / trust 20-day average buy price and deviation for your watchlist.
- **Intraday radar** – volume spikes, surges and plunges, price-limit touches, pattern entries and stop breaks for your
  watchlist and research groups, plus a live board with daily / 5-minute candles. **Custom alerts** let you set price,
  % change or projected-volume conditions on any stock; they are pushed to your phone when met (one-time or repeating). With a Fugle key the radar runs on a
  WebSocket live stream (watchlist first, up to your plan's limit) instead of periodic snapshots.
- **Day-trade monitoring** (Taiwan, FinMind + Fugle) – Watchlist alerts combine the previous 30 daily candles,
  completed 60-minute and 5-minute candles, same-slot historical volume and a continuous live five-level book window.
  Three long setups are accompanied by weakness and reference-stop alerts; risk alerts continue after the entry cutoff.
  Missing history, stale data or an incomplete feed pause confirmation. Each stock shows its evidence and readiness;
  v1/v2 after-close outcome statistics remain separate. See [the rules and limitations](docs/DAYTRADE.zh-TW.md).
  Each signal also records the state of its own index (TAIEX for listed stocks, TPEx for OTC stocks: change, 15-minute
  change, position against the intraday average) and the stock's relative strength; the review groups outcomes by
  tailwind / neutral / headwind and stronger / weaker than the market. This is recorded only — scores, thresholds and
  alerts are unchanged ([details, zh-TW](docs/features/daytrade-market.md)).
- **Group ranking** – your research groups ranked by turnover-weighted gain, with daily close records.
- **Pattern scanner** – 10 classic patterns over 90 sessions with conditional entry and stop levels; every row has a
  90-session candlestick thumbnail marking the pattern range, neckline, support and pivots, with the reason it was classified.
- **Pattern zones** (Taiwan tech stocks; US AI supply chain, holdings and watchlist) – stocks grouped into about 40 chart patterns (support/resistance, trendlines, double bottoms/tops, head and shoulders, triangles, wedges, flags, channels, rounding and cup patterns, harmonics), each marked bullish, bearish or neutral.
- **Pullback entries** (Taiwan whole market; US AI supply chain, holdings and watchlist) – strong stocks (up more than 30% over 1, 3 or 6 months) that are consolidating back at support where the 9/21/50-day EMAs, AVWAP, prior highs or gaps converge, with trigger, stop, 3R/5R levels and position size, plus a backtest on the long daily history stored locally.
- **Strategy zones** (Taiwan and US) – daily value and heating zones saved with history; the chart window's Strategy tab marks each stock's entries. See [docs/features/strategy-zones.md](docs/features/strategy-zones.md).
- **Price targets** (Taiwan and US) – FactSet consensus via Anue for Taiwan, analyst consensus via Nasdaq for the US, with a 12-month target range chart. See [docs/features/price-targets.md](docs/features/price-targets.md).
- **Financials and valuation river** (Taiwan and US) – 12 quarters of revenue, margins, EPS, ROE, free cash flow and debt ratio, plus a five-year P/E (and P/B for Taiwan) multiple river with fair-value levels. See [docs/features/financials.md](docs/features/financials.md).
- **Ownership structure** (Taiwan) – chart-window "Holders" tab plotting the price with the weekly share held by 1,000+ lot holders and the monthly insider ownership ratio. See [ownership](docs/features/ownership.md).
- **Dividends, insiders, short interest and peers** (Taiwan and US) – chart-window tabs for dividend history and recovery days (US stocks not listed on Nasdaq, such as NYSE names, fall back to quarterly dividends declared in SEC filings, without ex-dates), director holdings and transfer filings (Taiwan) or Form 4 trades (US), securities-lending and margin short balances or short interest, and a peer valuation table. See [dividends](docs/features/dividends.md), [insiders](docs/features/insiders.md), [short interest](docs/features/short-interest.md), [peers](docs/features/peers.md).
- **Portfolio check** (Taiwan and US) – enter cost and shares to see P&L, weights, concentration, strength versus the index, exposure versus the risk gauge, same-sector alternatives and a 30-day ex-dividend calendar, with stop/target alerts. Holdings stay on your computer. See [docs/features/portfolio.md](docs/features/portfolio.md).
- **Backtest** (Taiwan and US) – win rate, average return and max drawdown for the ATR trailing line, value/heating zones and daily picks. See [docs/features/backtest.md](docs/features/backtest.md).
- **Macro map** (Taiwan and US) – recent index, a ten-year seasonal projection with range, and the next three months' statistics and key events. See [docs/features/macro-map.md](docs/features/macro-map.md).
- **Gainers/losers and daily picks** (Taiwan and US) – the home page shows the whole market's top 20 gainers and losers and five daily picks scored from institutional flows, signals, price and volume, revenue and recent news, each with reasons (prices follow live quotes during the session); ☆ adds a stock to the watchlist. See [docs/features/daily-picks.md](docs/features/daily-picks.md).
- **Signal panel** (Taiwan and US) – daily ATR trailing-line (SuperTrend) buy/sell signals in the stock window with day/week/month alignment, ADX, volume flow, a confidence score, a 1.5× ATR stop, 1.5R/2.5R/4R targets and a trailing stop; position size from your capital and risk per trade; new signals on watchlist stocks are pushed. See [docs/features/signal-panel.md](docs/features/signal-panel.md).
- **Risk gauge** (Taiwan and US) – margin growth, foreign TAIEX options net position, 5-day change in foreign TAIEX futures, USD/TWD and index trend (weights optimized on 8 years of history; retail ratio, foreign futures level and spot flows shown for reference), each ranked against its own past year, combined into a 0–100 risk score and a suggested equity exposure (20–90%), with an optional AI reading. Needs only the free FinMind tier. See [risk-gauge.md](docs/features/risk-gauge.md). The US version uses VIX, VIX term structure, high-yield credit spread, 10-year yield change, the dollar, market breadth (RSP vs SPY) and the S&P 500 trend, all from keyless FRED, Cboe and Nasdaq data.
- **Contrarian score** (Taiwan and US) – a second exposure suggestion beside the risk gauge that rises with fear (CNN Fear & Greed, foreign sentiment, fear gauges, distance from highs, short-term drops). See [docs/features/contrarian.md](docs/features/contrarian.md).
- **Value screener** (Taiwan) – whole-market P/E and P/B versus industry peers, estimated ROE, monthly revenue growth and yield, with deep-value, growth-at-a-reasonable-price and high-yield strategies, from free TWSE/TPEx open data. See [value-screener.md](docs/features/value-screener.md). Defaults to an AI supply-chain scope (a hand-picked list of about 120 AI server and data-center names plus your research groups), switchable to electronics or the whole market.
- **AI after-market report** – written by Claude, OpenAI, Gemini or any OpenAI-compatible endpoint (including local
  models), with a short note on every watchlist stock and a downloadable 9:16 summary card.
- **Chip tracking** (Taiwan, FinMind Sponsor) – track chosen broker branches (each branch's market-wide trades after the
  close, streaks, push above a threshold) and rank stocks by the weekly change in 1,000-lot holders. **Warrant tracking**
  adds each tracked branch's call-warrant trades grouped by underlying (big-buy and consecutive-buy alerts; the issuer's
  own market making is excluded) and a call-warrant panel in the stock window ([details, zh-TW](docs/features/warrants.md)).
- **Market-specific modules** – for Taiwan with FinMind: broker branches, shareholding distribution, institutional
  and futures/options flows.
- **Interface languages** – Traditional Chinese and English.

### Screenshots

| | |
|---|---|
| **Sector heatmap**<br>![Sector heatmap](docs/images/desktop-heatmap.webp) | **Live board and intraday radar**<br>![Live board and intraday radar](docs/images/desktop-radar.webp) |
| **Intraday chart window**<br>![Intraday chart window](docs/images/desktop-chart.webp) | **Day-trade scanner**<br>![Day-trade scanner](docs/images/desktop-daytrade.webp) |
| **Day-trade review by market regime**<br>![Day-trade review by market regime](docs/images/desktop-daytrade-review.webp) | **Group ranking**<br>![Group ranking](docs/images/desktop-grouprank.webp) |
| **AI after-market report**<br>![AI after-market report](docs/images/desktop-report.webp) | **Broker-branch tracking**<br>![Broker-branch tracking](docs/images/desktop-chips.webp) |
| **Institutional and futures/options flows**<br>![Institutional and futures/options flows](docs/images/desktop-flows.webp) | **Stock diagnosis**<br>![Stock diagnosis](docs/images/desktop-detail.webp) |
| **Pattern scanner**<br>![Pattern scanner](docs/images/desktop-patterns.webp) | **Topic evidence**<br>![Topic evidence](docs/images/desktop-topics.webp) |
| **Call-warrant panel**<br>![Call-warrant panel](docs/images/desktop-warrants.webp) | **Branch call-warrant trades**<br>![Branch call-warrant trades](docs/images/desktop-chips-warrants.webp) |

**Mobile (EquiLens Pocket)**

On mobile, the chart sheet opened from anywhere (strategy screener, heatmap, movers…) shows a valuation & revenue card for Taiwan stocks (P/E, P/B, yield, monthly revenue growth, peer medians); stocks outside the research list also get the deep-dive card (financials, dividends, peers…).

![Mobile: brief and AI report, live board, day trade, heatmap, stocks, broker branches](docs/images/mobile-overview.webp)

## Markets and data sources

One EquiLens instance researches one market at a time. Trading hours (including lunch breaks), time zone, tick
sizes, price limits, up/down colors, volume units and symbol formats all come from the market profile. When you
switch markets, each market's groups, watchlist and records are stored separately and restored when you switch back.

Supported markets: **Taiwan, United States, Japan, Hong Kong, South Korea, United Kingdom, Germany, France, Canada,
Australia, Singapore, India.**

| Data source | Markets | Key | Provides |
|---|---|---|---|
| [TWSE / TPEx open data](https://openapi.twse.com.tw) | TW | none | stock list, trading calendar, daily bars, whole-market daily data, institutional flows (whole market by day), P/E, monthly revenue; the emerging-stock (興櫃) daily quote table (updated every minute) |
| [FinMind](https://finmindtrade.com) | TW | free / Sponsor | daily and adjusted bars, institutional flows, revenue, P/E, news, shareholding, futures, margin; **Sponsor** adds live snapshots, minute bars, whole-market data, broker branches and the pre-market day-trade list, suspensions and reference prices |
| [Fugle](https://developer.fugle.tw) | TW | free / paid | daily (adjusted) and minute bars; WebSocket live stream for the intraday radar and day-trade monitoring (subscriptions: Basic 5, Developer 300, Advanced 2,000 — full mode uses trades + 1-minute bars + order book, 3 per stock; otherwise aggregates, 1 per stock); paid plans add a whole-market live snapshot |
| [Twelve Data](https://twelvedata.com) | all 12 markets | free / paid | stock list, daily bars, live quotes, minute bars |
| [Alpha Vantage](https://www.alphavantage.co) | US, GB, CA, DE, IN | free / premium | daily bars, quotes, news sentiment, P/E, quarterly revenue |

TWSE/TPEx publish the monthly revenue roll-up around mid-month; from the 11th, if it still lacks last month, the research list asks other enabled monthly-revenue sources (such as FinMind) instead. Likewise, when the first daily-bar source (for US stocks, Twelve Data) still lacks the latest trading day during a research update, another enabled daily source (Nasdaq public data) fills it in.

Enable several sources and EquiLens picks a source per capability (in your order, or as you specify under
*Data & Settings → Data sources → Advanced*). Features a source can't support are hidden or fall back to your
research list's local data — the settings page shows exactly which features are available.

A live-stream source (Fugle) only drives the intraday radar, live board and day-trade monitoring; the heatmap, time machine, research
updates and everything else keep using the snapshot and daily sources. Stocks beyond the stream plan's limit stay on
snapshots, and without a stream key nothing changes.

Free plans have tight quotas. EquiLens rate-limits every source, resumes interrupted updates and never assumes a higher
plan than the one detected when you saved the key.

## Requirements

- **Node.js 22 or newer** – https://nodejs.org
- Windows 10/11, macOS or Linux
- At least one data source that covers your market (TWSE/TPEx open data works for Taiwan without any key)
- Optional: an API key for an AI model; `cloudflared` for phone access

## Quick start

```bash
git clone https://github.com/wakin61043/tw-trading-dashboard.git
cd tw-trading-dashboard/EquiLens-Nexus
npm install --omit=dev
```

Start Nexus:

| Windows | macOS / Linux |
|---|---|
| double-click `EquiLens-Nexus\啟動衡析Nexus.cmd` (or `Start-Nexus.ps1`) | `./start.sh` |
| stop: `Stop-Nexus.ps1` | stop: `./stop.sh` |

Open http://127.0.0.1:4330. The first launch shows a **setup wizard**:

1. Interface language and the market to research
2. Data sources – tick the ones you want and paste their keys (each key is verified before it is saved)
3. AI model – service, key and model (optional; everything else works without it)
4. Research groups – create groups, load sample groups for your market, or import a settings file

Then press **Update** to download history for your research groups. Updates can be stopped and resumed.
Everything can be changed later under **Data & Settings**.

On Windows you can also double-click **安裝衡析.cmd** in the repository root: it checks Node.js, installs packages,
starts Nexus and opens the setup wizard (it also restores a `migration-data` folder exported from another computer).

### Phone access (optional)

```bash
cd EquiLens-Pocket
node scripts/set-password.mjs     # at least 10 characters
./start.sh                        # Windows: 啟動衡析手機版.cmd
```

`start.sh` starts Nexus if needed, starts Pocket and then opens the public address according to the **connection
mode** chosen under *Data & Settings → Remote access*. You decide the domain and the way traffic reaches your computer:

| Connection mode | What happens | You provide |
|---|---|---|
| Automatic (default) | Cloudflare fixed domain when `EquiLens-Pocket/.local/cloudflared.yml` exists, otherwise a temporary URL | – |
| Cloudflare temporary URL | a random `https://….trycloudflare.com` address (changes on restart) | `cloudflared` |
| Cloudflare fixed domain | your domain through a Cloudflare Named Tunnel | a domain on Cloudflare, `cloudflared.yml` |
| Self-managed | EquiLens starts no tunnel; you forward an HTTPS address to `http://127.0.0.1:4340` with ngrok, Tailscale Funnel, Caddy, Nginx… | any domain and HTTPS certificate |
| Off | Pocket only answers on this computer | – |

Enter your domain(s) under *Remote access*: only those hosts are accepted, and the main address is also the contact
for push notifications. See `EquiLens-Pocket/README.md` for step-by-step examples. Add Pocket to your home screen to
receive push notifications (iPhone: iOS 16.4+).

## Configuration

| Where | What |
|---|---|
| *Data & Settings* page | market, language, up/down colors, remote access (connection mode, domains, push contact, desktop remote access), data sources and keys, AI model, research groups, update schedule, score weights, radar and news push |
| `EquiLens-Nexus/.local/` | all Nexus data (`config.json`, groups, watchlist, cached prices, records) – never commit it |
| `EquiLens-Pocket/.local/` | password hash, sessions, push subscriptions, tunnel settings – never commit it |
| Settings file | *Data & Settings → Settings file* exports groups, watchlist and settings **without keys** for another computer |

Environment variables (optional): `PORT`, `EQUITY_DATA_DIR` (Nexus data folder), `MOBILE_DATA_DIR`, `NEXUS_URL`
(Pocket), and key overrides `FINMIND_API_TOKEN`, `FUGLE_API_KEY`, `TWELVEDATA_API_KEY`, `ALPHAVANTAGE_API_KEY`,
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `LLM_API_KEY`.

## Security

- Servers listen on `127.0.0.1` only; write APIs require a CSRF token and same-origin requests.
- API keys are stored with the operating system's protection: **Windows DPAPI**, **macOS Keychain**, or
  **Secret Service** on Linux (a file readable only by you as a fallback). The web pages never read keys back.
- Pocket uses a scrypt password hash, login rate limiting, HttpOnly/SameSite cookies, a strict CSP and a host
  allow-list built from the domains you enter. Client IPs and HTTPS are read only from the headers of the connection
  mode you chose (Cloudflare or your own proxy), so headers from other sources can't bypass the login limits.
- Remote access to the full desktop app requires Cloudflare Access (it can change keys and every setting), and Nexus
  verifies every request's Access JWT itself; configure it under *Data & Settings → Remote access*.
- Your data stays on your computer. The only outbound requests go to the data sources and AI service you configure,
  plus public news and calendar feeds used by *Today's Brief*.

## Development

```bash
cd EquiLens-Nexus && npm test        # library, server and framework tests
cd EquiLens-Pocket && npm test
node EquiLens-Nexus/tools/i18n-keys.mjs --missing en   # interface strings without an English translation
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how markets, data sources, AI providers and languages plug in.

## Disclaimer

Market data belongs to its providers; respect each provider's terms and plan limits. EquiLens is provided as is,
without warranty, and is not investment advice.
