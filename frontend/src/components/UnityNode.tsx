import React, { useEffect, useMemo, useState } from 'react';
import { KidzWonderRuntime, RuntimeState } from '../engine/activityRuntime';
import { checkSpriteAlphaHit, getTintedSpriteUrl, isWhiteOpaque, rgbaToCss } from '../engine/spriteTint';
import { RGBA, SceneGraph, SceneNode } from '../types';

export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DragVisualState {
  itemGoId: string;
  canvasX: number;
  canvasY: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export interface ConnectionDragState {
  fromGoId: string;
  fromRole: 'parent' | 'child';
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

interface UnityNodeProps {
  nodeId: string;
  parentSize: [number, number];
  overrideRect?: BoxRect;
  scene: SceneGraph;
  state: RuntimeState;
  runtime: KidzWonderRuntime;
  dragState: DragVisualState | null;
  hoveredSlotId: string | null;
  onStartDragItem: (itemGoId: string, e: React.PointerEvent, boxWidth: number, boxHeight: number) => void;
  onStartConnect: (nodeId: string, role: 'parent' | 'child', e: React.PointerEvent) => void;
  registerNodeElement: (nodeId: string, el: HTMLElement | null) => void;
  insideSlot?: boolean;
}

function computeRectTransformBox(node: SceneNode, parentW: number, parentH: number): BoxRect {
  const rt = node.rectTransform;
  if (!rt || rt.is3DTransform) {
    return { left: 0, top: 0, width: parentW, height: parentH };
  }
  const [ax1, ay1] = rt.anchorMin;
  const [ax2, ay2] = rt.anchorMax;
  const [posX, posY] = rt.anchoredPosition;
  const [sdW, sdH] = rt.sizeDelta;
  const [px, py] = rt.pivot;

  const width = (ax2 - ax1) * parentW + sdW;
  const height = (ay2 - ay1) * parentH + sdH;
  const left = ax1 * parentW + posX - px * sdW;
  const top = (1 - ay2) * parentH - posY - (1 - py) * sdH;

  return { left, top, width: Math.max(0, width), height: Math.max(0, height) };
}

function computeLayoutChildrenRects(
  node: SceneNode,
  activeChildIds: string[],
  parentW: number,
  parentH: number,
  scene: SceneGraph
): Record<string, BoxRect> | null {
  const hlg = node.components.HorizontalLayoutGroup;
  const vlg = node.components.VerticalLayoutGroup;
  const glg = node.components.GridLayoutGroup;

  if (hlg && hlg.enabled && activeChildIds.length > 0) {
    const [padL, padR, padT, padB] = hlg.padding;
    const spacing = hlg.spacing;
    const availW = Math.max(0, parentW - padL - padR);
    const availH = Math.max(0, parentH - padT - padB);
    const ordered = hlg.reverseArrangement ? [...activeChildIds].reverse() : activeChildIds;

    const childSizes = ordered.map((cid) => {
      const cn = scene.nodes[cid];
      const rt = cn?.rectTransform;
      const sx = rt ? Math.abs(rt.localScale[0]) : 1;
      const sy = rt ? Math.abs(rt.localScale[1]) : 1;
      const w = rt ? Math.max(10, rt.sizeDelta[0] || 60) : 60;
      const h = rt ? Math.max(10, rt.sizeDelta[1] || 60) : 60;
      return { cid, w: hlg.childControlWidth ? availW / ordered.length : w, h: hlg.childControlHeight ? availH : h, sx, sy };
    });

    const totalBaseW = childSizes.reduce((acc, s) => acc + s.w, 0) + spacing * Math.max(0, ordered.length - 1);
    const extraPerChild = hlg.childForceExpandWidth && availW > totalBaseW ? (availW - totalBaseW) / ordered.length : 0;
    const totalW = totalBaseW + extraPerChild * ordered.length;

    const colAlign = hlg.childAlignment % 3; // 0=Left, 1=Center, 2=Right
    const rowAlign = Math.floor(hlg.childAlignment / 3); // 0=Upper, 1=Middle, 2=Lower

    let curX = padL;
    if (colAlign === 1) curX = padL + (availW - totalW) / 2;
    else if (colAlign === 2) curX = parentW - padR - totalW;

    const result: Record<string, BoxRect> = {};
    for (const item of childSizes) {
      const slotW = item.w + extraPerChild;
      const boxH = item.h;
      let y = padT;
      if (rowAlign === 1) y = padT + (availH - boxH) / 2;
      else if (rowAlign === 2) y = parentH - padB - boxH;
      const boxX = curX + (slotW - item.w) / 2;
      result[item.cid] = { left: boxX, top: y, width: item.w, height: boxH };
      curX += slotW + spacing;
    }
    return result;
  }

  if (vlg && vlg.enabled && activeChildIds.length > 0) {
    const [padL, padR, padT, padB] = vlg.padding;
    const spacing = vlg.spacing;
    const availW = Math.max(0, parentW - padL - padR);
    const availH = Math.max(0, parentH - padT - padB);
    const ordered = vlg.reverseArrangement ? [...activeChildIds].reverse() : activeChildIds;

    const childSizes = ordered.map((cid) => {
      const cn = scene.nodes[cid];
      const rt = cn?.rectTransform;
      const w = rt ? Math.max(10, rt.sizeDelta[0] || 60) : 60;
      const h = rt ? Math.max(10, rt.sizeDelta[1] || 60) : 60;
      return { cid, w: vlg.childControlWidth ? availW : w, h: vlg.childControlHeight ? availH / ordered.length : h };
    });

    const totalBaseH = childSizes.reduce((acc, s) => acc + s.h, 0) + spacing * Math.max(0, ordered.length - 1);
    const extraPerChild = vlg.childForceExpandHeight && availH > totalBaseH ? (availH - totalBaseH) / ordered.length : 0;
    const totalH = totalBaseH + extraPerChild * ordered.length;

    const colAlign = vlg.childAlignment % 3;
    const rowAlign = Math.floor(vlg.childAlignment / 3);

    let curY = padT;
    if (rowAlign === 1) curY = padT + (availH - totalH) / 2;
    else if (rowAlign === 2) curY = parentH - padB - totalH;

    const result: Record<string, BoxRect> = {};
    for (const item of childSizes) {
      const slotH = item.h + extraPerChild;
      let x = padL;
      if (colAlign === 1) x = padL + (availW - item.w) / 2;
      else if (colAlign === 2) x = parentW - padR - item.w;
      const boxY = curY + (slotH - item.h) / 2;
      result[item.cid] = { left: x, top: boxY, width: item.w, height: item.h };
      curY += slotH + spacing;
    }
    return result;
  }

  if (glg && glg.enabled && activeChildIds.length > 0) {
    const [padL, padR, padT, padB] = glg.padding;
    const [cellW, cellH] = glg.cellSize;
    const [spaceX, spaceY] = glg.spacing;
    const availW = Math.max(1, parentW - padL - padR);
    const availH = Math.max(1, parentH - padT - padB);
    const count = activeChildIds.length;

    let cols = 1;
    let rows = 1;
    if (glg.constraint === 1) {
      // FixedColumnCount
      cols = Math.max(1, glg.constraintCount);
      rows = Math.ceil(count / cols);
    } else if (glg.constraint === 2) {
      // FixedRowCount
      rows = Math.max(1, glg.constraintCount);
      cols = Math.ceil(count / rows);
    } else {
      cols = Math.max(1, Math.floor((availW + spaceX) / Math.max(1, cellW + spaceX)));
      rows = Math.ceil(count / cols);
    }

    const actualCols = Math.min(cols, count);
    const actualRows = Math.min(rows, count);
    const gridW = actualCols * cellW + Math.max(0, actualCols - 1) * spaceX;
    const gridH = actualRows * cellH + Math.max(0, actualRows - 1) * spaceY;

    const colAlign = glg.childAlignment % 3;
    const rowAlign = Math.floor(glg.childAlignment / 3);

    let startX = padL;
    if (colAlign === 1) startX = padL + (availW - gridW) / 2;
    else if (colAlign === 2) startX = parentW - padR - gridW;

    let startY = padT;
    if (rowAlign === 1) startY = padT + (availH - gridH) / 2;
    else if (rowAlign === 2) startY = parentH - padB - gridH;

    const result: Record<string, BoxRect> = {};
    activeChildIds.forEach((cid, i) => {
      const r = glg.startAxis === 0 ? Math.floor(i / cols) : i % rows;
      const c = glg.startAxis === 0 ? i % cols : Math.floor(i / rows);
      result[cid] = {
        left: startX + c * (cellW + spaceX),
        top: startY + r * (cellH + spaceY),
        width: cellW,
        height: cellH,
      };
    });
    return result;
  }

  return null;
}

function getRotationZDeg(q: [number, number, number, number]): number {
  const angleRad = 2 * Math.atan2(q[2], q[3]);
  return (-angleRad * 180) / Math.PI;
}

function formatRichText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;(\/?)(b|i|u|s|sup|sub)&gt;/gi, '<$1$2>')
    .replace(/&lt;color=([#a-zA-Z0-9]+)&gt;/gi, '<span style="color:$1">')
    .replace(/&lt;\/color&gt;/gi, '</span>')
    .replace(/&lt;br\s*\/?&gt;/gi, '<br/>')
    .replace(/\n/g, '<br/>');
}

const TintedSpriteImg: React.FC<{
  url: string;
  color: RGBA;
  preserveAspect: boolean;
  border?: [number, number, number, number];
  ppu?: number;
  ppuMultiplier?: number;
  imageType: number;
  fillCenter?: boolean;
  fillAmount: number;
  boxWidth: number;
  boxHeight: number;
}> = ({
  url,
  color,
  preserveAspect,
  border,
  ppu = 100,
  ppuMultiplier = 1,
  imageType,
  fillCenter = true,
  fillAmount,
  boxWidth,
  boxHeight,
}) => {
  const [src, setSrc] = useState<string>(url);

  useEffect(() => {
    let cancelled = false;
    if (isWhiteOpaque(color)) {
      setSrc(url);
      return;
    }
    getTintedSpriteUrl(url, color)
      .then((tinted) => {
        if (!cancelled) setSrc(tinted);
      })
      .catch(() => {
        if (!cancelled) setSrc(url);
      });
    return () => {
      cancelled = true;
    };
  }, [url, color[0], color[1], color[2], color[3]]);

  // Unity 9-Slice (Image.Type.Sliced === 1) with exact GetAdjustedBorders math
  const hasBorder =
    imageType === 1 &&
    border &&
    (border[0] > 0 || border[1] > 0 || border[2] > 0 || border[3] > 0);

  if (hasBorder && border) {
    const ppuFactor = Math.max(0.0001, (ppu / 100) * (ppuMultiplier || 1));
    let bL = border[0] / ppuFactor;
    let bB = border[1] / ppuFactor;
    let bR = border[2] / ppuFactor;
    let bT = border[3] / ppuFactor;

    if (bL + bR > boxWidth && bL + bR > 0) {
      const s = boxWidth / (bL + bR);
      bL *= s;
      bR *= s;
    }
    if (bT + bB > boxHeight && bT + bB > 0) {
      const s = boxHeight / (bT + bB);
      bT *= s;
      bB *= s;
    }

    const sL = Math.round(border[0]);
    const sB = Math.round(border[1]);
    const sR = Math.round(border[2]);
    const sT = Math.round(border[3]);

    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          borderStyle: 'solid',
          borderColor: 'transparent',
          borderWidth: `${bT}px ${bR}px ${bB}px ${bL}px`,
          borderImageSource: `url("${src}")`,
          borderImageSlice: `${sT} ${sR} ${sB} ${sL}${fillCenter ? ' fill' : ''}`,
          borderImageRepeat: 'stretch',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      />
    );
  }

  const clipRight = fillAmount < 0.999 ? `${(1 - Math.max(0, fillAmount)) * 100}%` : undefined;

  return (
    <img
      src={src}
      alt=""
      draggable={false}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: preserveAspect ? 'contain' : 'fill',
        pointerEvents: 'none',
        userSelect: 'none',
        clipPath: clipRight ? `inset(0 ${clipRight} 0 0)` : undefined,
      }}
    />
  );
};

