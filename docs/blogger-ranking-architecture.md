# Easy to Go｜台灣旅行部落客攻略自動抓取、熱度排名與防抄襲架構

> 產出背景：AI Studio Pro（Gemini 4 Neon）深度架構推演＋專案大腦把關整理。目標：$0 運維、跑在 GitHub Actions、合法合規、零盜文盜圖。

---

## 一、台灣旅行部落客抓取與客觀熱度排名（$0 架構）

### 1. 放棄 CSS Selector，改用「WordPress 三層降級抓取」
台灣獨立旅遊部落格（波比看世界、柒柒夫妻、小氣少年、Alina 等）絕大多數是 WordPress，不寫死 HTML 解析器，改用統一三層降級：
1. **第一優先：WordPress REST API**
   - `https://{domain}/wp-json/wp/v2/posts?_fields=id,link,date,modified,title,categories,tags,content&modified_after={last_synced_at}&per_page=50`
   - 只抓增量更新，每週每站僅 1–2 次請求。
2. **第二優先：RSS Feed**（`https://{domain}/feed/`，支援 `ETag` / `If-Modified-Since`，適合關掉 REST API 或有中度 Cloudflare 的站）。
3. **第三優先：Sitemap**（`sitemap_index.xml` → `post-sitemap.xml`，依 `<lastmod>` 追蹤近一週更新文章）。
- **合規禮貌規則**：透明 UA（`EasyToGoBot/1.0`）、遵守 `robots.txt`、同站間隔 3–5 秒；遇嚴格 Cloudflare 封鎖直接降級或暫跳，不硬破不買代理。

### 2. 地點抽取與歸一化：95% 詞典匹配 ＋ 5% 新熱點發現
- **主引擎（$0、零幻覺）**：維護 `places_master.json`（含 canonical ID 與繁簡/台灣常用別名），用 Aho-Corasick / 正規化詞典掃描文章標題與內文，抽完 `place_id` 後**立即在記憶體丟棄全文，絕不存原文**。
- **新熱點發現（半自動）**：僅把近 7 天新文的標題與 H2/H3 丟給輕量模型，找出「≥ 2 位不同博主提及、但詞典還沒有」的新地名，自動建 GitHub Issue，每月人工 5 分鐘審核入庫。

### 3. 客觀熱度公式（透明、抗洗榜、防老文霸榜）
- **1 位博主對同一地點最多算 1 票**（取該博主最新/最高分那篇，防止單一博主洗榜）。
- **365 天半衰期衰減**：今天更新 = 1.0 分、1 年前 = 0.5 分、2 年前 = 0.25 分。
  - **WordPress 批次改版防呆**：若同站同一天超過 15 篇 `modified` 同時更新，視為外掛批次修改，自動改採 `published_date`。
- **專文加權**：出現在標題 = `1.5`，內文提及 = `1.0`；初期各入選部落格等權 `1.0`。
- **前端人話呈現**：直接顯示「🔥 近一年有 7 位台灣部落客更新推薦」。

### 4. 版權與博主公關安全（把博主變盟友）
- 只存 5 個元資料：`place_id`、`blog_name`、`post_title`、`post_url`、`updated_at`；圖片永遠只用 Wikimedia CC0/CC-BY 實景圖，絕不抓部落客圖。
- 外連加 `?utm_source=easytogo&utm_medium=ranking` 且**不加 `noreferrer`**，讓博主在 GA4 後台直接看到 Easy to Go 幫他們免費導流。
- 頁尾提供 `/about-ranking` 透明原則與 24 小時退出收錄（Opt-out）表單。

---

## 二、上線後怎麼防「被扒創意」？（大實話＋3 道真護城河）

**實話**：在 AI 寫程式時代，純前端介面和創意點子**防不住抄襲**（別人週末就能仿出 80% 像的頁面）。防右鍵、混淆 JS 沒用，真正防得住的是：

1. **「前端開源 / 公開部署，但資料抓取與清洗管線放 Private Repo」（依然 $0）**
   - GitHub Free 的 **Private Repo 每月照樣送 2,000 分鐘 Actions**，每週抓一次只用 ~12 分鐘。
   - 別人扒網頁只拿到「當天的靜態死快照」，拿不到你的爬蟲防呆、台灣別名庫和自動更新管線。
2. **長期維護的資料複利**
   - 抄襲者最愛第一天仿介面，但撐不過兩個月就會因為店家歇業、新商場別名、部落格改版而資料發臭；持續乾淨更新＋歷史熱度趨勢才是硬實力。
3. **品牌心智與部落客互利關係**
   - 上線後發《台灣部落客最常更新推薦的東京/大阪 Top 10》並感謝導流，只要幾位博主轉發，你就搶佔「原廠」心智；抄襲者沒有信任與冷啟動管道。
