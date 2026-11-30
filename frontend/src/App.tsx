import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  PanelRightClose,
  Trophy,
  Sparkles,
  PanelLeftOpen,
  PanelLeftClose,
} from 'lucide-react';
import { BundleSidebar } from './components/BundleSidebar';
import { InspectorDrawer } from './components/InspectorDrawer';
import { UnityCanvas } from './components/UnityCanvas';
import { KidzWonderRuntime, RuntimeState } from './engine/activityRuntime';
import { AspectMode, BundleListItem, SceneGraph } from './types';
import { IS_STATIC, resolveAssetUrls, staticUrl } from './config';

export const App: React.FC = () => {
  const [bundles, setBundles] = useState<BundleListItem[]>([]);
  const [selectedBundle, setSelectedBundle] = useState<BundleListItem | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [scene, setScene] = useState<SceneGraph | null>(null);
  const runtimeRef = useRef<KidzWonderRuntime | null>(null);
  const [runtimeState, setRuntimeState] = useState<RuntimeState | null>(null);

  const [showSidebar, setShowSidebar] = useState(true);
  const [showInspector, setShowInspector] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const playerAreaRef = useRef<HTMLDivElement | null>(null);

  const fetchBundles = async () => {
    try {
      const res = await fetch(IS_STATIC ? staticUrl('demo/bundles.json') : '/api/bundles');
      if (!res.ok) throw new Error('Bundle listesi alınamadı');
      const data = await res.json();
      setBundles(data.bundles || []);
      return (data.bundles || []) as BundleListItem[];
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sunucu bağlantı hatası');
      return [];
    }
  };

  useEffect(() => {
    fetchBundles().then((list) => {
      const firstDefault = list.find((b) => b.platform === 'Windows/Default') ?? list[0];
      if (firstDefault) {
        loadBundle(firstDefault);
      }
    });
    return () => {
      runtimeRef.current?.destroy();
    };
  }, []);

  const mountScene = (nextScene: SceneGraph) => {
    runtimeRef.current?.destroy();
    const rt = new KidzWonderRuntime(nextScene, '16:9');
    runtimeRef.current = rt;
    setScene(nextScene);
    setRuntimeState({ ...rt.state });
    rt.subscribe(() => {
      setRuntimeState({ ...rt.state });
    });
  };

  const loadBundle = async (bundle: BundleListItem) => {
    setError(null);
    setLoadingId(bundle.id);
    setSelectedBundle(bundle);
    try {
      const res = await fetch(
        IS_STATIC ? staticUrl(`demo/${bundle.id}/scene.json`) : `/api/bundles/${bundle.id}/scene`
      );
      if (!res.ok) {
        const detail = await res.text();
        throw new Error(detail || 'Bundle yüklenemedi');
      }
      const raw = await res.json();
      const nextScene: SceneGraph = IS_STATIC ? resolveAssetUrls(raw) : raw;
      mountScene(nextScene);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bundle yüklenirken hata oluştu');
    } finally {
      setLoadingId(null);
    }
  };

  const handleUpload = async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/bundles/upload', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Yükleme başarısız' }));
        throw new Error(err.detail || 'Yükleme başarısız');
      }
      const data = await res.json();
      await fetchBundles();
      setSelectedBundle(data.bundle);
      mountScene(data.scene);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yükleme hatası');
    } finally {
      setUploading(false);
    }
  };

  const toggleFullscreen = () => {
    const el = playerAreaRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const rt = runtimeRef.current;
  const qc = rt?.getActiveQC() ?? null;
  const score = rt?.getScoreSummary() ?? null;
  const aspectMode: AspectMode = runtimeState?.aspectMode ?? '16:9';

  return (
    <div className="app-shell">
      {showSidebar && (
        <BundleSidebar
          bundles={bundles}
          selectedId={selectedBundle?.id ?? null}
          loadingId={loadingId}
          onSelect={loadBundle}
          onUpload={handleUpload}
          uploading={uploading}
          canUpload={!IS_STATIC}
        />
      )}

      <div ref={playerAreaRef} className="player-main">
        {/* Top Control Bar */}
        <header className="player-topbar">
          <div className="topbar-left">
            <button
              className="icon-btn"
              onClick={() => setShowSidebar((v) => !v)}
              title={showSidebar ? 'Kütüphaneyi Gizle' : 'Kütüphaneyi Göster'}
            >
              {showSidebar ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            </button>

            <div className="active-title-wrap">
              <span className="active-title">
                {selectedBundle ? selectedBundle.name : 'KidzWonder3D Web Player'}
              </span>
              {runtimeState?.playingAudioName && (
                <span className="audio-pill">
                  <Volume2 size={12} /> {runtimeState.playingAudioName}
                </span>
              )}
            </div>
          </div>

          {rt && runtimeState && qc && (
            <div className="topbar-center">
              <button
                className="nav-step-btn"
                onClick={() => rt.jumpToPage(Math.max(0, runtimeState.currentQuestionIndex - 1))}
                disabled={runtimeState.currentQuestionIndex <= 0}
                title="Önceki Sayfa"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="page-indicator">
                Sayfa {runtimeState.currentQuestionIndex + 1} / {qc.questions.length}
              </span>
              <button
                className="nav-step-btn"
                onClick={() =>
                  rt.jumpToPage(Math.min(qc.questions.length - 1, runtimeState.currentQuestionIndex + 1))
                }
                disabled={runtimeState.currentQuestionIndex >= qc.questions.length - 1}
                title="Sonraki Sayfa"
              >
                <ChevronRight size={16} />
              </button>

              {score && (
                <div className="score-badge" title="Toplam Doğru / Modül">
                  <Trophy size={14} />
                  <span>
                    {score.totalCorrect}/{score.totalModules}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="topbar-right">
            {rt && runtimeState && (
              <>
                <div className="aspect-switch" title="Canvas En-Boy Oranı">
                  <button
                    className={aspectMode === '16:9' ? 'active' : ''}
                    onClick={() => rt.setAspectMode('16:9')}
                  >
                    16:9
                  </button>
                  <button
                    className={aspectMode === '4:3' ? 'active' : ''}
                    onClick={() => rt.setAspectMode('4:3')}
                  >
                    4:3
                  </button>
                </div>

                <button className="icon-btn" onClick={() => rt.restartActivity()} title="Yeniden Başlat">
                  <RotateCcw size={17} />
                </button>
                <button
                  className={`icon-btn ${runtimeState.muted ? 'btn-danger' : ''}`}
                  onClick={() => rt.setMuted(!runtimeState.muted)}
                  title={runtimeState.muted ? 'Sesi Aç' : 'Sesi Kapat'}
                >
                  {runtimeState.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                </button>
              </>
            )}

            <button className="icon-btn" onClick={toggleFullscreen} title="Tam Ekran">
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
            <button
              className={`icon-btn ${showInspector ? 'btn-active' : ''}`}
              onClick={() => setShowInspector((v) => !v)}
              title="Geliştirici İnceleyici"
            >
              {showInspector ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            </button>
          </div>
        </header>

        {/* Stage + Optional Inspector */}
        <div className="player-content">
          <div className="player-stage-wrap">
            {error && <div className="error-banner">{error}</div>}
            {loadingId && !scene && (
              <div className="stage-empty">
                <div className="spinner-lg" />
                <p>AssetBundle ayrıştırılıyor (Sprite, Ses, UGUI Hierarchy)...</p>
              </div>
            )}
            {!loadingId && !scene && (
              <div className="stage-empty">
                <Sparkles size={40} className="empty-icon" />
                <h2>KidzWonder3D Web Oynatıcı</h2>
                <p>
                  {IS_STATIC
                    ? 'Soldaki listeden bir AssetBundle seçerek başlayabilirsin.'
                    : 'Soldaki listeden bir AssetBundle seç veya kendi UnityFS bundle dosyanı sürükle-bırak.'}
                </p>
              </div>
            )}
            {scene && runtimeState && rt && (
              <UnityCanvas scene={scene} state={runtimeState} runtime={rt} />
            )}
          </div>

          {showInspector && scene && runtimeState && rt && (
            <InspectorDrawer scene={scene} state={runtimeState} runtime={rt} />
          )}
        </div>
      </div>
    </div>
  );
};
