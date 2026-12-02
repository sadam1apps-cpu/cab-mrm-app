const DEFAULT_SVG_ICON = '/icon.svg';
const DEFAULT_PNG_ICON = '/pwa-192x192.png';
const DEFAULT_APPLE_ICON = '/apple-touch-icon.png';

function renderSquareIconDataUrl(
  img: HTMLImageElement,
  size: number,
  backgroundColor?: string
): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.clearRect(0, 0, size, size);
  }

  const padding = Math.round(size * 0.08);
  const maxDim = size - padding * 2;
  const srcW = img.naturalWidth || img.width || maxDim;
  const srcH = img.naturalHeight || img.height || maxDim;
  const scale = Math.min(maxDim / srcW, maxDim / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const offsetX = Math.round((size - drawW) / 2);
  const offsetY = Math.round((size - drawH) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

  return canvas.toDataURL('image/png');
}

function setLinkHref(id: string, href: string, type?: string): void {
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (existing) {
    existing.href = href;
    if (type) existing.type = type;
  }
}

export function applyUploadedLogoAsFavicon(logoDataUrl: string | null | undefined): void {
  if (typeof document === 'undefined') return;

  if (!logoDataUrl) {
    setLinkHref('app-favicon', DEFAULT_SVG_ICON, 'image/svg+xml');
    setLinkHref('app-alternate-favicon', DEFAULT_PNG_ICON, 'image/png');
    setLinkHref('app-apple-touch-icon', DEFAULT_APPLE_ICON);
    return;
  }

  const img = new Image();
  img.onload = () => {
    const favicon64 = renderSquareIconDataUrl(img, 64);
    const apple180 = renderSquareIconDataUrl(img, 180, '#ffffff');
    if (favicon64) {
      setLinkHref('app-favicon', favicon64, 'image/png');
      setLinkHref('app-alternate-favicon', favicon64, 'image/png');
    }
    if (apple180) {
      setLinkHref('app-apple-touch-icon', apple180);
    }
  };
  img.src = logoDataUrl;
}
