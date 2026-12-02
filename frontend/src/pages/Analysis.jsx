import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Download } from 'lucide-react';
import { getAnalysis, getVideoStatus } from '../lib/api';
import { exportAnalysisPDF } from '../lib/pdf';
import ProgressTracker from '../components/ProgressTracker';
import ScoreCard from '../components/Dashboard/ScoreCard';
import ProductInfo from '../components/Dashboard/ProductInfo';
import CompetitorTable from '../components/Dashboard/CompetitorTable';
import CustomerSignals from '../components/Dashboard/CustomerSignals';
import ContentSection from '../components/Dashboard/ContentSection';
import VideoSection from '../components/Dashboard/VideoSection';
import PazarKarti from '../components/Dashboard/PazarKarti';
import MarketplaceAction from '../components/Dashboard/MarketplaceAction';

const TERMINAL = new Set(['completed', 'error']);

export default function Analysis() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [analysis, setAnalysis] = useState(null);
  const [videoStatus, setVideoStatus] = useState(null);
  const [exporting, setExporting] = useState(false);
  const videoRequestId = analysis?.id === id ? analysis.fal_video_request_id : null;
  const savedVideoUrl = analysis?.id === id ? analysis.generated_video_url : null;

  useEffect(() => {
    if (!id) return;

    const poll = async () => {
      try {
        const data = await getAnalysis(id);
        setAnalysis(data);
        return data;
      } catch (err) {
        console.error('Poll error:', err);
        return null;
      }
    };

    poll();
    const interval = setInterval(async () => {
      const data = await poll();
      if (data && TERMINAL.has(data.status)) clearInterval(interval);
    }, 2000);

    return () => clearInterval(interval);
  }, [id]);

  useEffect(() => {
    if (!videoRequestId || savedVideoUrl) return;

    let cancelled = false;
    let timer;
    let failures = 0;

    const pollVideo = async () => {
      try {
        const result = await getVideoStatus(id);
        if (cancelled) return;
        failures = 0;
        setVideoStatus({ ...result, requestId: videoRequestId });
        if (result.status === 'completed' || result.status === 'failed') return;
      } catch (err) {
        if (cancelled) return;
        console.error('Video poll error:', err);
        failures += 1;
        if (failures >= 3) {
          setVideoStatus({ status: 'unavailable', requestId: videoRequestId });
          return;
        }
      }
      timer = setTimeout(pollVideo, 5000);
    };

    pollVideo();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, videoRequestId, savedVideoUrl]);

  const displayedVideoStatus = savedVideoUrl
    ? { status: 'completed', videoUrl: savedVideoUrl }
    : videoStatus?.requestId === videoRequestId ? videoStatus : null;

  const handleExportPDF = async () => {
    setExporting(true);
    try {
      await exportAnalysisPDF(analysis, `saasbridge-${analysis?.product_name || id}`, {
        videoUrl: displayedVideoStatus?.status === 'completed' ? displayedVideoStatus.videoUrl : null,
      });
    } catch (error) {
      console.error('PDF export error:', error);
      window.alert('PDF oluşturulamadı. Lütfen tekrar deneyin.');
    } finally {
      setExporting(false);
    }
  };

  const isLoading = !analysis || !TERMINAL.has(analysis.status);

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="border-b border-brand-border sticky top-0 z-10 bg-white/80 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2 text-brand-muted hover:text-brand-ink transition-colors"
          >
            <ArrowLeft size={18} />
            <span className="text-sm">Geri</span>
          </button>

          <div className="flex items-center gap-2 min-w-0 px-3">
            <img src="/logo.svg.svg" alt="" className="h-8 w-8 object-contain hidden sm:block" />
            <div className="text-sm font-semibold truncate max-w-md text-center text-brand-ink">
              {analysis?.product_name || analysis?.query || 'Analiz ediliyor...'}
            </div>
          </div>

          {analysis?.status === 'completed' && (
            <button
              onClick={handleExportPDF}
              disabled={exporting}
              className="flex items-center gap-2 btn-secondary text-sm"
            >
              <Download size={15} />
              {exporting ? 'İndiriliyor...' : 'PDF İndir'}
            </button>
          )}
          {analysis?.status !== 'completed' && <div className="w-24" />}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {/* Progress */}
        {isLoading && (
          <ProgressTracker status={analysis?.status} hasVideoJob={!!analysis?.fal_video_request_id} />
        )}

        {analysis?.status === 'error' && (
          <div className="card border-red-500/30 text-center py-12">
            <p className="text-red-400 font-medium">Analiz sırasında bir hata oluştu</p>
            <p className="text-brand-muted text-sm mt-2">{analysis.error_message}</p>
            <button onClick={() => navigate('/')} className="btn-primary mt-6">
              Tekrar Dene
            </button>
          </div>
        )}

        {/* Dashboard */}
        {analysis && (
          <div id="dashboard-content" className="space-y-6">
            {/* Top row: Score + Product Info */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <ScoreCard analysis={analysis} />
              <div className="lg:col-span-2">
                <ProductInfo analysis={analysis} />
              </div>
            </div>

            {/* Pazar kartı — price/stock across marketplaces */}
            {(analysis.current_price || analysis.competitor_data?.length > 0) && (
              <PazarKarti analysis={analysis} />
            )}

            {/* Competitor table */}
            {(analysis.competitor_data?.length > 0 || isLoading) && (
              <CompetitorTable
                competitors={analysis.competitor_data || []}
                currentPrice={analysis.current_price}
                currentMarketplace={analysis.source_marketplace}
                loading={isLoading && !analysis.competitor_data?.length}
              />
            )}

            {/* Customer signals — Müşteri sesi */}
            {analysis.customer_signals && Object.keys(analysis.customer_signals).length > 0 && (
              <CustomerSignals signals={analysis.customer_signals} />
            )}

            {/* Sales kit — Satış kiti */}
            {analysis.generated_content && Object.keys(analysis.generated_content).length > 0 && (
              <ContentSection content={analysis.generated_content} />
            )}

            {analysis.status === 'completed' && (
              <MarketplaceAction analysis={analysis} />
            )}

            {/* fal.ai media — image + video */}
            <VideoSection
              videoStatus={displayedVideoStatus}
              generatedImageUrl={analysis.generated_image_url}
              hasProductImage={!!analysis.product_image}
              hasVideoJob={!!videoRequestId}
              analysisCompleted={analysis.status === 'completed'}
            />

            {/* Marketplace push — only when completed */}
            {analysis.status === 'completed' && (
              <MarketplaceAction analysis={analysis} />
            )}

          </div>
        )}
      </main>
    </div>
  );
}
