import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

const C = { ink: '#2F292B', muted: '#74696D', border: '#E8DDDA', surface: '#FFF9F6', peach: '#FFCCBB', coral: '#F78D7D', rose: '#CB9897', blue: '#9BB9C3', plum: '#947481' };
const MARKET = { trendyol: 'Trendyol', hepsiburada: 'Hepsiburada', amazon: 'Amazon.com.tr', mediamarkt: 'MediaMarkt', toyzz: 'Toyzz Shop', petlebi: 'Petlebi', arzum: 'Arzum', ikas: 'ikas', other: 'Diğer' };
const STOCK = { in_stock: 'Stokta var', low_stock: 'Az kaldı', out_of_stock: 'Tükendi', unknown: 'Bilinmiyor' };
const RECOMMENDATION = { sat: ['Satışa uygun', C.blue], dikkatli_ol: ['Temkinli ilerle', C.plum], satma: ['Şimdilik bekle', C.coral] };
const SCORE_LABEL = { competition: 'Rekabet', profitMargin: 'Kâr marjı', demand: 'Talep' };
const PAGE = { width: 794, height: 1123, contentHeight: 963 };
const COVER_IMAGE = { width: 658, height: 248 };

function esc(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function text(value, fallback = 'Belirtilmedi') { return String(value ?? '').trim() || fallback; }
function money(value) { if (value === null || value === undefined || value === '') return 'Belirtilmedi'; const n = Number(value); return Number.isFinite(n) ? `${n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL` : 'Belirtilmedi'; }
function number(value) { if (value === null || value === undefined || value === '') return 'Belirtilmedi'; const n = Number(value); return Number.isFinite(n) ? n.toLocaleString('tr-TR') : 'Belirtilmedi'; }
function marketplace(value) { return MARKET[String(value || '').toLowerCase()] || text(value); }
function dateLabel(value) {
  const date = value ? new Date(value) : new Date();
  return (Number.isNaN(date.getTime()) ? new Date() : date).toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' });
}
function safeUrl(value) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null; } catch { return null; } }
function host(value) { const url = safeUrl(value); return url ? new URL(url).hostname.replace(/^www\./, '') : text(value, 'Kaynak'); }
function list(value) { return Array.isArray(value) ? value : value ? [value] : []; }
function block(html, className = '') { return `<section class="report-block ${className}">${html}</section>`; }
function heading(index, title, description) { return `<div class="section-heading"><span>${esc(index)}</span><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div></div>`; }
function metric(label, value, detail = '') { return `<div class="metric"><span>${esc(label)}</span><strong>${esc(value)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</div>`; }
function textCard(label, value, accent = '') { return value ? block(`<div class="text-card ${accent}"><h3>${esc(label)}</h3><p>${esc(value)}</p></div>`) : ''; }

function loadCoverImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = setTimeout(() => finish(reject, new Error('Kapak görseli yüklenemedi.')), 4000);
    function finish(callback, value) {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      callback(value);
    }
    image.crossOrigin = 'anonymous';
    image.onload = () => finish(resolve, image);
    image.onerror = () => finish(reject, new Error('Kapak görseli yüklenemedi.'));
    image.src = url;
  });
}

async function prepareCoverImage(analysis) {
  const urls = new Set([analysis.generated_image_url, analysis.product_image].map(safeUrl).filter(Boolean));
  for (const url of urls) {
    try {
      const image = await loadCoverImage(url);
      const scale = Math.min(COVER_IMAGE.width / image.naturalWidth, COVER_IMAGE.height / image.naturalHeight);
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return { src: canvas.toDataURL('image/png'), width, height };
    } catch {
      // Try the next image. The report can still be exported without one.
    }
  }
  return null;
}

function normalizeSignals(signals = {}) {
  return {
    praises: signals.topPraises?.length ? signals.topPraises : (signals.whatTheyLove || []).map(feature => ({ feature })),
    complaints: signals.topComplaints?.length ? signals.topComplaints : (signals.whyTheyLeave || []).map(issue => ({ issue })),
    questions: signals.frequentQuestions?.length ? signals.frequentQuestions : (signals.keyDecisionFactors || []).map(question => ({ question })),
  };
}

function collectSources(analysis, signals) {
  const candidates = [analysis.source_url, ...list(analysis.ai_analysis?.sourceUrls), ...list(analysis.generated_content?.sourceUrls), ...list(analysis.competitor_data).map(item => item.url), ...signals.praises.map(item => item.sourceUrl), ...signals.complaints.map(item => item.sourceUrl)];
  return [...new Set(candidates.map(safeUrl).filter(Boolean))];
}

