import express from 'express';
import { supabase } from '../supabase/client.js';
import { normalizeProductImage, scrapeProductPage, scrapeCompetitorPages } from '../scrapers/scrapedo.js';
import { analyzeWithWiro } from '../agents/wiro.js';
import { generateProductImage, startVideoGeneration } from '../generators/fal.js';

const router = express.Router();

router.post('/', async (req, res) => {
  const { query, queryType = 'link' } = req.body;
  if (!query) return res.status(400).json({ error: 'query alanı zorunlu' });

  const { data: analysis, error } = await supabase
    .from('analyses')
    .insert({ query, query_type: queryType, status: 'pending' })
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Analiz başlatılamadı' });

  res.json({ id: analysis.id, status: 'pending' });

  processAnalysis(analysis.id, query).catch(async (err) => {
    console.error(`[analysis:${analysis.id}] failed:`, err.message);
    await supabase.from('analyses').update({
      status: 'error',
      error_message: err.message,
    }).eq('id', analysis.id);
  });
});

router.get('/:id', async (req, res) => {
  const { data, error } = await supabase
    .from('analyses')
    .select('*')
    .eq('id', req.params.id)
    .single();

  if (error || !data) return res.status(404).json({ error: 'Analiz bulunamadı' });
  res.json(data);
});

router.get('/', async (req, res) => {
  const { data, error } = await supabase
    .from('analyses')
    .select('id, created_at, query, query_type, status, product_name, product_image, sell_score, sell_recommendation, source_marketplace')
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) return res.status(500).json({ error: 'Listelenemedi' });
  res.json(data);
});

