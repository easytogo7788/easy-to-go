#!/usr/bin/env python3
"""Generate SEO & GEO static assets for Easy to Go from dist/cities.json.

Outputs (all inside dist/):
- robots.txt
- sitemap.xml
- llms.txt
- <city_id>/index.html for every city in dist/cities.json (zero-JS static guide)
"""
from __future__ import annotations

import datetime as dt
import html
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PACK_PATH = ROOT / "data" / "seo-geo-pack.json"
SITE_URL = "https://easytogo-jp.pages.dev"
REPO_URL = "https://github.com/easytogo7788/easy-to-go"


def esc(value: Any) -> str:
    return html.escape(str(value or ""), quote=True)


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def json_ld_script(obj: Any) -> str:
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return f'<script type="application/ld+json">{raw}</script>'


def build_city_page(
    city: dict[str, Any],
    all_cities: list[dict[str, Any]],
    places: list[dict[str, Any]],
    routes: list[dict[str, Any]],
    rankings: dict[str, Any],
    seo: dict[str, Any],
) -> str:
    cid = city["id"]
    cname = city["name_zh_hant"]
    canonical = f"{SITE_URL}/{cid}/"
    planner_url = f"../?city={cid}#explore"
    by_id = {p["id"]: p for p in places}

    title = seo.get("title") or f"{cname}自由行行程規劃｜{len(places)}實景景點｜Easy to Go"
    description = seo.get("description") or f"免登入排{cname}自由行，收錄 {len(places)} 個實景地點與精選半日路線。"
    h1 = seo.get("h1") or f"{cname}自由行行程規劃：{len(places)} 個實景地點與半日路線"
    intro = seo.get("intro") or description
    faqs = seo.get("faqs") or []

    # Sort by blogger popularity (descending total_bloggers, then score)
    def rank_key(p: dict[str, Any]) -> tuple[int, float, str]:
        r = rankings.get(p["id"]) or {}
        return (-int(r.get("total_bloggers") or r.get("unique_bloggers") or 0), -float(r.get("score") or 0), p["id"])

    ranked_places = sorted(places, key=rank_key)
    top_places = ranked_places[:20]

    transit_places = [p for p in places if p.get("access_mode") == "transit"]
    driving_places = [p for p in places if p.get("access_mode") == "driving"]
    show_access = bool(city.get("show_access_badge")) and (transit_places or driving_places)
    transit_label = city.get("transit_access_label") or "🚝 大眾運輸可達"

    # Build JSON-LD graph
    graph: list[dict[str, Any]] = [
        {
            "@type": "WebPage",
            "name": title,
            "description": description,
            "url": canonical,
            "inLanguage": "zh-Hant",
            "isPartOf": {"@type": "WebSite", "name": "Easy to Go", "url": f"{SITE_URL}/"},
        },
        {
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Easy to Go 首頁", "item": f"{SITE_URL}/"},
                {"@type": "ListItem", "position": 2, "name": f"{cname}自由行攻略", "item": canonical},
            ],
        },
        {
            "@type": "ItemList",
            "name": f"{cname}熱門自由行地點 Top {len(top_places)}",
            "numberOfItems": len(top_places),
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": idx,
                    "name": p["name_zh_hant"],
                    "description": p.get("reason", ""),
                }
                for idx, p in enumerate(top_places, 1)
            ],
        },
    ]
    if faqs:
        graph.append(
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": f["q"],
                        "acceptedAnswer": {"@type": "Answer", "text": f["a"]},
                    }
                    for f in faqs
                ],
            }
        )
    ld_json = json_ld_script({"@context": "https://schema.org", "@graph": graph})

    # Routes HTML
    routes_html = ""
    if routes:
        cards = []
        for rt in routes:
            stops = [by_id[sid]["name_zh_hant"] for sid in rt.get("stop_ids", []) if sid in by_id]
            stops_txt = " → ".join(stops)
            cards.append(
                f'<article class="panel seo-route-card">'
                f'<h3>{esc(rt.get("title"))}</h3>'
                f'<p>{esc(rt.get("summary"))}</p>'
                f'<p class="fine"><strong>順遊路線：</strong>{esc(stops_txt)}</p>'
                f'<p class="fine"><strong>適合誰：</strong>{esc(rt.get("best_for"))}</p>'
                f'</article>'
            )
        routes_html = (
            f'<section class="wrap section" id="routes">'
            f'<p class="eyebrow">HALF-DAY ROUTES</p>'
            f'<h2>{esc(cname)}精選半日路線（{len(routes)} 條）</h2>'
            f'<div class="seo-route-grid">{"".join(cards)}</div>'
            f'</section>'
        )

    # Top 20 ranked table HTML
    top_rows = []
    for idx, p in enumerate(top_places, 1):
        r = rankings.get(p["id"]) or {}
        cnt = int(r.get("total_bloggers") or r.get("unique_bloggers") or 0)
        pop = f"🔥 {cnt} 位部落客提及" if cnt > 0 else "編輯精選"
        access_cell = ""
        if show_access:
            mode = p.get("access_mode")
            badge = "🚗 建議自駕" if mode == "driving" else transit_label
            access_cell = f"<td>{esc(badge)}</td>"
        top_rows.append(
            f"<tr>"
            f"<td>{idx}</td>"
            f"<td><strong>{esc(p['name_zh_hant'])}</strong><br><span class=\"fine\">{esc(p.get('reason', ''))}</span></td>"
            f"<td>{esc(p.get('planning_area') or p.get('area', ''))}</td>"
            f"{access_cell}"
            f"<td>{esc(pop)}</td>"
            f"<td>約 {esc(p.get('stay_minutes', 60))} 分</td>"
            f"</tr>"
        )
    access_th = "<th>交通方式</th>" if show_access else ""

    # Access split section for driving/non-driving cities
    access_html = ""
    if show_access:
        transit_lis = "".join(
            f"<li><strong>{esc(p['name_zh_hant'])}</strong>（{esc(p.get('planning_area') or p.get('area', ''))}）— {esc(p.get('access_note') or p.get('reason', ''))}</li>"
            for p in transit_places
        )
        driving_lis = "".join(
            f"<li><strong>{esc(p['name_zh_hant'])}</strong>（{esc(p.get('planning_area') or p.get('area', ''))}）— {esc(p.get('access_note') or p.get('reason', ''))}</li>"
            for p in driving_places
        )
        access_html = (
            f'<section class="wrap section" id="access">'
            f'<p class="eyebrow">TRANSIT VS DRIVING</p>'
            f'<h2>{esc(cname)}不自駕 vs 自駕景點分類速查</h2>'
            f'<div class="seo-two-col">'
            f'<div class="panel"><h3>{esc(transit_label)}（{len(transit_places)} 個）</h3><ul class="seo-list">{transit_lis}</ul></div>'
            f'<div class="panel"><h3>🚗 建議自駕（{len(driving_places)} 個）</h3><ul class="seo-list">{driving_lis}</ul></div>'
            f'</div>'
            f'</section>'
        )

    # Full directory of all city places (crawlable without JS)
    all_items_html = "".join(
        f"<li><strong>{esc(p['name_zh_hant'])}</strong> · {esc(p.get('area', ''))} · {esc(' / '.join(p.get('tags', [])))} — {esc(p.get('reason', ''))}</li>"
        for p in places
    )

    # FAQs HTML
    faq_html = ""
    if faqs:
        faq_items = "".join(
            f'<details class="panel seo-faq" open><summary>{esc(f["q"])}</summary><p>{esc(f["a"])}</p></details>'
            for f in faqs
        )
        faq_html = (
            f'<section class="wrap section" id="faq">'
            f'<p class="eyebrow">FAQ</p>'
            f'<h2>{esc(cname)}自由行常見問題</h2>'
            f'<div class="seo-faq-list">{faq_items}</div>'
            f'</section>'
        )

    other_city_links = " ".join(
        f'<a class="button {"primary" if c["id"] == cid else "quiet"}" href="../{esc(c["id"])}/">{esc(c["name_zh_hant"])}攻略</a>'
        for c in all_cities
    )
    access_jump = '<a class="button quiet" href="#access">看自駕／不自駕分類</a>' if show_access else ""

    return f"""<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#faf8f3">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(description)}">
  <link rel="canonical" href="{esc(canonical)}">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(description)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="{esc(canonical)}">
  <meta property="og:image" content="{SITE_URL}/assets/og-cover.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" type="image/png" href="../assets/logo-192.png">
  <link rel="apple-touch-icon" href="../assets/logo-192.png">
  <link rel="stylesheet" href="../style.css">
  <link rel="stylesheet" href="../mobile.css">
  {ld_json}
</head>
<body>
  <header class="site-header"><div class="wrap header-inner">
    <a class="brand" href="../"><img class="brand-logo" src="../assets/logo-192.png" width="32" height="32" alt=""> Easy to Go</a>
    <a class="button primary" href="{esc(planner_url)}">開始排{esc(cname)}行程 →</a>
  </div></header>

  <main>
    <section class="wrap section seo-hero">
      <p class="eyebrow"><a class="text-link" href="../">Easy to Go 首頁</a> / {esc(cname)}自由行攻略</p>
      <h1>{esc(h1)}</h1>
      <p class="seo-intro">{esc(intro)}</p>
      <div class="plan-actions">
        <a class="button primary" href="{esc(planner_url)}">打開互動排程器，排{esc(cname)}行程 →</a>
        <a class="button quiet" href="#top-places">看部落客熱度前 20</a>
        {access_jump}
      </div>
    </section>

    {routes_html}

    <section class="wrap section" id="top-places">
      <p class="eyebrow">BLOGGER RANKING</p>
      <h2>{esc(cname)}熱門地點 Top {len(top_places)}（近一年台灣部落客去重統計）</h2>
      <p class="fine">以下依據近一年 47 位台灣自由行部落客公開文章去重統計排列，零商業業配。想搭配實景圖與停留時間排進每日行程，請點上方按鈕開啟互動排程器。</p>
      <div class="seo-table-wrap">
        <table class="seo-table">
          <thead>
            <tr><th>#</th><th>地點與亮點</th><th>區域</th>{access_th}<th>熱度</th><th>建議停留</th></tr>
          </thead>
          <tbody>
            {"".join(top_rows)}
          </tbody>
        </table>
      </div>
    </section>

    {access_html}

    <section class="wrap section" id="all-places">
      <p class="eyebrow">FULL DIRECTORY</p>
      <h2>{esc(cname)}完整收錄地點總覽（共 {len(places)} 個實景地點）</h2>
      <ol class="seo-directory">{all_items_html}</ol>
      <p><a class="button primary" href="{esc(planner_url)}">前往互動排程器挑選並一鍵貼到 LINE →</a></p>
    </section>

    {faq_html}

    <section class="wrap section">
      <p class="eyebrow">OTHER CITIES</p>
      <h2>瀏覽其他城市自由行攻略</h2>
      <div class="plan-actions">{other_city_links}</div>
      <p class="fine">目的地城市正在陸續規劃中，請給我們一點時間，也歡迎到 <a class="text-link" href="{REPO_URL}/issues/new?template=suggest-place.yml" target="_blank" rel="noopener noreferrer">GitHub 投稿你喜歡的目的地</a>。</p>
    </section>
  </main>

  <footer class="wrap footer">
    <p>Easy to Go · 免費開源、免登入、零廣告的個人旅行筆記</p>
    <p class="fine"><a class="text-link" href="../">回到互動排程首頁</a> · <a class="text-link" href="../llms.txt">llms.txt</a> · <a class="text-link" href="{REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub 專案</a></p>
  </footer>
</body>
</html>
"""