function buildBlocks(analysis, coverImage, videoUrl) {
  const score = Number(analysis.sell_score);
  const scoreReady = analysis.sell_score !== null && analysis.sell_score !== undefined && Number.isFinite(score);
  const recommendation = RECOMMENDATION[analysis.sell_recommendation] || RECOMMENDATION.dikkatli_ol;
  const breakdown = analysis.score_breakdown || {};
  const competitors = list(analysis.competitor_data);
  const signals = normalizeSignals(analysis.customer_signals);
  const content = analysis.generated_content || {};
  const priceRange = analysis.ai_analysis?.priceRange;
  const sources = collectSources(analysis, signals);
  const blocks = [];

  const coverMedia = coverImage
    ? `<div class="cover-image"><img src="${esc(coverImage.src)}" width="${coverImage.width}" height="${coverImage.height}" alt=""></div>`
    : '';
  const videoLink = videoUrl ? '<span class="cover-video">Ürün videosunu izle ↗</span>' : '';
  blocks.push(block(`<div class="cover-kicker">ÜRÜN ANALİZ RAPORU</div><h1>${esc(analysis.product_name || analysis.query || 'Ürün analizi')}</h1><div class="cover-meta"><span>${esc(marketplace(analysis.source_marketplace))}</span><span>${esc(dateLabel(analysis.created_at))}</span><span>Rapor no: ${esc(String(analysis.id || '').slice(0, 8).toUpperCase() || '—')}</span></div>${coverMedia}${videoLink}`, 'cover'));
  blocks.push(block(`<div class="decision"><div class="score" style="--score-color:${recommendation[1]}"><span>Satış skoru</span><strong>${scoreReady ? esc(score) : '—'}<small>/100</small></strong></div><div class="decision-copy"><span class="decision-label" style="color:${recommendation[1]}">${esc(recommendation[0])}</span><h2>Yönetici özeti</h2><p>${esc(analysis.ai_analysis?.marketPosition || content.marketPosition || 'Ürün; fiyat, rekabet, talep ve müşteri sinyalleri birlikte değerlendirilerek puanlanmıştır.')}</p></div></div>`));
  blocks.push(block(`${heading('01', 'Ürün özeti', 'Kaynak ürüne ait temel ticari göstergeler')}<div class="metrics-grid">${metric('Güncel fiyat', money(analysis.current_price), analysis.original_price ? `Liste: ${money(analysis.original_price)}` : '')}${metric('Stok durumu', STOCK[analysis.stock_status] || text(analysis.stock_status))}${metric('Puan', analysis.rating ? `${Number(analysis.rating).toFixed(1)} / 5` : 'Belirtilmedi', analysis.review_count ? `${number(analysis.review_count)} yorum` : '')}${metric('Pazaryeri', marketplace(analysis.source_marketplace), analysis.discount_percent ? `%${analysis.discount_percent} indirim` : '')}</div>`));

  if (Object.keys(breakdown).length) {
    blocks.push(block(`${heading('02', 'Skor gerekçeleri', 'Satış kararını oluşturan temel değerlendirme eksenleri')}<div class="score-list">${Object.entries(breakdown).map(([key, item]) => {
      const value = Math.max(0, Math.min(100, Number(item?.score) || 0));
      return `<div class="score-row"><div class="score-row-top"><strong>${esc(SCORE_LABEL[key] || key)}</strong><span>${esc(item?.label || '')} · ${value}/100</span></div><div class="score-track"><i style="width:${value}%"></i></div>${item?.note ? `<p>${esc(item.note)}</p>` : ''}</div>`;
    }).join('')}</div>`));
  }

  blocks.push(block(`${heading('03', 'Fiyat ve pazar analizi', 'Kaynak fiyatın pazar aralığı ve rakipler karşısındaki konumu')}<div class="metrics-grid three">${metric('Piyasa alt sınırı', money(priceRange?.min))}${metric('Kaynak fiyat', money(priceRange?.sourcePrice ?? analysis.current_price))}${metric('Piyasa üst sınırı', money(priceRange?.max))}</div>${priceRange?.position ? `<p class="section-note">Fiyat konumu: <strong>${esc(priceRange.position === 'low' ? 'Alt segment' : priceRange.position === 'high' ? 'Üst segment' : 'Orta segment')}</strong></p>` : ''}`));
  if (competitors.length) {
    blocks.push(block(`<div class="table-card"><div class="table-row table-head"><span>Pazaryeri</span><span>Ürün</span><span>Fiyat</span><span>Fark</span></div>${competitors.map(item => {
      const hasPrice = item.price !== null && item.price !== undefined && item.price !== '';
      const hasCurrentPrice = analysis.current_price !== null && analysis.current_price !== undefined && analysis.current_price !== '';
      const price = Number(item.price); const current = Number(analysis.current_price);
      const difference = hasPrice && hasCurrentPrice && Number.isFinite(price) && Number.isFinite(current) && current > 0 ? `${price >= current ? '+' : ''}${Math.round(((price - current) / current) * 100)}%` : '—';
      return `<div class="table-row"><span>${esc(marketplace(item.marketplace))}</span><span>${esc(text(item.name))}</span><span>${esc(money(item.price))}</span><span>${esc(difference)}</span></div>`;
    }).join('')}</div>`));
  }

  if (signals.praises.length || signals.complaints.length || signals.questions.length) {
    blocks.push(block(heading('04', 'Müşteri içgörüleri', 'Yorum ve soru sinyallerinden çıkarılan satın alma motivasyonları')));
    if (signals.praises.length) blocks.push(block(`<div class="insight-card"><h3>En çok övülenler</h3>${signals.praises.map(item => `<p><b>+</b><span>${esc(item.feature || item)}${item.sourceUrl ? `<small>Kaynak: ${esc(host(item.sourceUrl))}</small>` : ''}</span></p>`).join('')}</div>`));
    if (signals.complaints.length) blocks.push(block(`<div class="insight-card complaint"><h3>Riskler ve şikayetler</h3>${signals.complaints.map(item => `<p><b>−</b><span>${esc(item.issue || item)}${item.sourceUrl ? `<small>Kaynak: ${esc(host(item.sourceUrl))}</small>` : ''}</span></p>`).join('')}</div>`));
    signals.questions.forEach((item, index) => blocks.push(block(`<div class="question-card"><span>SORU ${String(index + 1).padStart(2, '0')}</span><h3>${esc(item.question || item)}</h3>${item.answer ? `<p>${esc(item.answer)}</p>` : ''}</div>`)));
  }

  if (content.optimizedTitle || content.shortDescription || content.keyFeatures?.length) {
    blocks.push(block(heading('05', 'Hazır satış içeriği', 'Ürün listelemesinde doğrudan kullanılabilecek optimize edilmiş metinler')));
    blocks.push(textCard('Optimize ürün başlığı', content.optimizedTitle, 'accent'));
    if (content.keyFeatures?.length) blocks.push(block(`<div class="text-card"><h3>Öne çıkarılacak özellikler</h3><ol class="feature-list">${content.keyFeatures.map(feature => `<li>${esc(feature)}</li>`).join('')}</ol></div>`));
    blocks.push(textCard('Kısa ürün açıklaması', content.shortDescription));
    blocks.push(textCard('En sık sorulan soruya cevap', content.faqAnswer, 'peach'));
    blocks.push(textCard('Fiyatlandırma tavsiyesi', content.pricingAdvice));
    blocks.push(textCard('Rakiplerden ayrışma önerisi', content.competitorAdvantage));
  }
  if (sources.length) blocks.push(block(`${heading('06', 'Kaynaklar', 'Analizde başvurulan ürün ve pazar sayfaları')}<div class="sources">${sources.map((url, index) => `<p><b>${index + 1}.</b><span>${esc(url)}</span></p>`).join('')}</div>`));
  blocks.push(block('<div class="disclaimer"><strong>Not</strong><p>Bu rapor, analiz tarihinde erişilebilen pazar verileri ve yapay zekâ değerlendirmesiyle hazırlanmıştır. Fiyat, stok ve rekabet koşulları zaman içinde değişebilir; ticari karar öncesinde güncel verileri yeniden kontrol edin.</p></div>'));
  return blocks.filter(Boolean);
}

