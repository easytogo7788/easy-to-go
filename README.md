# Easy to Go｜東京・大阪自由行

為台灣旅人設計的手機優先自由行筆記：**零廣告、零業配、零返佣、免登入**。
純靜態網站，直接部署 `dist/` 即可上線，不需要後端、帳號、API 金鑰或安裝任何 npm 套件。

## 核心特色（v0.3）

- **160 個精選地點（東京 80 ＋ 大阪 80）**：全數附本地 `640 × 360` 免版權實景 WebP（Wikimedia Commons `CC0 / Public Domain / CC BY`，完整來源與授權台帳見 `data/`）。
- **8 條精選半日遊路線**：東京 4 條＋大阪 4 條，支援整條收藏、整條加入、單站刪改。
- **台灣部落客客觀熱度排行**：定期以合規增量方式追蹤 47 位台灣獨立旅遊部落客（`scripts/sync-blogger-rankings.py`），記憶體匹配完即丟棄內文，只保留公開元資料與原文導流，透明顯示「近一年 X 位台灣部落客推薦」。
- **先逛收藏、再排日期**：不填表即可直接切換東京／大阪、支援簡繁與「拉麵」周邊用餐搜尋、雙城順序可調、固定預約時間、跨城移動時段、分享連結與 LINE 文字預設脫敏（不外洩航班號、住宿地址與訂位代號）。

## 上線前 10 秒設定（GitHub 與打賞入口）

打開 `dist/site-config.js`，填入你的公開連結即可同時啟用頁尾與分享後的提示位（留空不會出現失效連結）：

```js
repoUrl: 'https://github.com/你的帳號/easy-to-go',
tipUrl: 'https://ko-fi.com/你的打賞帳號'
```

同時可取消註解 `.github/FUNDING.yml`，讓 GitHub 倉庫頂部顯示官方 Sponsor / 打賞按鈕。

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
- **實景圖片**：保留原作者之 `CC0 / Public Domain / CC BY` 授權，詳見 `data/tokyo-image-ledger.json` 與 `data/osaka-image-ledger.json`。
