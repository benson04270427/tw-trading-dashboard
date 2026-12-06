# 股利與除權息

K 線視窗的「股利」分頁：歷年配息、現金殖利率、每次除息後的填息天數，以及已公告的下次除息日。持股的除權息行事曆在[持股健檢](portfolio.md)頁。台股、美股都有。

> 股利是公司過去的發放紀錄，未來不一定相同。

## 在哪裡

- **電腦版**：K 線視窗的「股利」分頁；未來 30 天行事曆在「持股健檢」頁。
- **手機版**：個股頁「🔬 深入研究」卡片的「股利」。

## 內容

| 項目 | 說明 |
|---|---|
| 近 12 個月現金股利 | 除息日在近 365 天內的現金股利合計 |
| 現金殖利率 | 近 12 個月現金股利 ÷ 目前股價 |
| 平均填息天數、填息率 | 表中已填息的平均天數；已填息次數 ÷ 已除息次數 |
| 下次除息 | 已公告、除息日在今天之後的一次，含金額與發放日 |
| 持股預估股利 | 這檔在持股健檢中有持股時：近 12 個月現金股利 × 股數，以及下次預估入帳 |
| 每年現金股利 | 依除息日所在年份加總，最近 8 年 |
| 配息表 | 期別、除息日、現金、股票股利（台股）、發放日、填息 |

**美股非 Nasdaq 上市股票（NYSE 等）**：Nasdaq 不提供這些股票的股利紀錄（回傳「Dividend History for Non-Nasdaq symbols is not available」），改用 SEC 財報（10-Q／10-K）中每季宣告的每股股利（`CommonStockDividendsPerShareDeclared`，沒有時用 `CommonStockDividendsPerShareCashPaid`；第 4 季由全年減前 3 季推算）。畫面最上方會註明來源，配息表只有「季度」與「每股宣告股利」兩欄：沒有除息日、發放日與填息天數，也不顯示「平均填息天數」與「下次除息」。近 12 個月與每年合計改依**季度結算日**計算。沒有填 SEC EDGAR 聯絡 email 時，會說明原因並提示到「資料與設定」填入。

**填息天數**：從除息日起算，收盤價回到「除息前一日收盤價」所需的交易日數（除息當天就回到算 1 天）。台股的除息前收盤價取自除權息結果表；還沒回到時顯示「未填息（已過 N 天）」。

## 資料來源與請求量

| 項目 | 台股 | 美股 |
|---|---|---|
| 配息紀錄 | FinMind 股利政策（TaiwanStockDividend）與除權息結果（TaiwanStockDividendResult），各 1 個請求，約 6 年 | Nasdaq 股利紀錄（1 個請求，免金鑰）；非 Nasdaq 上市股票再加 1 個 SEC companyfacts 請求（需 SEC EDGAR 聯絡 email） |
| 股價 | 與河流圖共用的 6 年日 K | 同左 |
| 快取 | 每檔 12 小時 | 同左 |
| 行事曆（持股健檢） | 證交所、櫃買「除權除息預告表」（全市場，免金鑰） | 持股與自選逐檔查詢（與股利分頁共用快取）；SEC 備援沒有除息日，非 Nasdaq 上市股票不會出現在行事曆 |

## 相關檔案

- `EquiLens-Nexus/lib/dividends.mjs`：`twEvents`、`usEvents`、`secEvents`、`fillBack`、`buildDividends`、`twExRights`、`calendar`
- `EquiLens-Nexus/lib/financials.mjs`：`secDividendQuarters`（SEC 每季每股宣告股利）
- `EquiLens-Nexus/server.mjs`：`/api/dividends`、`usDivRaw`（Nasdaq → SEC 備援）
- `EquiLens-Nexus/public/research-ui.js`（與 Pocket 共用）：`dividendsHTML`