function styles() {
  return `
    .pdf-report-root,.pdf-report-root *{box-sizing:border-box}.pdf-report-root{position:fixed;z-index:-9999;top:0;left:-10000px;width:${PAGE.width}px;color:${C.ink};font-family:Arial,"Helvetica Neue",sans-serif;font-size:14px;line-height:1.45}
    .pdf-page{position:relative;width:${PAGE.width}px;height:${PAGE.height}px;overflow:hidden;background:#fff;padding:72px 68px 88px}.page-accent{position:absolute;top:0;left:0;right:0;height:12px;background:${C.peach}}.page-brand{position:absolute;top:34px;left:68px;color:${C.plum};font-size:12px;font-weight:800;letter-spacing:1.6px}.page-footer{position:absolute;bottom:32px;left:68px;right:68px;padding-top:11px;border-top:1px solid ${C.border};display:flex;justify-content:space-between;color:${C.muted};font-size:10px}.page-content{height:${PAGE.contentHeight}px}.report-block{margin:0 0 18px}
    .cover{padding-top:18px;padding-bottom:8px;border-bottom:1px solid ${C.border}}.cover-kicker{color:${C.rose};font-size:11px;font-weight:800;letter-spacing:2.2px;margin-bottom:12px}.cover h1{margin:0;max-width:620px;font-size:31px;line-height:1.18;letter-spacing:-.7px}.cover-meta{display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:18px;color:${C.muted};font-size:11px}
    .cover-image{display:flex;justify-content:center;align-items:center;min-height:${COVER_IMAGE.height}px;margin-top:16px;background:${C.surface};border-radius:12px;overflow:hidden}.cover-image img{display:block}.cover-video{display:inline-block;margin:12px 0 4px;padding:8px 12px;border-radius:6px;background:${C.peach};color:${C.ink};font-size:12px;font-weight:700;text-decoration:underline}
    .decision{display:grid;grid-template-columns:158px 1fr;gap:26px;padding:24px;border:1px solid ${C.border};border-radius:16px;background:${C.surface}}.score{border-right:1px solid ${C.border}}.score>span{display:block;color:${C.muted};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px}.score>strong{display:block;color:var(--score-color);font-size:48px;line-height:1.1;margin-top:7px}.score small{color:${C.muted};font-size:15px}.decision-label{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px}.decision-copy h2{margin:5px 0 6px;font-size:18px}.decision-copy p{margin:0;color:${C.muted};font-size:12px}
    .section-heading{display:flex;align-items:flex-start;gap:13px;margin:8px 0 14px}.section-heading>span{display:flex;width:32px;height:32px;align-items:center;justify-content:center;flex:0 0 auto;border-radius:9px;background:${C.peach};color:${C.plum};font-size:10px;font-weight:800}.section-heading h2{margin:0;font-size:18px;line-height:1.2}.section-heading p{margin:3px 0 0;color:${C.muted};font-size:10.5px}
    .metrics-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.metrics-grid.three{grid-template-columns:repeat(3,1fr)}.metric{min-height:76px;padding:13px;border:1px solid ${C.border};border-radius:11px}.metric>span{display:block;color:${C.muted};font-size:9.5px;text-transform:uppercase;letter-spacing:.65px}.metric>strong{display:block;margin-top:6px;font-size:14px;line-height:1.2}.metric>small{display:block;margin-top:4px;color:${C.muted};font-size:9px}
    .score-list{display:grid;gap:13px}.score-row{padding:13px 15px;border:1px solid ${C.border};border-radius:11px}.score-row-top{display:flex;justify-content:space-between;gap:20px;font-size:11px}.score-row-top span,.score-row p{color:${C.muted}}.score-track{height:6px;margin-top:8px;overflow:hidden;border-radius:99px;background:#F0E8E5}.score-track i{display:block;height:100%;border-radius:inherit;background:${C.blue}}.score-row p{margin:7px 0 0;font-size:10.5px}.section-note{margin:10px 0 0;color:${C.muted};font-size:10.5px}
    .table-card{overflow:hidden;border:1px solid ${C.border};border-radius:12px}.table-row{display:grid;grid-template-columns:100px 1fr 95px 48px;gap:12px;align-items:center;min-height:43px;padding:9px 13px;border-top:1px solid ${C.border};font-size:10px}.table-row:first-child{border-top:0}.table-row span:nth-child(2){color:${C.muted}}.table-row span:nth-child(3),.table-row span:nth-child(4){text-align:right;font-weight:700}.table-head{min-height:34px;color:${C.muted};background:${C.surface};font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px}
    .insight-card{padding:16px 18px;border:1px solid ${C.border};border-left:5px solid ${C.blue};border-radius:12px}.insight-card.complaint{border-left-color:${C.coral}}.insight-card h3{margin:0 0 10px;font-size:14px}.insight-card>p{display:flex;gap:10px;margin:7px 0;color:${C.muted};font-size:11px}.insight-card>p b{color:${C.rose};font-size:15px;line-height:1.2}.insight-card>p span{flex:1}.insight-card small{display:block;margin-top:2px;color:${C.rose};font-size:8.5px}
    .question-card{padding:15px 18px;border:1px solid ${C.border};border-radius:12px;background:${C.surface}}.question-card>span{color:${C.rose};font-size:8.5px;font-weight:800;letter-spacing:1px}.question-card h3{margin:5px 0 0;font-size:12px}.question-card p{margin:6px 0 0;color:${C.muted};font-size:10.5px}.text-card{padding:17px 19px;border:1px solid ${C.border};border-radius:12px}.text-card.accent{border-color:${C.rose};background:${C.surface}}.text-card.peach{background:#FFF4EF}.text-card h3{margin:0 0 7px;color:${C.plum};font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.8px}.text-card p{margin:0;font-size:11.5px;white-space:pre-wrap}.feature-list{display:grid;grid-template-columns:repeat(2,1fr);gap:8px 22px;margin:0;padding-left:19px}.feature-list li{padding-left:3px;font-size:11px}
    .sources{padding:6px 0}.sources p{display:flex;gap:9px;margin:7px 0;color:${C.muted};font-size:9.5px;overflow-wrap:anywhere}.sources b{color:${C.rose}}.disclaimer{padding:15px 18px;border-radius:11px;background:${C.surface};color:${C.muted}}.disclaimer strong{display:block;margin-bottom:3px;color:${C.ink};font-size:10px}.disclaimer p{margin:0;font-size:9.5px}
  `;
}

