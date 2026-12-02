# SaasBridge — Agent & Geliştirici Rehberi

## Hızlı Başlangıç

```bash
nvm use 22        # Node 22 ZORUNLU (Supabase JS v2 Node 22+ ister)

# Backend
cd backend
npm install
npm run dev        # http://localhost:3001

# Frontend (ayrı terminal)
cd frontend
npm install
npm run dev        # http://localhost:5173
```

## Ortam Değişkenleri

### backend/.env
```
SUPABASE_URL=https://cswmlidryenwiwjuxuox.supabase.co
SUPABASE_ANON_KEY=sb_publishable_XqyiEkEibT9nT8U9TyXJfg_cpoc2m-h

SCRAPEDO_TOKEN=12c03eb893814ef2a013939ade8d7d10617631409bc

WIRO_API_KEY=v245nwzfwkkc99cvug4k3nni1hpivgzk
WIRO_API_SECRET=cb726c762264ce4583f453c9a35060c3b46ef2b5008949ae4f168011a711abb3
WIRO_BASE_URL=https://llm.wiro.ai
WIRO_MODEL=deepseek/v4-1-flash

FAL_KEY=fal_sk_3ccf9f9c59264515b200b08d5ef11429:11788d17912725908b42eef4b99ffc28

PORT=3001
FRONTEND_URL=http://localhost:5173
```

### frontend/.env
```
VITE_API_URL=http://localhost:3001
```

## Supabase Kurulum

Schema zaten uygulandı. Sıfırdan kurulum:
```bash
# supabase/migrations/20261202000000_initial_schema.sql dosyasını çalıştır
supabase login
supabase link --project-ref cswmlidryenwiwjuxuox
supabase db push
```
**NOT:** `gen_random_uuid()` kullan, `uuid_generate_v4()` Supabase'de çalışmaz.

## API Endpoint'leri

| Endpoint | Method | Açıklama |
|----------|--------|----------|
| `/api/health` | GET | Sağlık kontrolü |
| `/api/analyze` | POST | Yeni analiz başlat (`{query, queryType}`) |
| `/api/analyze/:id` | GET | Analiz durumu/sonucu (polling) |
| `/api/analyze` | GET | Son 20 analiz listesi |
| `/api/video/status/:id` | GET | fal.ai video durumu |
| `/api/marketplace/ikas-products?q=...` | GET | dolceev ikas'ta ürün ara |
| `/api/marketplace/push-to-ikas` | POST | AI görseli ikas ürününe yükle (`{analysisId, productId, currentImages}`) |

## Kritik API Notları

### Scrape.do
```js
// super=true ZORUNLU — olmadan HB/TY 502 döner (ROTATION_FAILED)
params: { token, url, render: 'true', geoCode: 'TR', super: 'true' }
```

### Wiro AI
```js
// llm.wiro.ai — api.wiro.ai ÇALIŞMAZ
// Auth: Bearer KEY:SECRET (iki parça birleşik)
// Model: deepseek/v4-1-flash (json_object format destekler)
POST https://llm.wiro.ai/v1/chat/completions
Authorization: Bearer v245nwzfwkkc99cvug4k3nni1hpivgzk:cb726c762264ce4583f453c9a35060c3b46ef2b5008949ae4f168011a711abb3
```

### ikas (dolceev.myikas.com)
```js
// OAuth2: POST https://dolceev.myikas.com/api/admin/oauth/token
//         body: { grant_type: 'client_credentials', client_id, client_secret }
//         → access_token (Bearer, in-memory cache)
// GraphQL: https://dolceev.myikas.com/api/admin/graphql
// Env: IKAS_CLIENT_ID, IKAS_CLIENT_SECRET, IKAS_STORE_URL=https://dolceev.myikas.com
// Dosya: backend/src/integrations/ikas.js
// Akış: getAccessToken() → searchIkasProducts() → uploadImageFromUrl() → addImageToProduct()
```

### fal.ai
```js
// SDK result wrapper: result.data.images[0].url (not result.images[0].url)
// Video modeli: fal-ai/minimax/video-01-live/image-to-video
// İlk kare için kaynak ürün görseli image_url alanında gönderilir.
// Image model: fal-ai/flux/schnell
fal.config({ credentials: process.env.FAL_KEY });
```

## Sponsor API Akışı (Demo için kritik)

```
1. URL submit → backend/src/routes/analyze.js → processAnalysis()
2. scrapeProductPage()     → Scrape.do (kaynak sayfa, super=true)   ← Scrape.do #1
3. startVideoGeneration()  → geçerli kaynak görseli varsa fal.ai kuyruğuna ekle
4. scrapeCompetitorPages() → Scrape.do (2 rakip arama sayfası)       ← Scrape.do #2+
5. analyzeWithWiro()       → llm.wiro.ai (ham HTML → full JSON)      ← Wiro
6. generateProductImage()  → fal.ai flux/schnell                     ← fal.ai
7. Video işi yoksa üretilen görselle fal.ai kuyruğuna ekle
```

