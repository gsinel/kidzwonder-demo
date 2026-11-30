import { RGBA } from '../types';

const loadedImages = new Map<string, Promise<HTMLImageElement>>();
const tintedCache = new Map<string, string>();
const alphaCanvasCache = new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>();

export function isWhiteOpaque(c: RGBA): boolean {
  return c[0] > 0.99 && c[1] > 0.99 && c[2] > 0.99 && c[3] > 0.99;
}

export function rgbaToCss(c: RGBA): string {
  const r = Math.round(Math.max(0, Math.min(1, c[0])) * 255);
  const g = Math.round(Math.max(0, Math.min(1, c[1])) * 255);
  const b = Math.round(Math.max(0, Math.min(1, c[2])) * 255);
  const a = Math.max(0, Math.min(1, c[3]));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  const existing = loadedImages.get(url);
  if (existing) return existing;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  loadedImages.set(url, p);
  return p;
}

export async function getTintedSpriteUrl(url: string, color: RGBA): Promise<string> {
  if (isWhiteOpaque(color)) return url;
  const key = `${url}|${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)},${Math.round(color[3] * 255)}`;
  const cached = tintedCache.get(key);
  if (cached) return cached;

  const img = await loadImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return url;

  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  const cr = color[0];
  const cg = color[1];
  const cb = color[2];
  const ca = color[3];
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.round(d[i] * cr);
    d[i + 1] = Math.round(d[i + 1] * cg);
    d[i + 2] = Math.round(d[i + 2] * cb);
    d[i + 3] = Math.round(d[i + 3] * ca);
  }
  ctx.putImageData(imgData, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  tintedCache.set(key, dataUrl);
  return dataUrl;
}

export async function checkSpriteAlphaHit(url: string, normX: number, normY: number): Promise<boolean> {
  try {
    let entry = alphaCanvasCache.get(url);
    if (!entry) {
      const img = await loadImage(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return true;
      ctx.drawImage(img, 0, 0);
      entry = { canvas, ctx };
      alphaCanvasCache.set(url, entry);
    }
    const px = Math.max(0, Math.min(entry.canvas.width - 1, Math.floor(normX * entry.canvas.width)));
    const py = Math.max(0, Math.min(entry.canvas.height - 1, Math.floor(normY * entry.canvas.height)));
    const pixel = entry.ctx.getImageData(px, py, 1, 1).data;
    return pixel[3] > 2;
  } catch {
    return true;
  }
}
