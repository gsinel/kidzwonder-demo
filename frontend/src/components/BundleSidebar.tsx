import React, { useMemo, useRef, useState } from 'react';
import { FolderOpen, Layers, Upload, Sparkles, Monitor, Smartphone } from 'lucide-react';
import { BundleListItem } from '../types';

interface BundleSidebarProps {
  bundles: BundleListItem[];
  selectedId: string | null;
  loadingId: string | null;
  onSelect: (bundle: BundleListItem) => void;
  onUpload: (file: File) => void;
  uploading: boolean;
  canUpload: boolean;
}

function formatBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function prettifyBundleName(name: string): string {
  return name
    .replace(/_(ios|mac|mobile)$/i, '')
    .replace(/_0$/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export const BundleSidebar: React.FC<BundleSidebarProps> = ({
  bundles,
  selectedId,
  loadingId,
  onSelect,
  onUpload,
  uploading,
  canUpload,
}) => {
  const [showAllPlatforms, setShowAllPlatforms] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleBundles = useMemo(() => {
    if (showAllPlatforms) return bundles;
    const defaults = bundles.filter((b) => b.platform === 'Windows/Default' || b.source === 'uploaded');
    return defaults.length > 0 ? defaults : bundles;
  }, [bundles, showAllPlatforms]);

  const grouped = useMemo(() => {
    const map = new Map<string, BundleListItem[]>();
    for (const b of visibleBundles) {
      const list = map.get(b.category) ?? [];
      list.push(b);
      map.set(b.category, list);
    }
    return Array.from(map.entries());
  }, [visibleBundles]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onUpload(file);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-icon">
          <Sparkles size={20} />
        </div>
        <div>
          <div className="brand-title">KidzWonder3D</div>
          <div className="brand-subtitle">Native Web Bundle Player</div>
        </div>
      </div>

      {/* Drag & drop upload zone (local backend only) */}
      {canUpload && (
        <div
          className={`upload-dropzone ${dragOver ? 'drag-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <input
            ref={fileInputRef}
            type="file"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUpload(f);
              e.target.value = '';
            }}
          />
          <Upload size={18} />
          <div>
            <div className="upload-title">{uploading ? 'AssetBundle açılıyor...' : 'AssetBundle Yükle'}</div>
            <div className="upload-hint">Dosya sürükle-bırak veya seç (UnityFS)</div>
          </div>
        </div>
      )}

      {/* Filter toggle */}
      <div className="sidebar-toolbar">
        <span className="sidebar-section-label">
          <FolderOpen size={14} /> AssetBundles ({visibleBundles.length})
        </span>
        <button
          className={`pill-toggle ${showAllPlatforms ? 'active' : ''}`}
          onClick={() => setShowAllPlatforms((v) => !v)}
          title="iOS / macOS / Mobile varyantlarını göster"
        >
          {showAllPlatforms ? 'Tümü' : 'Varsayılan'}
        </button>
      </div>

      <div className="bundle-list">
        {grouped.length === 0 && (
          <div className="bundle-empty">
            Klasörde AssetBundle bulunamadı. Yukarıdan bir UnityFS bundle yükleyebilirsin.
          </div>
        )}
        {grouped.map(([category, items]) => (
          <div key={category} className="bundle-group">
            <div className="bundle-group-header">
              <Layers size={13} />
              <span>{category}</span>
            </div>
            {items.map((b) => {
              const isSel = b.id === selectedId;
              const isLoad = b.id === loadingId;
              return (
                <button
                  key={b.id}
                  className={`bundle-card ${isSel ? 'selected' : ''}`}
                  onClick={() => onSelect(b)}
                  disabled={isLoad}
                >
                  <div className="bundle-card-top">
                    <span className="bundle-card-name">{prettifyBundleName(b.name)}</span>
                    {isLoad && <span className="spinner-mini" />}
                  </div>
                  <div className="bundle-card-meta">
                    <span className="meta-chip">
                      {b.platform === 'Windows/Default' ? <Monitor size={11} /> : <Smartphone size={11} />}
                      {b.platform}
                    </span>
                    <span className="meta-size">{formatBytes(b.sizeBytes)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </aside>
  );
};
