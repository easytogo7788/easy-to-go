const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SITE_URL = 'https://easytogo-jp.pages.dev';

test('SEO/GEO core files (robots.txt, sitemap.xml, llms.txt) exist and reference canonical URLs', () => {
  const cities = JSON.parse(fs.readFileSync(path.join(DIST, 'cities.json'), 'utf8')).cities;
  const robots = fs.readFileSync(path.join(DIST, 'robots.txt'), 'utf8');
  assert.match(robots, /User-agent:\s*\*/);
  assert.match(robots, /OAI-SearchBot/);
  assert.match(robots, /PerplexityBot/);
  assert.match(robots, new RegExp(`Sitemap:\\s*${SITE_URL.replace(/\./g, '\\.')}/sitemap\\.xml`));

  const sitemap = fs.readFileSync(path.join(DIST, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes(`<loc>${SITE_URL}/</loc>`));
  for (const c of cities) {
    assert.ok(sitemap.includes(`<loc>${SITE_URL}/${c.id}/</loc>`), `sitemap missing ${c.id}`);
  }

  const llms = fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8');
  assert.ok(llms.includes(`${SITE_URL}/`));
  assert.ok(llms.includes('Okinawa Non-Driving'));
  for (const c of cities) {
    assert.ok(llms.includes(`${SITE_URL}/${c.id}/`), `llms.txt missing ${c.id}`);
  }
});

test('Homepage has canonical link, valid WebApplication + FAQPage JSON-LD, and city guide links', () => {
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  assert.ok(html.includes(`<link rel="canonical" href="${SITE_URL}/">`));
  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'Homepage missing JSON-LD');
  const parsed = JSON.parse(ldMatch[1]);
  const types = parsed['@graph'].map(item => item['@type']);
  assert.ok(types.includes('WebApplication'));
  assert.ok(types.includes('FAQPage'));
  for (const cid of ['tokyo', 'osaka', 'fukuoka', 'okinawa']) {
    assert.ok(html.includes(`href="${cid}/"`), `Homepage missing link to ${cid}/`);
  }
});

test('Every city in cities.json has a valid, zero-inline-JS static SEO/GEO guide page', () => {
  const cities = JSON.parse(fs.readFileSync(path.join(DIST, 'cities.json'), 'utf8')).cities;
  for (const c of cities) {
    const pagePath = path.join(DIST, c.id, 'index.html');
    assert.ok(fs.existsSync(pagePath), `Missing static guide for ${c.id}`);
    const html = fs.readFileSync(pagePath, 'utf8');
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_URL}/${c.id}/">`));
    assert.ok(html.includes(`../?city=${c.id}#explore`));
    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, `Missing JSON-LD in ${c.id}/index.html`);
    const parsed = JSON.parse(ldMatch[1]);
    const types = parsed['@graph'].map(item => item['@type']);
    assert.ok(types.includes('WebPage'));
    assert.ok(types.includes('BreadcrumbList'));
    assert.ok(types.includes('ItemList'));
    assert.ok(types.includes('FAQPage'));
    // Ensure zero executable inline <script> tags (only application/ld+json allowed)
    const nonLdScripts = [...html.matchAll(/<script\b([^>]*)>/gi)].filter(
      m => !/type=["']application\/ld\+json["']/i.test(m[1])
    );
    assert.equal(nonLdScripts.length, 0, `${c.id}/index.html must not contain executable inline scripts`);
  }
  const seasonalPath = path.join(DIST, 'seasonal', 'index.html');
  assert.ok(fs.existsSync(seasonalPath), 'Missing static guide for seasonal/');
  const seasonalHtml = fs.readFileSync(seasonalPath, 'utf8');
  assert.ok(seasonalHtml.includes(`<link rel="canonical" href="${SITE_URL}/seasonal/">`));
  assert.ok(seasonalHtml.includes('tenki.jp'));
  assert.ok(seasonalHtml.includes('eplus.jp'));
});
