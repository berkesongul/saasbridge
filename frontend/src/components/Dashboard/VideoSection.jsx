import React from 'react';
import { Video, Image, Loader, ExternalLink, Play } from 'lucide-react';

export default function VideoSection({ videoStatus, generatedImageUrl, hasProductImage, hasVideoJob, analysisCompleted }) {
  if (!hasVideoJob && !generatedImageUrl && !videoStatus && !analysisCompleted) return null;

  let videoMessage = null;
  if (videoStatus?.status === 'unavailable') {
    videoMessage = 'Video durumu alınamadı. Sayfayı yenileyip tekrar deneyin.';
  } else if (videoStatus?.status === 'failed') {
    videoMessage = 'Video üretilemedi.';
  } else if (!hasVideoJob && analysisCompleted) {
    videoMessage = hasProductImage || generatedImageUrl
      ? 'Video üretimi başlatılamadı.'
      : 'Kaynak ürün görseli bulunamadığı için video üretimi başlatılamadı.';
  }

  const videoReady = videoStatus?.status === 'completed' && videoStatus.videoUrl;
  const videoFailed = videoStatus?.status === 'failed';

  return (
    <div className="card">
      <h3 className="section-title">fal.ai ile Üretilen Medya</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

        {/* AI-generated product image */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Image size={16} className="text-brand-muted" />
            <span className="text-sm font-medium text-brand-muted">AI Kullanım Sahnesi</span>
          </div>
          {generatedImageUrl ? (
            <img
              src={generatedImageUrl}
              alt="AI üretilen kullanım sahnesi"
              className="w-full rounded-xl object-cover"
            />
          ) : (
            <div className="w-full h-48 bg-brand-border rounded-xl flex items-center justify-center">
              <div className="text-center text-brand-muted">
                {!analysisCompleted && <Loader size={24} className="animate-spin mx-auto mb-2" />}
                <p className="text-xs">{analysisCompleted ? 'Görsel üretilemedi.' : 'Görsel üretiliyor...'}</p>
              </div>
            </div>
          )}
        </div>

        {/* Video — PDF-safe: kapak görseli + link */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Video size={16} className="text-brand-muted" />
            <span className="text-sm font-medium text-brand-muted">AI Ürün Videosu</span>
          </div>

          {videoStatus?.status === 'completed' && videoStatus.videoUrl ? (
            <video
              src={videoStatus.videoUrl}
              controls
              autoPlay
              loop
              muted
              className="w-full rounded-xl"
            />
          ) : videoMessage ? (
            <div className="w-full h-48 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center justify-center">
              <p className="text-red-700 text-sm text-center px-4">{videoMessage}</p>
            </div>
          ) : (
            <div className="w-full h-48 bg-brand-border rounded-xl flex items-center justify-center">
              <div className="text-center text-brand-muted">
                <div className="relative mx-auto w-12 h-12 mb-3">
                  <div className="absolute inset-0 rounded-full border-2 border-brand-orange/30 animate-ping" />
                  <div className="relative w-12 h-12 rounded-full bg-brand-orange/20 flex items-center justify-center">
                    <Video size={20} className="text-brand-orange" />
                  </div>
                </div>
                <p className="text-xs font-medium">Video üretiliyor</p>
                <p className="text-xs mt-1">Video uzunluğu: 6 saniye</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
