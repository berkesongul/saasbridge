import axios from 'axios';
import { load } from 'cheerio';

const TOKEN = process.env.SCRAPEDO_TOKEN;
const BASE = 'https://api.scrape.do/';

// Wiro receives the raw HTML for analysis.
async function fetchHtml(url) {
  const { data } = await axios.get(BASE, {
    params: {
      token: TOKEN,
      url,
      render: 'true',
      geoCode: 'TR',
      super: 'true',
    },
    timeout: 90000,
    headers: { 'Accept-Encoding': 'gzip' },
  });
  return data;
}

export async function scrapeProductPage(url) {
  const marketplace = detectMarketplace(url);
  const html = await fetchHtml(url);
  const $ = load(html);

  return {
    marketplace,
    sourceUrl: url,
    html,
    title: $('meta[property="og:title"]').attr('content')?.trim()
      || $('meta[name="twitter:title"]').attr('content')?.trim()
      || $('title').first().text().trim(),
    image: extractProductImage($, url),
  };
}

// Source #2+: fetch competitor search pages (Scrape.do request #2 and #3)
export async function scrapeCompetitorPages(productName, excludeMarketplace) {
  const targets = getTargets(excludeMarketplace, productName).slice(0, 2);

  const results = await Promise.allSettled(
    targets.map(async ({ marketplace, searchUrl }) => {
      const html = await fetchHtml(searchUrl);
      return { marketplace, url: searchUrl, html };
    })
  );


  return results
    .filter(r => r.status === 'fulfilled')
    .map(r => r.value);
}

function detectMarketplace(url) {
  if (url.includes('trendyol.com')) return 'trendyol';
  if (url.includes('hepsiburada.com')) return 'hepsiburada';
  if (url.includes('amazon.com.tr')) return 'amazon';
  if (url.includes('n11.com')) return 'n11';
  if (url.includes('pttavm.com')) return 'pttavm';
  if (url.includes('pazarama.com')) return 'pazarama';
  if (url.includes('mediamarkt.com.tr')) return 'mediamarkt';
  if (url.includes('toyzzshop.com')) return 'toyzz';
  if (url.includes('petlebi.com')) return 'petlebi';
  if (url.includes('arzum.com.tr')) return 'arzum';
  if (url.includes('kitapyurdu.com')) return 'kitapyurdu';
  if (url.includes('decathlon.com.tr')) return 'decathlon';
  if (url.includes('vatanbilgisayar.com')) return 'vatan';
  return 'other';
}

function getTargets(excludeMarketplace, productName) {
  const q = encodeURIComponent(productName);
  return [
    { marketplace: 'trendyol', searchUrl: `https://www.trendyol.com/sr?q=${q}` },
    { marketplace: 'hepsiburada', searchUrl: `https://www.hepsiburada.com/ara?q=${q}` },
    { marketplace: 'amazon', searchUrl: `https://www.amazon.com.tr/s?k=${q}` },
    { marketplace: 'n11', searchUrl: `https://www.n11.com/arama?q=${q}` },
    { marketplace: 'pazarama', searchUrl: `https://www.pazarama.com/search?q=${q}` },
  ].filter(t => t.marketplace !== excludeMarketplace);
}

export function normalizeProductImage(value, pageUrl) {
  if (typeof value !== 'string' || !value.trim()) return null;

  const decoded = value.trim().replace(/\\u002f|\\\//gi, '/').replace(/\\u0026/gi, '&');
  if (decoded.includes('\\')) return null;

  try {
    const url = new URL(decoded, pageUrl);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    if (/(?:^|[\/_.-])(?:marketing|banner|logo|placeholder)(?:[\/_.-]|$)/i.test(decodeURIComponent(url.pathname))) return null;
    return url.href;
  } catch {
    return null;
  }
}

function findProductImage(node, pageUrl) {
  if (Array.isArray(node)) {
    for (const entry of node) {
      const image = findProductImage(entry, pageUrl);
      if (image) return image;
    }
    return null;
  }
  if (!node || typeof node !== 'object') return null;
  if ([node['@type']].flat().includes('Product')) {
    for (const entry of [node.image].flat()) {
      const value = typeof entry === 'string' ? entry : entry?.contentUrl || entry?.url;
      const image = normalizeProductImage(value, pageUrl);
      if (image) return image;
    }
  }
  return findProductImage(node['@graph'], pageUrl) || findProductImage(node.mainEntity, pageUrl);
}

function extractProductImage($, pageUrl) {
  for (const script of $('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse($(script).text());
    } catch {
      continue;
    }
    const image = findProductImage(data, pageUrl);
    if (image) return image;
  }

  const metadata = $('meta[property="og:image"], meta[name="twitter:image"]');
  for (const tag of metadata) {
    const image = normalizeProductImage($(tag).attr('content'), pageUrl);
    if (image) return image;
  }
  return null;
}
