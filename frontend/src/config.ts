// Static demo mode (GitHub Pages): data is read from /demo instead of the FastAPI backend.
// Enabled by `npm run build:demo` (see .env.demo).
export const IS_STATIC = import.meta.env.VITE_STATIC_DEMO === 'true';

// Vite base path: './' locally and on GitHub Pages project sites.
const BASE = import.meta.env.BASE_URL;

export function staticUrl(path: string): string {
  return `${BASE}${path}`;
}

// The exporter writes asset URLs as "demo/...". Prefix them with the deploy base path.
export function resolveAssetUrls<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => resolveAssetUrls(v)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveAssetUrls(v);
    }
    return out as T;
  }
  if (typeof value === 'string' && value.startsWith('demo/')) {
    return (BASE + value) as unknown as T;
  }
  return value;
}
