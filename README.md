# Easy to Go｜日本自由行筆記（東京・大阪・福岡・沖繩）

> 線上直接用：**https://easytogo-jp.pages.dev/**

為台灣旅人設計的手機優先自由行筆記：**零廣告、零業配、零返佣、免登入**。
純靜態網站，直接部署 `dist/` 即可上線，不需要後端、帳號、API 金鑰或安裝任何 npm 套件。

## 核心特色（v0.4）

- **4 城市 260 個實景地點（東京 80 ＋ 大阪 80 ＋ 福岡 50 ＋ 沖繩 50）**：全數附本地 `640 × 360` 免版權實景 WebP（Wikimedia Commons `CC0 / Public Domain / CC BY`，完整來源與授權台帳見 `data/`）。
- **16 條精選半日遊路線**：每城各 4 條，支援整條收藏、整條加入、單站刪改。
- **沖繩／福岡自駕與不自駕分類**：一鍵篩選「不自駕可達」與「自駕推薦」，並支援 Google Maps 開車路線。
- **台灣部落客客觀熱度排行**：每週合規增量追蹤 47 位台灣獨立旅遊部落客（`scripts/sync-blogger-rankings.py`），記憶體匹配完即丟棄內文，只保留公開元資料與原文導流，透明顯示「近一年 X 位台灣部落客提及」。
- **先逛收藏、再排日期**：不填表即可切換城市、支援簡繁與周邊用餐搜尋、固定預約時間、跨城移動時段、分享連結與 LINE 文字預設脫敏（不外洩航班號、住宿地址與備註）。

## 支持我們（☕ 請我們喝杯咖啡）

Easy to Go 堅持**完全免費、免登入、無廣告、不接商業業配**。
如果這個小工具幫你省下排行程的時間，歡迎請我們喝一杯咖啡（$2 USD 起），支持網站持續維護與擴充更多城市：

👉 **[到 Ko-fi 請 Easy to Go 喝杯咖啡（ko-fi.com/easytogo95007）](https://ko-fi.com/easytogo95007)**

（也可以直接點本頁右上角的 **Sponsor** 按鈕支持！）

## 本地預覽與測試

```sh
python3 -m http.server 8769 --bind 127.0.0.1 --directory dist
```

開啟 `http://127.0.0.1:8769/`（請勿使用 `file://` 直接雙擊 HTML）。

執行完整測試與資料／圖片校驗：

```sh
node --test tests/*.test.cjs tests/trip-utils.test.js
python3 tests/validate-data.py
python3 tests/validate-image-assets.py
```

手動同步最新台灣部落客熱度排行：

```sh
python3 scripts/sync-blogger-rankings.py
```

（已內建 `.github/workflows/sync-rankings.yml`，推送到 GitHub 後每週自動免費同步更新。）

## 聯絡我們、合作與在地投稿

本站不公開個人信箱，任何**團隊合作、開源協作、景點歇業回報、新地點／新城市推薦、或部落客來源調整**，請直接透過本倉庫的 **GitHub Issues** 選擇對應表單聯絡我們：

- **回報景點歇業／資訊更新**：Issue 表單「回報景點歇業／資訊更新」
- **在地土著推薦新地點／新城市**：Issue 表單「推薦新地點／在地土著補充」
- **團隊與部落客合作聯絡**：Issue 表單「團隊合作與聯絡」

## 授權（程式碼與資料分離）

- **前端與工具程式碼**：`MIT License`（詳見 [LICENSE](LICENSE)）
- **地點目錄、路線與編目資料**：`CC BY-NC-SA 4.0` 非商業使用（詳見 [DATA-LICENSE.md](DATA-LICENSE.md)）
- **實景圖片**：保留原作者之 `CC0 / Public Domain / CC BY` 授權，詳見 `data/*-image-ledger.json`。