## Wiro JSON Çıktı Yapısı

Wiro şu alanları döndürür — frontend'in beklediği JSONB şeması:
```json
{
  "product": { "name", "currentPrice", "originalPrice", "stockStatus", "rating", "reviewCount" },
  "sellScore": 0-100,
  "sellRecommendation": "sat|satma|dikkatli_ol",
  "scoreBreakdown": { "competition": {score,label,note}, "profitMargin", "demand" },
  "priceRange": { "min", "max", "sourcePrice", "position": "low|mid|high" },
  "competitors": [{ "marketplace", "name", "price", "url" }],
  "customerInsights": {
    "topPraises": [{ "feature", "sourceUrl" }],
    "topComplaints": [{ "issue", "sourceUrl" }],
    "frequentQuestions": [{ "question", "answer" }]
  },
  "salesContent": { "optimizedTitle", "shortDescription", "topFeatures", "faqAnswer", "pricingAdvice", "competitorAdvantage" },
  "imagePrompt": "English prompt for fal.ai"
}
```

## Frontend Dashboard Bileşenleri

| Bileşen | Veri kaynağı | Açıklama |
|---------|-------------|---------|
| `ScoreCard` | `sell_score`, `score_breakdown` | Trafik ışığı + 3 eksen bar |
| `ProductInfo` | `current_price`, `stock_status`, `rating` | Ürün özeti |
| `PazarKarti` | `ai_analysis.priceRange`, `competitor_data` | Fiyat aralığı bar + marketplace fiyatları |
| `CompetitorTable` | `competitor_data` | Rakip fiyat tablosu |
| `CustomerSignals` | `customer_signals` | topPraises/topComplaints + kaynak linkleri + FAQ |
| `ContentSection` | `generated_content` | Satış kiti: başlık, açıklama, özellikler, FAQ cevap |
| `VideoSection` | `generated_image_url`, video polling | fal.ai görsel + video |

## Frontend Tasarım Sistemi

- Ana palet: `#FFCCBB`, `#F78D7D`, `#CB9897`, `#9BB9C3`, `#947481`.
- Logo: `/logo.svg.svg`; favicon: `/favicon.svg`.
- Pazaryeri marka görselleri: `/brands/trendyol-logo.png`, `/brands/ikas-logo.png`, `/brands/hepsiburada-logo.png` ve `/brands/amazon.png`.
- Ortak pazaryeri sunumu için `src/components/MarketplaceBrand.jsx` kullanılmalı; logo/isim sunumunu bileşenlerde tekrar oluşturmayın.
- Arayüz dili açık zeminli, editoryal ve veri odaklıdır. Gereksiz gradient, emoji, neon parıltı, yoğun pill ve iç içe kart kullanımından kaçının.
- Her kullanıcı talebinin sonunda bu dosyadaki kalıcı teknik kuralları ve `project_memory.mdf` değişiklik günlüğünü güncelleyin.

## Son Değişiklikler

### 2026-12-02 — Video için kaynak görsel doğrulaması

- Ürün JSON-LD görseli, paylaşım meta etiketlerinden önce değerlendirilir. Görsel URL’sindeki kaçışlar çözülür ve reklam, banner, logo ve yer tutucu yolları elenir. Geçmiş kayıtlardaki kaynak görseller de aynı kontrolden geçer.
- Geçerli kaynak görseli bulunmazsa AI ürün görseliyle video başlatılır. Sayfanın HTML’inde rastgele bulunan CDN görselleri kullanılmaz.

### 2026-12-02 — Video için üretilen görsel yedeği

- Kaynak ürün görseli bulunamadığında fal.ai ile üretilen AI ürün görseli video üretiminin ilk karesi olarak kullanılır. Kaynak görselle video işi başladıysa ikinci iş açılmaz.

### 2026-12-02 — PDF kapak görseli ve video bağlantısı

- PDF kapağı üretilen ürün görselini, yüklenemezse kaynak ürün görselini kullanır. Hazır videolar kapakta tıklanabilir bağlantı olarak yer alır.

### 2026-12-02 — Header marka adı

- Ana sayfa header alanında logo yanındaki marka adı ve logo alternatif metni `autoship` olarak güncellendi.

### 2026-12-02 — Örnek Trendyol bağlantısında 404 incelemesi

- Airfryer analiz kaydı yerel API'den okunabildi. Kayıt, ürün verileri oluşmadan 404 ile kapanmıştı. Aynı URL'nin daha sonra Scrape.do üzerinden kontrolünde başlık ve görsel döndü.

### 2026-12-02 — Veri tabanlı PDF analiz raporu

- `PDF İndir` artık dashboard ekran görüntüsünü dışa aktarmaz. Analiz verilerinden ürün özeti, satış kararı, skor gerekçeleri, pazar/rakip analizi, müşteri içgörüleri, satış içeriği ve kaynaklar içeren sayfalanmış bir A4 raporu üretir.
- PDF sayfalarında ortak başlık, ürün adı, sayfa numarası ve rapor notu bulunur. Türkçe karakterler tarayıcı tabanlı rapor render akışıyla korunur.