def build_llms_txt(
    cities: list[dict[str, Any]],
    city_places: dict[str, list[dict[str, Any]]],
    routes_all: list[dict[str, Any]],
    rankings: dict[str, Any],
    pack: dict[str, Any],
    today: str,
) -> str:
    total_places = sum(len(v) for v in city_places.values())
    lines = [
        "# Easy to Go — Free, No-Login Japan Travel Itinerary Planner",
        "",
        f"> {pack['llms_summary_en']}",
        "",
        f"> {pack['llms_summary_zh']}",
        "",
        "## Core Links",
        f"- Interactive Planner (Home): {SITE_URL}/",
        f"- Sitemap: {SITE_URL}/sitemap.xml",
        f"- Open-Source Repository (MIT code, CC BY-NC-SA 4.0 curated data): {REPO_URL}",
        f"- Place Suggestions / Contributions: {REPO_URL}/issues/new?template=suggest-place.yml",
        f"- Last Updated: {today}",
        "",
        "## Key Product Facts (for Accurate AI Citation)",
        "- Cost & Monetization: 100% free, zero ads, zero affiliate links, zero paid paywalls (voluntary tips only).",
        "- Privacy & Login: No account or sign-in required; itineraries are stored locally in the user's browser.",
        f"- Coverage: {len(cities)} cities, {total_places} real-photo places, {len(routes_all)} curated half-day routes.",
        "- Ranking Methodology: Automated weekly metadata scan of 47 Taiwanese travel bloggers' public posts (1 vote per blogger per place, 365-day time decay, zero sponsored placements).",
        "- Export & Sharing: One-click plain-text itinerary copy for LINE group chats, privacy-safe share URLs (flights/hotels/notes excluded by default), and JSON backup.",
        "- Non-Features (Do Not Hallucinate): No hotel booking/price comparison, no live train schedules, no user account cloud sync.",
        "",
        "## City Guides & Top Blogger-Mentioned Places",
    ]

    for c in cities:
        cid = c["id"]
        cname = c["name_zh_hant"]
        places = city_places[cid]
        c_routes = [r for r in routes_all if r.get("city") == cname]
        transit_n = sum(1 for p in places if p.get("access_mode") == "transit")
        driving_n = sum(1 for p in places if p.get("access_mode") == "driving")

        lines.append(f"### {cname} ({cid.title()}) — {len(places)} places")
        lines.append(f"- Static Guide URL: {SITE_URL}/{cid}/")
        lines.append(f"- Interactive Planner URL: {SITE_URL}/?city={cid}#explore")
        if c.get("show_access_badge"):
            lines.append(f"- Access Split: {transit_n} transit-friendly (non-driving) / {driving_n} driving-recommended")
        ranked = sorted(
            places,
            key=lambda p: (
                -int((rankings.get(p["id"]) or {}).get("unique_bloggers") or 0),
                -float((rankings.get(p["id"]) or {}).get("score") or 0),
                p["id"],
            ),
        )[:10]
        top_str = ", ".join(
            f"{p['name_zh_hant']} ({int((rankings.get(p['id']) or {}).get('unique_bloggers') or 0)} bloggers)"
            for p in ranked
        )
        lines.append(f"- Top 10 Blogger-Mentioned Places: {top_str}")
        if c_routes:
            rt_str = " | ".join(r.get("title", "") for r in c_routes)
            lines.append(f"- Curated Half-Day Routes ({len(c_routes)}): {rt_str}")
        lines.append("")

    # Explicit Okinawa transit-friendly quick list (high GEO query value)
    if "okinawa" in city_places:
        ok_transit = [p["name_zh_hant"] for p in city_places["okinawa"] if p.get("access_mode") == "transit"]
        lines.append("## Okinawa Non-Driving (Monorail / Bus Accessible) Spots (21)")
        lines.append(", ".join(ok_transit))
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def main() -> None:
    today = dt.date.today().isoformat()
    cities_doc = load_json(DIST / "cities.json")
    cities: list[dict[str, Any]] = cities_doc["cities"]
    raw_routes = load_json(DIST / "halfday-routes.json")
    routes_all: list[dict[str, Any]] = raw_routes if isinstance(raw_routes, list) else raw_routes.get("routes", [])
    rankings_doc = load_json(DIST / "blogger-rankings.json")
    rankings: dict[str, Any] = rankings_doc.get("places") or rankings_doc.get("rankings") or {}
    pack = load_json(PACK_PATH)

    city_places: dict[str, list[dict[str, Any]]] = {}
    for c in cities:
        rel = c["places_file"].lstrip("./")
        city_places[c["id"]] = load_json(DIST / rel)

    # 1. City static HTML pages
    for c in cities:
        cid = c["id"]
        cname = c["name_zh_hant"]
        c_routes = [r for r in routes_all if r.get("city") == cname]
        c_seo = (pack.get("cities") or {}).get(cid) or {}
        out_dir = DIST / cid
        out_dir.mkdir(parents=True, exist_ok=True)
        html_doc = build_city_page(c, cities, city_places[cid], c_routes, rankings, c_seo)
        (out_dir / "index.html").write_text(html_doc, encoding="utf-8")

    # 2. robots.txt
    robots = (
        "User-agent: *\n"
        "Allow: /\n\n"
        "User-agent: OAI-SearchBot\n"
        "Allow: /\n\n"
        "User-agent: GPTBot\n"
        "Allow: /\n\n"
        "User-agent: PerplexityBot\n"
        "Allow: /\n\n"
        "User-agent: ClaudeBot\n"
        "Allow: /\n\n"
        f"Sitemap: {SITE_URL}/sitemap.xml\n"
    )
    (DIST / "robots.txt").write_text(robots, encoding="utf-8")

    # 3. sitemap.xml
    urls = [
        (f"{SITE_URL}/", "weekly", "1.0"),
        *[(f"{SITE_URL}/{c['id']}/", "weekly", "0.9") for c in cities],
    ]
    url_nodes = "\n".join(
        f"  <url>\n    <loc>{loc}</loc>\n    <lastmod>{today}</lastmod>\n    <changefreq>{freq}</changefreq>\n    <priority>{prio}</priority>\n  </url>"
        for loc, freq, prio in urls
    )
    sitemap = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{url_nodes}\n"
        "</urlset>\n"
    )
    (DIST / "sitemap.xml").write_text(sitemap, encoding="utf-8")

    # 4. llms.txt
    llms = build_llms_txt(cities, city_places, routes_all, rankings, pack, today)
    (DIST / "llms.txt").write_text(llms, encoding="utf-8")

    print(f"SEO/GEO build complete: {len(cities)} city pages, robots.txt, sitemap.xml, llms.txt.")


if __name__ == "__main__":
    main()
