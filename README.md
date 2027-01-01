# Liquidity Dashboard

- `index.html` — 純靜態dashboard（原本內嵌在 Python 裡的那段 HTML/CSS/JS），只會 `fetch` 同目錄的 `data.json`、`history.json`
- `fetch_liquidity.py` — 抓資料的部分，寫出 `data.json` / `history.json` / `qqq_so_history.json`。
- `.github/workflows/update.yml` — GitHub Actions，排程執行 `fetch_liquidity.py` 並把更新後的 json 檔 commit 回 repo。

Action 驗證**：repo → Actions → 選 "Update liquidity data" → Run workflow（右上角按鈕）。跑完後確認 repo 裡的 `data.json`、`history.json` 有被更新（commit 記錄會出現 `auto: update liquidity data ...`）。

- 排程時間：改 `.github/workflows/update.yml` 裡的 `cron`（UTC 時間）。
- 想改成每天都更新（含週末）：把 `1-5` 改成 `*`。
- 被動 ETF 資金流改用 State Street 官方的 SPY 歷史檔（每日流通股數與淨值），直接算近 5 個交易日淨申購，不需累積。原本的 Yahoo QQQ 股數停更且數字過舊，已停用。

## 每月檢查

- 四個燈：S&P 500 月底收盤對 10 月均線、高收益債利差（> 500 bp）、初領失業金四週均值（> 26 萬）、融資餘額（連降 2 個月）。0–1 個維持、2 個暫停加碼、3 個以上降到下限。門檻在 `fetch_liquidity.py` 開頭的 `MC`。不計入原本 13 項的撤出指數。
- 隨每日排程執行，每個月份只記錄一次，存在 `monthly_checks.json`。
- 融資餘額要每月手動補一筆（FINRA 拒絕程式抓取，約次月第三週公布）：Actions → Update liquidity data → Run workflow，填月份與 Debit Balances（百萬美元）。資料在 `margin_history.json`。
- 警報同一則每天最多推一次，紀錄在 `alerts_sent.json`。

## 市場五儀表（`gauges/`）

- `gauges/index.html` — 市場五儀表：最上面是判斷，下面是 VIX、美元、原油、黃金、10 年期殖利率五個指標離變燈多遠。開啟時 fetch 同目錄的 `data.json`，開著時每 10 分鐘重讀。
- `gauges/desk.html` — 投資總判斷：五儀表加上四大走勢、象限、美元反轉、AI 供應鏈，合成一個結論與部位表。規則在 `gauges/desk.js`；補充數據由 `gauges/fetch_signals.py` 寫入 `gauges/signals.json`（接在 fetch_gauges.py 之後跑，失敗不影響五儀表）。全球景氣（OECD）、雲端資本支出（美國 SEC）、AI 融資風險（irates.today）、H100 租金（GetDeploying，CC BY 4.0）每天抓一次。沒有允許自動抓取來源的四項（科技股獲利預估、本益比、DDR5、韓國出口）放在 `gauges/desk.json`，每週查證更新；每項有燈號規則 `rule`、出處 `src`/`url`、日期 `d` 與期限 `ttl`（天），過期自動變灰、不計分。
- `gauges/ask.js` — 四頁判斷下方的「和 Claude 討論」對話框：把問題和頁面當下的數據帶進使用者自己的 Claude（電腦用桌面版連結，手機用複製貼上），網頁本身不呼叫 API、不存金鑰。
- `gauges/flow.html` — 傳導分析：今天哪些規則應驗、哪些例外，加上傳導地圖與利率細看。
- `gauges/gauges.js` — 五燈門檻、結論文字與傳導規則，上面兩頁共用。`gauges/ui.js`（圖表）與 `gauges/page.css`（樣式）則和中國頁共用。
- `gauges/china.html` — 中國撤離美元警示：最上面是判斷，下面是美債水位推估與四條線索。門檻與判讀文字集中在 `gauges/china.js`，主頁的摘要列也用同一份。
- `gauges/fetch_gauges.py` — 從 Yahoo Finance 抓報價（VIX、原油、10Y 失敗時改用 FRED 免 Key CSV），另從 FRED 抓 2Y、10Y−2Y、10 年期 TIPS 實質利率，寫出 `gauges/data.json`；另從美國財政部 TIC 表 5 抓中國、比利時持有美債（月資料，逐月累積歷史），從 FRED 抓外國央行託管美債（WMTSECL1，週資料），寫出 `gauges/china.json`；戰備撤資燈的印證指標（中國外匯存底與黃金來自國家外匯管理局，共機架次來自 [Skyfaring's PLA Tracker](https://pla-tracker.skyfaring.net)，CC BY 4.0）寫出 `gauges/readiness.json`。只用標準函式庫。
- `.github/workflows/update-gauges.yml` — 美股交易日每小時跑一次，另在收盤後與亞洲早盤各跑一次；可在 Actions → "Update market gauges" → Run workflow 手動測試。
- `gauges/notes.md` — 總經傳導筆記，`gauges/notes.html` 會讀取並顯示；指標卡的「為什麼看它」與傳導分析都連到這裡。要改筆記直接編輯這個檔案。
- 網址：GitHub Pages 啟用後為 `https://mauricectw.github.io/FED-Liquidity/gauges/`。
