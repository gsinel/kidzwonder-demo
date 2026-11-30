import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KidzWonderRuntime, RuntimeState } from '../engine/activityRuntime';
import { SceneGraph, SceneNode } from '../types';
import { ConnectionDragState, DragVisualState, UnityNode } from './UnityNode';

interface UnityCanvasProps {
  scene: SceneGraph;
  state: RuntimeState;
  runtime: KidzWonderRuntime;
}

export const UnityCanvas: React.FC<UnityCanvasProps> = ({ scene, state, runtime }) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const nodeElsRef = useRef<Map<string, HTMLElement>>(new Map());

  const [scale, setScale] = useState(0.5);
  const [dragState, setDragState] = useState<DragVisualState | null>(null);
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);
  const [connDrag, setConnDrag] = useState<ConnectionDragState | null>(null);
  const [lineTick, setLineTick] = useState(0);

  // Virtual canvas resolution matching Unity CanvasScaler (1920x1080, match=0.5)
  const [virtualW, virtualH] = useMemo<[number, number]>(() => {
    if (state.aspectMode === '4:3') {
      const scaleFactor = Math.pow(1440 / 1920, 0.5);
      return [1440 / scaleFactor, 1080 / scaleFactor];
    }
    return [1920, 1080];
  }, [state.aspectMode]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const pad = 24;
      const sx = Math.max(0.1, (rect.width - pad) / virtualW);
      const sy = Math.max(0.1, (rect.height - pad) / virtualH);
      setScale(Math.min(sx, sy));
      setLineTick((t) => t + 1);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [virtualW, virtualH]);

  // Dynamically load exact prefab fonts via @font-face
  useEffect(() => {
    const fontAssets = scene.fontAssets;
    if (!fontAssets) return;
    const styleId = `kw-fonts-${scene.bundleId}`;
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    const rules: string[] = [];
    for (const fa of Object.values(fontAssets)) {
      if (!fa.url) continue;
      const fmt = fa.url.toLowerCase().endsWith('.otf') ? 'opentype' : 'truetype';
      rules.push(
        `@font-face { font-family: 'kw-font-${fa.id}'; src: url('${fa.url}') format('${fmt}'); font-display: swap; }`
      );
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = rules.join('\n');
    return () => {
      styleEl?.remove();
    };
  }, [scene.bundleId, scene.fontAssets]);

  // Recompute connection line endpoints whenever page or connections change
  useEffect(() => {
    const raf = requestAnimationFrame(() => setLineTick((t) => t + 1));
    return () => cancelAnimationFrame(raf);
  }, [state.currentQuestionIndex, state.connections, state.activeMap, state.aspectMode]);

  const registerNodeElement = useCallback((nodeId: string, el: HTMLElement | null) => {
    if (el) nodeElsRef.current.set(nodeId, el);
    else nodeElsRef.current.delete(nodeId);
  }, []);

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const c = canvasRef.current;
      if (!c) return [0, 0];
      const rect = c.getBoundingClientRect();
      return [(clientX - rect.left) / scale, (clientY - rect.top) / scale];
    },
    [scale]
  );

  const getNodeCenterInCanvas = useCallback(
    (nodeId: string): [number, number] | null => {
      const el = nodeElsRef.current.get(nodeId);
      const c = canvasRef.current;
      if (!el || !c) return null;
      const er = el.getBoundingClientRect();
      const cr = c.getBoundingClientRect();
      if (er.width === 0 && er.height === 0) return null;
      return [
        (er.left + er.width / 2 - cr.left) / scale,
        (er.top + er.height / 2 - cr.top) / scale,
      ];
    },
    [scale]
  );

  // ---- Drag & Drop pointer handling ----
  const handleStartDragItem = useCallback(
    (itemGoId: string, e: React.PointerEvent, boxWidth: number, boxHeight: number) => {
      const [cx, cy] = clientToCanvas(e.clientX, e.clientY);
      const el = e.currentTarget as HTMLElement;
      const cr = canvasRef.current?.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const itemLeft = cr ? (er.left - cr.left) / scale : cx - boxWidth / 2;
      const itemTop = cr ? (er.top - cr.top) / scale : cy - boxHeight / 2;
      setDragState({
        itemGoId,
        canvasX: cx,
        canvasY: cy,
        width: boxWidth,
        height: boxHeight,
        offsetX: cx - itemLeft,
        offsetY: cy - itemTop,
      });
    },
    [clientToCanvas, scale]
  );

  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      const [cx, cy] = clientToCanvas(e.clientX, e.clientY);
      setDragState((prev) => (prev ? { ...prev, canvasX: cx, canvasY: cy } : null));
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      let foundSlot: string | null = null;
      for (const el of els) {
        const sid = (el as HTMLElement).dataset?.slotId;
        if (sid) {
          foundSlot = sid;
          break;
        }
      }
      setHoveredSlotId(foundSlot);
    };
    const onUp = (e: PointerEvent) => {
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      let foundSlot: string | null = null;
      for (const el of els) {
        const sid = (el as HTMLElement).dataset?.slotId;
        if (sid) {
          foundSlot = sid;
          break;
        }
      }
      runtime.handleDragDrop(dragState.itemGoId, foundSlot);
      setDragState(null);
      setHoveredSlotId(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragState?.itemGoId, clientToCanvas, runtime]);

  // ---- Connection Line pointer handling ----
  const handleStartConnect = useCallback(
    (nodeId: string, role: 'parent' | 'child', e: React.PointerEvent) => {
      const center = getNodeCenterInCanvas(nodeId) ?? clientToCanvas(e.clientX, e.clientY);
      const [cx, cy] = clientToCanvas(e.clientX, e.clientY);
      setConnDrag({
        fromGoId: nodeId,
        fromRole: role,
        startX: center[0],
        startY: center[1],
        curX: cx,
        curY: cy,
      });
    },
    [getNodeCenterInCanvas, clientToCanvas]
  );

  useEffect(() => {
    if (!connDrag) return;
    const onMove = (e: PointerEvent) => {
      const [cx, cy] = clientToCanvas(e.clientX, e.clientY);
      setConnDrag((prev) => (prev ? { ...prev, curX: cx, curY: cy } : null));
    };
    const onUp = (e: PointerEvent) => {
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      let targetParent: string | null = null;
      let targetChild: string | null = null;
      for (const el of els) {
        const ds = (el as HTMLElement).dataset;
        if (ds?.connParent) targetParent = ds.connParent;
        if (ds?.connChild) targetChild = ds.connChild;
      }
      if (connDrag.fromRole === 'parent' && targetChild) {
        runtime.handleConnect(connDrag.fromGoId, targetChild);
      } else if (connDrag.fromRole === 'child' && targetParent) {
        runtime.handleConnect(targetParent, connDrag.fromGoId);
      } else {
        runtime.handleDisconnect(connDrag.fromGoId);
      }
      setConnDrag(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [connDrag?.fromGoId, connDrag?.fromRole, clientToCanvas, runtime]);

  const canvasGoId = state.activeCanvasGoId;
  const canvasNode = canvasGoId ? scene.nodes[canvasGoId] : null;

  const isNodeVisibleInHierarchy = useCallback(
    (nodeId: string): boolean => {
      let cur: string | null = nodeId;
      let guard = 0;
      while (cur && guard++ < 64) {
        const n: SceneNode | undefined = scene.nodes[cur];
        if (!n) return false;
        const active = state.activeMap[cur] ?? n.active;
        if (!active) return false;
        cur = n.parentId;
      }
      return true;
    },
    [scene.nodes, state.activeMap]
  );

  // Build visible SVG connection lines (strictly for active page nodes only)
  const connectionLines = useMemo(() => {
    void lineTick;
    const lines: { key: string; x1: number; y1: number; x2: number; y2: number; color: string }[] = [];
    for (const [childId, parentId] of Object.entries(state.connections)) {
      if (!isNodeVisibleInHierarchy(childId) || !isNodeVisibleInHierarchy(parentId)) continue;
      const p1 = getNodeCenterInCanvas(parentId);
      const p2 = getNodeCenterInCanvas(childId);
      if (p1 && p2) {
        lines.push({
          key: `${childId}->${parentId}`,
          x1: p1[0],
          y1: p1[1],
          x2: p2[0],
          y2: p2[1],
          color: state.connectionColors[childId] ?? '#3ca2aa',
        });
      }
    }
    return lines;
  }, [state.connections, state.connectionColors, getNodeCenterInCanvas, isNodeVisibleInHierarchy, lineTick]);

  // Drag ghost preview
  const dragGhostNode = dragState ? scene.nodes[dragState.itemGoId] : null;
  const dragGhostImg = dragGhostNode?.components.Image;
  const dragGhostSprite = dragGhostImg?.spriteId ? scene.sprites[dragGhostImg.spriteId] : null;
  const dragGhostText = dragGhostNode
    ? dragGhostNode.children
        .map((cid) => scene.nodes[cid]?.components.TMP_Text?.text)
        .find((t) => Boolean(t)) ?? dragGhostNode.components.TMP_Text?.text
    : undefined;

  if (!canvasNode) {
    return (
      <div className="stage-empty">
        <p>No UI Canvas found in this AssetBundle.</p>
      </div>
    );
  }

  return (
    <div ref={stageRef} className="unity-stage">
      <div
        className="unity-canvas-frame"
        style={{
          width: `${virtualW * scale}px`,
          height: `${virtualH * scale}px`,
        }}
      >
        <div
          ref={canvasRef}
          className="unity-canvas-virtual"
          style={{
            width: `${virtualW}px`,
            height: `${virtualH}px`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {canvasNode.children.map((cid) => (
            <UnityNode
              key={cid}
              nodeId={cid}
              parentSize={[virtualW, virtualH]}
              scene={scene}
              state={state}
              runtime={runtime}
              dragState={dragState}
              hoveredSlotId={hoveredSlotId}
              onStartDragItem={handleStartDragItem}
              onStartConnect={handleStartConnect}
              registerNodeElement={registerNodeElement}
            />
          ))}

          {/* SVG Connection Lines Overlay */}
          <svg
            width={virtualW}
            height={virtualH}
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 900,
              overflow: 'visible',
            }}
          >
            {connectionLines.map((ln) => (
              <g key={ln.key}>
                <line
                  x1={ln.x1}
                  y1={ln.y1}
                  x2={ln.x2}
                  y2={ln.y2}
                  stroke={ln.color}
                  strokeWidth={10}
                  strokeLinecap="round"
                />
                <circle cx={ln.x1} cy={ln.y1} r={10} fill={ln.color} />
                <circle cx={ln.x2} cy={ln.y2} r={10} fill={ln.color} />
              </g>
            ))}
            {connDrag && (
              <g>
                <line
                  x1={connDrag.startX}
                  y1={connDrag.startY}
                  x2={connDrag.curX}
                  y2={connDrag.curY}
                  stroke="#38bdf8"
                  strokeWidth={9}
                  strokeDasharray="16 10"
                  strokeLinecap="round"
                />
                <circle cx={connDrag.startX} cy={connDrag.startY} r={11} fill="#38bdf8" />
                <circle cx={connDrag.curX} cy={connDrag.curY} r={11} fill="#0284c7" />
              </g>
            )}
          </svg>

          {/* Drag Ghost Overlay */}
          {dragState && dragGhostNode && (
            <div
              style={{
                position: 'absolute',
                left: `${dragState.canvasX - dragState.offsetX}px`,
                top: `${dragState.canvasY - dragState.offsetY}px`,
                width: `${dragState.width}px`,
                height: `${dragState.height}px`,
                pointerEvents: 'none',
                zIndex: 950,
                opacity: 0.9,
                filter: 'drop-shadow(0 14px 24px rgba(15, 23, 42, 0.32))',
                transform: 'scale(1.05)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {dragGhostSprite?.url && (
                <img
                  src={dragGhostSprite.url}
                  alt=""
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}
              {dragGhostText && (
                <span
                  style={{
                    position: 'relative',
                    fontFamily: "'Fredoka', sans-serif",
                    fontSize: '36px',
                    fontWeight: 700,
                    color: '#1e293b',
                  }}
                >
                  {dragGhostText}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
