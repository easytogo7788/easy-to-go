# Easy to Go｜東京・大阪自由行

手機優先的靜態網頁。發布時直接部署 `dist/`；不需要帳號、後端、API 金鑰或安裝 npm 套件。行程使用瀏覽器 localStorage，不會同步到其他裝置。

## 本地預覽

```sh
python3 -m http.server 8766 --bind 127.0.0.1 --directory dist
```

開啟 `http://127.0.0.1:8766/`。請勿雙擊 HTML 使用 `file://`，網站透過相對網址讀取地點 JSON。

## 測試

```sh
node --test tests/*.test.cjs tests/trip-utils.test.js
python3 tests/validate-image-assets.py
python3 tests/validate-data.py
```

瀏覽器 smoke test：以新瀏覽器設定檔或獨立測試來源開啟預覽，把 `tests/browser-smoke.js` 貼到 DevTools Console 執行。測試會建立範例行程，請勿在保存個人行程的來源上執行。另可重新整理確認跨天移動與航班住宿資訊保留。`tests/ui21-smoke.js` 可獨立檢查精選、分批展開、配圖與底部行程入口。`tests/planning-smoke.js` 驗證當前規劃日、主／輔助標籤和用餐時段。

## 資料與限制

- `dist/tokyo-places.json` 為網站實際載入的資料。來源網址與短推薦取自 `research/tokyo-50-candidates.md`。`checked_at` 記錄對照研究表的日期，不代表每個來源當天重新查驗營業資訊。
- 公開推薦有 80 個地點；兩筆單店餐廳已移出推薦。舊餐廳及 v2 移出的六個地點另存在 `dist/tokyo-archived-places.json`，只讀取既有行程，不出現在推薦。公開清單以 `docs/東京80個目的地審閱清單.csv` 為準，新增資料從 `research/tokyo-32-expansion-candidates.md` 取停留、推薦短句與規劃區域。`data/tokyo-dining.json` 管理區域提示，不指定店家。
- 在「探索東京」先選要規劃的天數，再把地點直接加入該日。主標籤單選；輔助標籤只影響排序。午餐和晚餐各可加入一次，可改時長、移動或刪除。
- 80 個公開地點均使用本地 640 × 360 WebP 真實地點圖，延遲載入；卡片標為「地點實景」。`data/tokyo-image-ledger.json` 逐地點記錄來源、作者、授權、風險、尺寸、下載日期及檔案大小；僅採 CC0、Public Domain 或 CC BY 圖源。網站瀏覽時不向圖庫載入圖片。
- 更新研究表後，以 `node scripts/build-catalog.cjs YYYY-MM-DD` 重新產生目錄；若調整地點順序或種類，需同步更新地圖查詢詞及編輯推薦。地點 ID 用於已保存的行程，不應重新分配給別的地點。
- `data/tokyo-planning-areas.json` 以地點 ID 定義粗略行程區域；連排建議保存在 `planning_note`，不拿來計算跨區。同日超過兩區才提醒，不限制加入。
- 粗略時段從 09:00 或預計出關時間起算，只計停留與餐時。點建議才插入用餐；18:00 後不再提示午餐，早班機日與跨午夜出關不提示加餐。晚間回程只在選好住宿區域後提示，路線仍需住宿名稱或地址。
- 路線只外連 Google Maps，不提供站內地圖、即時交通或交通時間。路線以日文地名／入口查詢詞為基礎；正式發布前宜逐點核對 Google Maps 選到的入口。
- 航班以日本當地時間為準；出關為落地後加 60 分鐘的估算。日期設定保留原型的 14 天上限，縮短行程前需先移走超出日期範圍的地點。

## 東京＋大阪

- 公開目錄為東京 80、大阪 80。大阪使用無圖卡，東京維持原有本地 WebP。大阪目錄可用 `node scripts/build-osaka-catalog.cjs` 依審閱稿重建；東京參觀欄位由 `data/tokyo-visit-info.json` 與原審閱資料補齊。
- 東京／大阪天數合計須符合日期（0 代表不去該城）；切換規劃日就切換目錄。城市調整若影響已有行程，須先在同頁確認。城市移動日只提供住宿間的外部 Google Maps 路線。
- 原本的本機儲存鍵未變，既有東京行程視為東京單城，原住宿仍屬東京；同一個瀏覽器及同源才能讀到舊資料。既有純東京分享與備份仍可還原，新資料亦保留城市分段和兩城住宿。