function createPage(root, title, pageNumber) {
  const page = document.createElement('div');
  page.className = 'pdf-page';
  page.innerHTML = `<div class="page-accent"></div><div class="page-brand">SAASBRIDGE</div><div class="page-content"></div><div class="page-footer"><span>${esc(title)}</span><span>Sayfa ${pageNumber}</span></div>`;
  root.appendChild(page);
  return page.querySelector('.page-content');
}

function createReport(analysis, coverImage, videoUrl) {
  const root = document.createElement('div'); root.className = 'pdf-report-root';
  const style = document.createElement('style'); style.textContent = styles(); root.appendChild(style); document.body.appendChild(root);
  const title = analysis.product_name || analysis.query || 'Ürün analizi';
  let pageNumber = 1; let content = createPage(root, title, pageNumber);
  buildBlocks(analysis, coverImage, videoUrl).forEach(html => {
    const template = document.createElement('template'); template.innerHTML = html.trim(); const element = template.content.firstElementChild; content.appendChild(element);
    if (content.scrollHeight > content.clientHeight) { content.removeChild(element); pageNumber += 1; content = createPage(root, title, pageNumber); content.appendChild(element); }
  });
  return root;
}

function filename(value) { return text(value, 'saasbridge-analiz').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).toLowerCase() || 'saasbridge-analiz'; }

