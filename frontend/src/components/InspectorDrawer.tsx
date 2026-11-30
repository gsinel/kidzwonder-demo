import React, { useState } from 'react';
import { CheckCircle2, Circle, Volume2, Terminal, FileCode2, Play } from 'lucide-react';
import { KidzWonderRuntime, RuntimeState } from '../engine/activityRuntime';
import { SceneGraph } from '../types';

interface InspectorDrawerProps {
  scene: SceneGraph;
  state: RuntimeState;
  runtime: KidzWonderRuntime;
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({ scene, state, runtime }) => {
  const [tab, setTab] = useState<'pages' | 'audio' | 'logs'>('pages');
  const qc = runtime.getActiveQC();
  const audioList = Object.values(scene.audioClips).filter((a) => a.url);

  return (
    <aside className="inspector-drawer">
      <div className="inspector-tabs">
        <button className={tab === 'pages' ? 'active' : ''} onClick={() => setTab('pages')}>
          <FileCode2 size={14} /> Sayfalar
        </button>
        <button className={tab === 'audio' ? 'active' : ''} onClick={() => setTab('audio')}>
          <Volume2 size={14} /> Ses ({audioList.length})
        </button>
        <button className={tab === 'logs' ? 'active' : ''} onClick={() => setTab('logs')}>
          <Terminal size={14} /> Log
        </button>
      </div>

      <div className="inspector-body">
        {tab === 'pages' && qc && (
          <div className="inspector-list">
            <div className="inspector-meta-box">
              <div>
                <strong>Prefab:</strong> {scene.assetName.split('/').pop()}
              </div>
              <div>
                <strong>Sprites:</strong> {Object.keys(scene.sprites).length} | <strong>Nodes:</strong>{' '}
                {Object.keys(scene.nodes).length}
              </div>
              <div>
                <strong>FreeNav:</strong> {qc.freeNavigation ? 'Açık' : 'Kapalı'} | <strong>Can Sistemi:</strong>{' '}
                {qc.minusLifeOnWrong ? 'Açık' : 'Kapalı'}
              </div>
            </div>

            {qc.questions.map((qGoId, idx) => {
              const ps = state.pageStates[qGoId];
              const isCurrent = idx === state.currentQuestionIndex;
              const modCount = ps ? Object.keys(ps.modules).length : 0;
              const correctMods = ps ? Object.values(ps.modules).reduce((a, b) => a + b, 0) : 0;
              return (
                <button
                  key={qGoId}
                  className={`page-row ${isCurrent ? 'current' : ''}`}
                  onClick={() => runtime.jumpToPage(idx)}
                >
                  <div className="page-row-left">
                    {ps && modCount > 0 && correctMods >= modCount ? (
                      <CheckCircle2 size={15} className="text-emerald" />
                    ) : (
                      <Circle size={15} className="text-muted" />
                    )}
                    <span>
                      {idx + 1}. {ps?.pageName ?? `Page ${idx + 1}`}
                    </span>
                  </div>
                  <span className="page-row-score">
                    {ps?.disableScore ? 'Bilgi' : `${Math.round(correctMods)}/${modCount}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'audio' && (
          <div className="inspector-list">
            {audioList.map((clip) => (
              <button
                key={clip.id}
                className={`audio-row ${state.playingAudioName === clip.name ? 'playing' : ''}`}
                onClick={() => runtime.playAudioClip(clip.id)}
              >
                <Play size={13} />
                <span className="audio-name">{clip.name}</span>
              </button>
            ))}
          </div>
        )}

        {tab === 'logs' && (
          <div className="inspector-logs">
            {state.logs.length === 0 && <div className="bundle-empty">Henüz olay kaydı yok.</div>}
            {state.logs.map((entry) => (
              <div key={entry.id} className={`log-item log-${entry.kind}`}>
                <span className="log-time">{entry.time}</span>
                <span className="log-msg">{entry.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