async function processAnalysis(id, url) {
  const db = (patch) => supabase.from('analyses').update(patch).eq('id', id);

  // ── 1. Scrape.do — kaynak sayfa (HTML, hiç parse etmiyoruz) ─────────────
  await db({ status: 'scraping' });
  console.log(`[scrape.do] Fetching source: ${url}`);

  const source = await scrapeProductPage(url);
  let productImage = source.image;
  let videoProductName = source.title;

  if (!productImage) {
    const { data: previous, error } = await supabase
      .from('analyses')
      .select('product_image, product_name')
      .eq('source_url', url)
      .neq('id', id)
      .not('product_image', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error(`[analysis:${id}] Previous product image lookup failed:`, error.message);
    } else {
      productImage = normalizeProductImage(previous?.product_image, url);
      if (productImage) videoProductName = previous.product_name || videoProductName;
    }
  }

  if (productImage) {
    await db({ source_url: url, source_marketplace: source.marketplace, product_image: productImage });
  }

  // ── 2. fal.ai video — ürün görseli bulunur bulunmaz başlat ───────────────
  let falVideoRequestId = null;
  if (productImage) {
    try {
      falVideoRequestId = await startVideoGeneration(productImage, videoProductName);
      await db({ fal_video_request_id: falVideoRequestId });
      console.log(`[fal] Video job started: ${falVideoRequestId}`);
    } catch (err) {
      console.error(`[analysis:${id}] fal video start failed:`, err.status, err.body?.type || err.message);
    }
  }

  // ── 3. Scrape.do — rakip sayfalar (kaynak #2 ve #3) ─────────────────────
  console.log('[scrape.do] Fetching competitor pages...');
  const competitorPages = await scrapeCompetitorPages(
    // İlk scrape sonucu ürün adını bilmiyoruz, geçici olarak URL'den çıkar
    extractKeywordFromUrl(url),
    source.marketplace
  );
  console.log(`[scrape.do] Got ${competitorPages.length} competitor page(s)`);

  // ── 4. Wiro — ham HTML'leri ver, her şeyi çıkar + analiz et ─────────────
  await db({ status: 'analyzing' });
  console.log('[wiro] Analyzing with LLM...');

  const wiro = await analyzeWithWiro({
    sourceHtml: source.html,
    sourceUrl: url,
    competitorPages,
  });

  console.log(`[wiro] Done. Score: ${wiro.sellScore}, Product: ${wiro.product?.name}`);

  const p = wiro.product || {};
  const competitors = wiro.competitors || [];

  // ── 5. Supabase — Wiro çıktısını kaydet ─────────────────────────────────
  await db({
    status: 'generating',
    source_url: url,
    source_marketplace: source.marketplace,
    product_name: p.name,
    product_image: productImage,
    current_price: p.currentPrice,
    original_price: p.originalPrice,
    discount_percent: (p.originalPrice && p.currentPrice)
      ? Math.round((1 - p.currentPrice / p.originalPrice) * 100)
      : null,
    stock_status: p.stockStatus,
    rating: p.rating,
    review_count: p.reviewCount,
    sales_count: p.salesCount,
    favorite_count: p.favoriteCount,
    competitor_data: competitors,
    sell_score: wiro.sellScore,
    sell_recommendation: wiro.sellRecommendation,
    score_breakdown: wiro.scoreBreakdown,
    ai_analysis: {
      marketPosition: wiro.marketPosition,
      priceRange: wiro.priceRange,
      sourceUrls: wiro.sourceUrls,
    },
    customer_signals: wiro.customerInsights,
    generated_content: {
      optimizedTitle: wiro.salesContent?.optimizedTitle,
      shortDescription: wiro.salesContent?.shortDescription,
      keyFeatures: wiro.salesContent?.topFeatures,
      faqAnswer: wiro.salesContent?.faqAnswer,
      pricingAdvice: wiro.salesContent?.pricingAdvice,
      competitorAdvantage: wiro.salesContent?.competitorAdvantage,
      marketPosition: wiro.marketPosition,
      sourceUrls: wiro.sourceUrls,
    },
  });

  // ── 6. fal.ai — ürün görseli üret (Wiro'nun prompt'uyla) ────────────────
  let generatedImageUrl = null;
  if (wiro.imagePrompt) {
    try {
      generatedImageUrl = await generateProductImage(productImage, wiro.imagePrompt);
      console.log(`[fal] Image generated: ${generatedImageUrl}`);
    } catch (err) {
      console.error('[fal] Image failed:', err.message);
    }
  }

  // Kaynak sayfada ürün görseli yoksa üretilen AI görselini video için yedek
  // olarak kullan. Kaynak görselle iş zaten başladıysa ikinci bir iş oluşturma.
  if (!falVideoRequestId && generatedImageUrl) {
    try {
      falVideoRequestId = await startVideoGeneration(generatedImageUrl, p.name || videoProductName);
      await db({
        generated_image_url: generatedImageUrl,
        fal_video_request_id: falVideoRequestId,
      });
      console.log(`[fal] Video job started with generated image: ${falVideoRequestId}`);
    } catch (err) {
      console.error(`[analysis:${id}] fal video fallback start failed:`, err.status, err.body?.type || err.message);
    }
  }

  await db({
    status: 'completed',
    generated_image_url: generatedImageUrl,
    fal_video_request_id: falVideoRequestId,
  });

  console.log(`[analysis:${id}] Complete ✓`);
}

// Extract search keyword from product URL
function extractKeywordFromUrl(url) {
  try {
    const decoded = decodeURIComponent(url);
    // Trendyol: /brand/product-name-p-123 → product-name
    // HB: /product-name-pm-XYZ → product-name
    const path = new URL(decoded).pathname;
    const slug = path.split('/').filter(Boolean).pop() || '';
    return slug
      .replace(/-p-\d+$/, '')     // Trendyol
      .replace(/-pm-[A-Z0-9]+$/, '') // HB
      .replace(/\/dp\/[A-Z0-9]+/, '') // Amazon
      .replace(/-/g, ' ')
      .substring(0, 60)
      .trim() || 'ürün';
  } catch {
    return 'ürün';
  }
}

export default router;