const UnityTmpText: React.FC<{
  text: string;
  color: RGBA;
  fontSize: number;
  fontSizeMin: number;
  fontSizeMax: number;
  enableAutoSizing: boolean;
  fontFamily: string;
  fontWeight: number;
  isItalic: boolean;
  isUnderline: boolean;
  isUpper: boolean;
  horizontalAlignment: number;
  verticalAlignment: number;
  isRichText: boolean;
  wrapping: number;
  margin: [number, number, number, number];
  textShadow?: string;
  boxWidth: number;
  boxHeight: number;
}> = ({
  text,
  color,
  fontSize,
  fontSizeMin,
  fontSizeMax,
  enableAutoSizing,
  fontFamily,
  fontWeight,
  isItalic,
  isUnderline,
  isUpper,
  horizontalAlignment,
  verticalAlignment,
  isRichText,
  wrapping,
  margin,
  textShadow,
  boxWidth,
  boxHeight,
}) => {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const initialSize = enableAutoSizing
    ? Math.max(fontSizeMin || 10, Math.min(fontSizeMax || fontSize, fontSize || fontSizeMax || 36))
    : fontSize;
  const [fittedSize, setFittedSize] = useState<number>(initialSize);

  React.useLayoutEffect(() => {
    if (!enableAutoSizing) {
      setFittedSize(fontSize);
      return;
    }
    const container = containerRef.current;
    const inner = innerRef.current;
    if (!container || !inner || boxWidth <= 1 || boxHeight <= 1) {
      setFittedSize(initialSize);
      return;
    }

    const availW = Math.max(1, boxWidth - margin[0] - margin[2]);
    const availH = Math.max(1, boxHeight - margin[1] - margin[3]);
    let lo = Math.max(6, fontSizeMin || 10);
    let hi = Math.max(lo, fontSizeMax || fontSize || 72);
    let best = lo;

    // Binary search matching Unity TMP AutoSizing
    for (let iter = 0; iter < 10; iter++) {
      const mid = (lo + hi) / 2;
      inner.style.fontSize = `${mid}px`;
      const fitsW = inner.scrollWidth <= availW + 2;
      const fitsH = inner.scrollHeight <= availH + 2;
      if (fitsW && fitsH) {
        best = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    inner.style.fontSize = `${best}px`;
    setFittedSize(best);
  }, [
    text,
    enableAutoSizing,
    fontSize,
    fontSizeMin,
    fontSizeMax,
    fontFamily,
    fontWeight,
    wrapping,
    boxWidth,
    boxHeight,
    margin[0],
    margin[1],
    margin[2],
    margin[3],
  ]);

  const textAlignMap: Record<number, React.CSSProperties['textAlign']> = {
    1: 'left',
    2: 'center',
    4: 'right',
    8: 'justify',
    16: 'justify',
    32: 'center',
  };

  // Vertical alignment via flex-direction: column -> justifyContent
  const vJustifyMap: Record<number, React.CSSProperties['justifyContent']> = {
    256: 'flex-start', // Top
    512: 'center', // Middle
    1024: 'flex-end', // Bottom
    2048: 'center', // Baseline
    4096: 'center', // Midline
    8192: 'center', // Capline
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        left: `${margin[0]}px`,
        top: `${margin[1]}px`,
        right: `${margin[2]}px`,
        bottom: `${margin[3]}px`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: vJustifyMap[verticalAlignment] ?? 'center',
        alignItems: 'stretch',
        pointerEvents: 'none',
        userSelect: 'none',
      }}
    >
      <div
        ref={innerRef}
        style={{
          width: '100%',
          textAlign: textAlignMap[horizontalAlignment] ?? 'center',
          color: rgbaToCss(color),
          fontSize: `${fittedSize}px`,
          fontFamily,
          fontWeight,
          fontStyle: isItalic ? 'italic' : 'normal',
          textDecoration: isUnderline ? 'underline' : 'none',
          textTransform: isUpper ? 'uppercase' : 'none',
          lineHeight: 1.12,
          whiteSpace: wrapping === 0 ? 'nowrap' : 'pre-wrap',
          overflowWrap: wrapping === 0 ? 'normal' : 'break-word',
          wordBreak: 'normal',
          textShadow,
        }}
        dangerouslySetInnerHTML={{
          __html: isRichText ? formatRichText(text) : text.replace(/\n/g, '<br/>'),
        }}
      />
    </div>
  );
};