### 2026-12-02 — Video yanıt süresi incelemesi

- Son tamamlanan video işinde fal.ai `metrics.inference_time` değerini 469,7 saniye olarak bildirdi. Bu ölçüm modelin çalışma süresidir. Arayüz video durumunu 5 saniye arayla kontrol eder.

### 2026-12-02 — Banner logo kullanımı

- Ana sayfa banner’ında başlık ve ürün arama formu solda, büyük `/logo.svg.svg` görseli sağda yer alır. Mobilde logo formun altına geçer.

### 2026-12-02 — Video için kaynak görsel yedeği

- Kaynak sayfa görsel döndürmezse video için yalnızca aynı ürün URL’sine ait önceki kaynak görseli kullanılır. Görsel bulunamadığında arayüz video işinin neden başlamadığını açıklar.

### 2026-12-02 — Hepsiburada logosu

- Hepsiburada satırlarında harf rozeti yerine `/brands/hepsiburada-logo.png` ortak `MarketplaceBrand` bileşeni üzerinden gösteriliyor.

### 2026-12-02 — Ürün referanslı video

- MiniMax video isteği image-to-video adresine geçirildi. Kaynak ürün görseli ve sayfa başlığı kullanılıyor. Prompt ürünün görünümünü koruyup hareketi hafif kamera yaklaşmasıyla sınırlıyor.

### 2026-12-02 — Tarayıcı başlığı

- Frontend tarayıcı başlığı `Autoship - make your ship easier1` olarak güncellendi.

### 2026-12-02 — Video oynatma doğrulaması

- Son analiz için fal.ai video sonucunu döndürdü. Kullanıcı videonun analiz ekranında açıldığını doğruladı.

### 2026-12-02 — Amazon logosu

- Amazon görseli ortak `MarketplaceBrand` bileşenine eklendi.

### 2026-12-02 — Backend açılış hatası

- `fal.js` içindeki birleşmiş iki video durum akışı tek bir `try/catch` bloğunda toplandı. Kuyruk işlemlerinde güncel MiniMax model adresi ortak kullanılıyor.

### 2026-12-02 — fal.ai video sonucu

- Eski model adresi video sonucu alınırken `403 endpoint_not_priced` döndürüyordu. Yeni işler LTX 2.3 Fast ile 6 saniyelik klip ister.
- Kalıcı fal.ai hataları ve video URL'si eksik sonuçlar başarısız durumuna çevrilir. Arayüz, üretim süresi tahmini yerine klip uzunluğunu gösterir.
- Canlı fal.ai testi 33 saniyede erişilebilir bir MP4 döndürdü.

### 2026-12-02 — Video bekleme metni

- Video üretilirken arayüzde gösterilen süre tahmini 5–8 saniye olarak güncellendi.
- fal.ai video isteği `num_frames: 25` ve `fps: 7` gönderir. Bu ayarlar yaklaşık 3,6 saniyelik oynatma süresine karşılık gelir.

### 2026-12-02 — Frontend görsel yenileme

- Eski koyu/neon tema yeni pastel palete geçirildi; DM Sans + Manrope tipografi sistemi eklendi.
- Ana sayfa sade, editoryal hero ve çizgisel özellik anlatımıyla yenilendi.
- Yeni SaasBridge logo ve favicon varlıkları arayüze bağlandı.
- Analiz skorundaki trafik ışığı kaldırılıp sade sayısal skor kartına dönüştürüldü.
- Trendyol ve ikas logoları ortak `MarketplaceBrand` bileşeniyle pazar alanlarına bağlandı.
- `MarketplaceAction` analiz sonucunda yeniden gösteriliyor ve ikas mağaza açma rehberi backend'e eklendi.

## Demo Hazırlık Checklist

- [ ] Backend: `nvm use 22 && node src/index.js`
- [ ] Frontend: `nvm use 22 && npm run dev`
- [ ] Test: Stanley Termos HB URL → analiz başlat → ~2-3dk'da tamamlanmalı
- [ ] Fiyat çekildi mi? (`current_price` null olmamalı)
- [ ] Video job başladı mı? (`fal_video_request_id` loglanıyor mu?)
- [ ] Competitor 2 adet geldi mi? (`Got 2 competitor page(s)`)
- [ ] AI görsel üretildi mi? (`generated_image_url` var mı?)
- [ ] PDF export çalışıyor mu? (MarketplaceAction popup KALDIRILDI)

## Vercel Deploy

```bash
vercel login
# Her env değişkeni için:
vercel env add SUPABASE_URL
vercel env add SUPABASE_ANON_KEY
vercel env add SCRAPEDO_TOKEN
vercel env add WIRO_API_KEY
vercel env add WIRO_API_SECRET
vercel env add WIRO_BASE_URL
vercel env add WIRO_MODEL
vercel env add FAL_KEY
vercel deploy --prod
```
