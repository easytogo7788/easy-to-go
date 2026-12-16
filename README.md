# Easy to Go｜日韓自由行個人旅行筆記（日本 10 城・首爾）

> 線上直接用：**https://easytogo-jp.pages.dev/**  
> 完整版本更新內容請見：[CHANGELOG.md](CHANGELOG.md)

為台灣旅人設計的手機優先自由行筆記：**完全免費、零廣告、零業配、零返佣、免登入**。  
純靜態網站，直接部署 `dist/` 即可上線，不需要後端、帳號、API 金鑰或安裝任何 npm 套件。

## 最新更新亮點（v3.0）

- **日韓 11 城・610 個實景地點・44 條半日遊路線**：涵蓋日本 10 城（東京 80、大阪 80、京都 50、北海道 50、福岡 50、沖繩 50、青森 50、熊本 50、名古屋 50、仙台 50）與 **韓國首爾（50）**，全數附本地 `640 × 360` 免版權實景 WebP（Wikimedia Commons `CC0 / Public Domain / CC BY`，完整來源與授權台帳見 `data/`）。
- **首爾全站改用 Naver Map 導航**：韓國城市所有景點定位與周邊用餐搜尋皆直連 **Naver Map**（不出現 Google Maps），並附「**複製韓文**」一鍵複製鈕。
- **全新登機證＋城市明信片首頁與自然規劃動線**：依「① 選目的地 → ② 逛城市明信片收藏 → ③ 旅程設定（附 `3 天／5 天／7 天` 快捷鈕，航班住宿預設折疊）→ ④ 季節與演唱會雷達 → ⑤ 挑選玩法與路線 → ⑥ 我的行程」順暢開排；不再預設東京，點哪城就排哪城。
- **精簡折疊版四季花期・煙火・演唱會雷達**：每月自動同步日韓主要巨蛋／Arena 演出檔期（東京巨蛋、K-Arena、京瓷巨蛋、名古屋巨蛋、札幌巨蛋、首爾 NOL World），當季每週更新賞櫻／賞楓／煙火；會依你設定的**出發月份**自動判斷當季或標灰顯示「非本季 · 提前規劃參考」，且只展開所選城市、其餘城市預設折疊。
- **台灣部落客客觀熱度排行**：每週合規增量追蹤 47 位台灣獨立旅遊部落客（`scripts/sync-blogger-rankings.py`），記憶體匹配完即丟棄內文，只保留公開元資料與原文導流，透明顯示「近一年 X 位台灣部落客提及」。
- **零負擔分享與隱私保護**：不填表即可先逛先收藏，支援沖繩／福岡等自駕與不自駕分類、固定預約時間、跨城移動時段；分享連結與 LINE 文字預設脫敏（不外洩航班號、住宿地址與備註）。

## 支持我們

Easy to Go 堅持**完全免費、免登入、無廣告、不接商業業配**。  
如果這個小工具幫你省下排行程的時間，歡迎給專案點個 ⭐ **Star**、分享給要一起去日韓的朋友，或直接到 Issues 投稿你私藏的愛店與想加的城市！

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

手動同步最新台灣部落客排行、季節／演唱會雷達與靜態 SEO 指南頁：

```sh
python3 scripts/sync-blogger-rankings.py
python3 scripts/sync-seasonal-radar.py
python3 scripts/build-seo-pages.py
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