export const UnityNode: React.FC<UnityNodeProps> = React.memo(
  ({
    nodeId,
    parentSize,
    overrideRect,
    scene,
    state,
    runtime,
    dragState,
    hoveredSlotId,
    onStartDragItem,
    onStartConnect,
    registerNodeElement,
    insideSlot = false,
  }) => {
    const node = scene.nodes[nodeId];
    if (!node) return null;

    const isActive = state.activeMap[nodeId] ?? node.active;
    if (!isActive) return null;

    // In Unity, Toggle hides ONLY the graphic's CanvasRenderer alpha (not its children!)
    let hideOwnGraphic = false;
    const parentNode = node.parentId ? scene.nodes[node.parentId] : null;
    if (parentNode?.components.Toggle?.graphicPid) {
      const graphicGoId = scene.compToGo[parentNode.components.Toggle.graphicPid] ?? parentNode.components.Toggle.graphicPid;
      if (graphicGoId === nodeId && !state.toggleValues[parentNode.id]) {
        hideOwnGraphic = true;
      }
    }
    if (!hideOwnGraphic && parentNode?.parentId) {
      const gp = scene.nodes[parentNode.parentId];
      if (gp?.components.Toggle?.graphicPid) {
        const graphicGoId = scene.compToGo[gp.components.Toggle.graphicPid] ?? gp.components.Toggle.graphicPid;
        if (graphicGoId === nodeId && !state.toggleValues[gp.id]) {
          hideOwnGraphic = true;
        }
      }
    }

    const box = useMemo(() => {
      if (overrideRect) return overrideRect;
      if (insideSlot) {
        const rt = node.rectTransform;
        const w = rt ? Math.max(20, rt.sizeDelta[0] || parentSize[0]) : parentSize[0];
        const h = rt ? Math.max(20, rt.sizeDelta[1] || parentSize[1]) : parentSize[1];
        return {
          left: (parentSize[0] - w) / 2,
          top: (parentSize[1] - h) / 2,
          width: w,
          height: h,
        };
      }
      return computeRectTransformBox(node, parentSize[0], parentSize[1]);
    }, [node, parentSize[0], parentSize[1], overrideRect, insideSlot]);

    const rt = node.rectTransform;
    const rotDeg = rt ? getRotationZDeg(rt.localRotation) : 0;
    const sx = rt ? rt.localScale[0] : 1;
    const sy = rt ? rt.localScale[1] : 1;
    const pivotX = rt ? rt.pivot[0] * 100 : 50;
    const pivotY = rt ? (1 - rt.pivot[1]) * 100 : 50;

    const cg = node.components.CanvasGroup;
    const isBeingDragged = dragState?.itemGoId === nodeId;
    const opacity = isBeingDragged ? 0.25 : cg && cg.enabled ? cg.alpha : 1;

    const img = node.components.Image;
    const imgColor: RGBA | null = img && img.enabled ? state.imageColorOverrides[nodeId] ?? img.color : null;
    const sprite = img?.spriteId ? scene.sprites[img.spriteId] : null;

    const tmp = node.components.TMP_Text;
    const legacyText = node.components.Text;

    const hasButton = Boolean(node.components.Button && node.components.Button.enabled && node.components.Button.interactable);
    const hasToggle = Boolean(node.components.Toggle && node.components.Toggle.enabled && node.components.Toggle.interactable);
    const isDragItem = Boolean(node.components.myDragDrop_item);
    const isConnParent = Boolean(node.components.myConnection_parent);
    const isConnChild = Boolean(node.components.myConnection_child);
    const isColoringImg = Boolean(node.components.myColoring_image);
    const isColoringBtn = Boolean(node.components.myColoring_color);
    const isAudioBtn = Boolean(node.components.audioBtn || node.components.questionAudioControl);
    const isInteractive = hasButton || hasToggle || isDragItem || isConnParent || isConnChild || isColoringImg || isColoringBtn || isAudioBtn;
    const isMask = Boolean(node.components.Mask?.enabled || node.components.RectMask2D?.enabled);

    // Determine rendered children (reparenting drag&drop items dynamically into slots!)
    const effectiveChildren = useMemo(() => {
      const base = node.children.filter((cid) => {
        if (state.dragParents[cid] && state.dragParents[cid] !== nodeId) return false;
        return true;
      });
      if (node.isSlot) {
        for (const [itemId, curParent] of Object.entries(state.dragParents)) {
          if (curParent === nodeId && !base.includes(itemId)) {
            base.push(itemId);
          }
        }
      }
      return base;
    }, [node.children, node.isSlot, nodeId, state.dragParents]);

    const activeChildIds = effectiveChildren.filter((cid) => state.activeMap[cid] ?? scene.nodes[cid]?.active);
    const layoutRects = useMemo(
      () => computeLayoutChildrenRects(node, activeChildIds, box.width, box.height, scene),
      [node, activeChildIds.join(','), box.width, box.height, scene]
    );

    const handleClick = async (e: React.MouseEvent) => {
      if (isDragItem) return;
      if (isColoringImg) {
        e.stopPropagation();
        if (sprite?.url) {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
          const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
          const hit = await checkSpriteAlphaHit(sprite.url, normX, normY);
          if (!hit) return;
        }
        runtime.handleColoringImageClick(nodeId);
        return;
      }
      if (hasToggle) {
        e.stopPropagation();
        runtime.handleToggleClick(nodeId);
        return;
      }
      if (hasButton || isColoringBtn || isAudioBtn) {
        e.stopPropagation();
        runtime.handleButtonClick(nodeId);
      }
    };

    const handlePointerDown = (e: React.PointerEvent) => {
      if (isDragItem) {
        e.stopPropagation();
        onStartDragItem(nodeId, e, box.width, box.height);
        return;
      }
      if (isConnParent) {
        e.stopPropagation();
        onStartConnect(nodeId, 'parent', e);
        return;
      }
      if (isConnChild) {
        e.stopPropagation();
        onStartConnect(nodeId, 'child', e);
      }
    };

    const transforms: string[] = [];
    if (Math.abs(rotDeg) > 0.01) transforms.push(`rotate(${rotDeg}deg)`);
    if (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001) transforms.push(`scale(${sx}, ${sy})`);

    // Highlight selected coloring palette button
    let selectedRing = false;
    if (isColoringBtn) {
      for (const sel of Object.values(state.coloringSelected)) {
        if (sel.name === node.name) {
          selectedRing = true;
          break;
        }
      }
    }

    const isSlotHovered = node.isSlot && hoveredSlotId === nodeId;

    // Text rendering
    const renderTextContent = () => {
      if (tmp && tmp.enabled) {
        const displayText = state.textOverrides[nodeId] ?? tmp.text;
        const c = state.textColorOverrides[nodeId] ?? tmp.color;
        if (c[3] <= 0.01 || !displayText) return null;

        const isBold = (tmp.fontStyle & 1) !== 0 || tmp.fontWeight >= 600;
        const isItalic = (tmp.fontStyle & 2) !== 0;
        const isUnderline = (tmp.fontStyle & 4) !== 0;
        const isUpper = (tmp.fontStyle & 16) !== 0;
        const outline = node.components.Outline;

        const fontAsset = tmp.fontAssetId ? scene.fontAssets?.[tmp.fontAssetId] : undefined;
        const resolvedFontFamily = fontAsset?.url
          ? `'kw-font-${fontAsset.id}', '${fontAsset.familyName}', 'Fredoka', 'Nunito', sans-serif`
          : fontAsset?.familyName
          ? `'${fontAsset.familyName}', 'Fredoka', 'Nunito', sans-serif`
          : "'Fredoka', 'Nunito', sans-serif";
        const isBoldAsset =
          fontAsset &&
          /bold|heavy|black/i.test(`${fontAsset.assetName} ${fontAsset.styleName}`);

        return (
          <UnityTmpText
            text={displayText}
            color={c}
            fontSize={tmp.fontSize}
            fontSizeMin={tmp.fontSizeMin}
            fontSizeMax={tmp.fontSizeMax}
            enableAutoSizing={tmp.enableAutoSizing}
            fontFamily={resolvedFontFamily}
            fontWeight={isBoldAsset ? 400 : isBold ? 700 : 400}
            isItalic={isItalic}
            isUnderline={isUnderline}
            isUpper={isUpper}
            horizontalAlignment={tmp.horizontalAlignment}
            verticalAlignment={tmp.verticalAlignment}
            isRichText={tmp.isRichText}
            wrapping={tmp.wrapping}
            margin={tmp.margin}
            textShadow={
              outline && outline.enabled
                ? `${outline.distance[0]}px ${-outline.distance[1]}px 0 ${rgbaToCss(outline.color)}`
                : undefined
            }
            boxWidth={box.width}
            boxHeight={box.height}
          />
        );
      }

      if (legacyText && legacyText.enabled) {
        const displayText = state.textOverrides[nodeId] ?? legacyText.text;
        const c = state.textColorOverrides[nodeId] ?? legacyText.color;
        if (c[3] <= 0.01 || !displayText) return null;
        const colAlign = legacyText.alignment % 3;
        const rowAlign = Math.floor(legacyText.alignment / 3);
        const tAlign: React.CSSProperties['textAlign'] = colAlign === 0 ? 'left' : colAlign === 2 ? 'right' : 'center';
        const vJust: React.CSSProperties['justifyContent'] =
          rowAlign === 0 ? 'flex-start' : rowAlign === 2 ? 'flex-end' : 'center';
        return (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: vJust,
              alignItems: 'stretch',
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          >
            <div
              style={{
                width: '100%',
                textAlign: tAlign,
                color: rgbaToCss(c),
                fontSize: `${legacyText.fontSize}px`,
                fontFamily: "'Fredoka', 'Nunito', sans-serif",
                fontWeight: legacyText.fontStyle === 1 || legacyText.fontStyle === 3 ? 700 : 600,
                lineHeight: 1.15,
                whiteSpace: 'pre-wrap',
                overflowWrap: 'break-word',
              }}
            >
              {displayText}
            </div>
          </div>
        );
      }
      return null;
    };

    const dropdown = node.components.Dropdown;
    const inputField = node.components.InputField;

    return (
      <div
        ref={(el) => {
          if (isConnParent || isConnChild || node.isSlot) {
            registerNodeElement(nodeId, el);
          }
        }}
        data-node-id={nodeId}
        data-node-name={node.name}
        data-slot-id={node.isSlot ? nodeId : undefined}
        data-conn-parent={isConnParent ? nodeId : undefined}
        data-conn-child={isConnChild ? nodeId : undefined}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        className={[
          'unity-node',
          hasButton || isColoringBtn || isAudioBtn ? 'unity-clickable' : '',
          isDragItem ? 'unity-draggable' : '',
          isConnParent || isConnChild ? 'unity-connectable' : '',
          isColoringImg ? 'unity-coloring-region' : '',
          selectedRing ? 'unity-color-selected' : '',
          isSlotHovered ? 'unity-slot-hovered' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{
          position: 'absolute',
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
          transformOrigin: `${pivotX}% ${pivotY}%`,
          transform: transforms.length > 0 ? transforms.join(' ') : undefined,
          opacity,
          overflow: isMask ? 'hidden' : 'visible',
          pointerEvents:
            isBeingDragged || (cg && cg.enabled && !cg.blocksRaycasts)
              ? 'none'
              : isInteractive || node.isSlot || Boolean(dropdown) || Boolean(inputField) || Boolean(img?.raycastTarget && imgColor && imgColor[3] > 0.01 && node.name.toLowerCase().includes('blocker'))
              ? 'auto'
              : 'none',
          cursor: isDragItem
            ? 'grab'
            : isConnParent || isConnChild
            ? 'crosshair'
            : isInteractive
            ? 'pointer'
            : 'default',
        }}
      >
        {/* Image visual */}
        {!hideOwnGraphic && img && img.enabled && imgColor && imgColor[3] > 0.005 && (
          sprite && sprite.url ? (
            <TintedSpriteImg
              url={sprite.url}
              color={imgColor}
              preserveAspect={img.preserveAspect}
              border={sprite.border}
              ppu={sprite.ppu}
              ppuMultiplier={img.ppuMultiplier}
              imageType={img.imageType}
              fillCenter={img.fillCenter}
              fillAmount={img.imageType === 3 ? img.fillAmount : 1}
              boxWidth={box.width}
              boxHeight={box.height}
            />
          ) : (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: rgbaToCss(imgColor),
                pointerEvents: 'none',
              }}
            />
          )
        )}

        {/* Text visual */}
        {!hideOwnGraphic && renderTextContent()}

        {/* Dropdown interactive control */}
        {dropdown && dropdown.enabled && (
          <select
            value={state.dropdownValues[nodeId] ?? dropdown.value}
            onChange={(e) => runtime.handleDropdownChange(nodeId, Number(e.target.value))}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              fontSize: '26px',
              fontFamily: "'Fredoka', sans-serif",
              fontWeight: 600,
              padding: '0 14px',
              borderRadius: '10px',
              border: '2px solid rgba(0,0,0,0.2)',
              background: 'rgba(255,255,255,0.92)',
              color: '#1e293b',
              cursor: 'pointer',
              zIndex: 5,
            }}
          >
            {dropdown.options.map((opt, idx) => (
              <option key={idx} value={idx}>
                {opt}
              </option>
            ))}
          </select>
        )}

        {/* InputField interactive control */}
        {inputField && inputField.enabled && (
          <input
            type="text"
            value={state.inputValues[nodeId] ?? ''}
            maxLength={inputField.characterLimit > 0 ? inputField.characterLimit : undefined}
            onChange={(e) => runtime.handleInputChange(nodeId, e.target.value)}
            onClick={(e) => e.stopPropagation()}
            placeholder="Type here..."
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              fontSize: '32px',
              fontFamily: "'Fredoka', sans-serif",
              fontWeight: 600,
              textAlign: 'center',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#1e293b',
              zIndex: 5,
            }}
          />
        )}

        {/* Children */}
        {effectiveChildren.map((cid) => (
          <UnityNode
            key={cid}
            nodeId={cid}
            parentSize={[box.width, box.height]}
            overrideRect={layoutRects?.[cid]}
            scene={scene}
            state={state}
            runtime={runtime}
            dragState={dragState}
            hoveredSlotId={hoveredSlotId}
            onStartDragItem={onStartDragItem}
            onStartConnect={onStartConnect}
            registerNodeElement={registerNodeElement}
            insideSlot={Boolean(node.isSlot && state.dragParents[cid] === nodeId)}
          />
        ))}
      </div>
    );
  }
);