export async function exportAnalysisPDF(analysis, requestedFilename = 'saasbridge-analiz', { videoUrl } = {}) {
  if (!analysis) throw new Error('PDF oluşturmak için analiz verisi bulunamadı.');
  let report;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const linkUrl = safeUrl(analysis.generated_video_url) || safeUrl(videoUrl);
  try {
    const coverImage = await prepareCoverImage(analysis);
    report = createReport(analysis, coverImage, linkUrl);
    const pages = [...report.querySelectorAll('.pdf-page')];
    for (let index = 0; index < pages.length; index += 1) {
      if (index > 0) pdf.addPage();
      const page = pages[index];
      const canvas = await html2canvas(page, { backgroundColor: '#FFFFFF', scale: 1.5, useCORS: true, logging: false });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      pdf.addImage(canvas.toDataURL('image/jpeg', .94), 'JPEG', 0, 0, pageWidth, pageHeight, undefined, 'FAST');
      const link = page.querySelector('.cover-video');
      if (link && linkUrl) {
        const pageRect = page.getBoundingClientRect();
        const linkRect = link.getBoundingClientRect();
        const scaleX = pageWidth / pageRect.width;
        const scaleY = pageHeight / pageRect.height;
        pdf.link(
          (linkRect.left - pageRect.left) * scaleX,
          (linkRect.top - pageRect.top) * scaleY,
          linkRect.width * scaleX,
          linkRect.height * scaleY,
          { url: linkUrl },
        );
      }
    }
    pdf.save(`${filename(requestedFilename)}-${new Date().toISOString().slice(0, 10)}.pdf`);
  } finally { report?.remove(); }
}
