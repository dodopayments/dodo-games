import { CanvasTexture, SRGBColorSpace } from 'three/webgpu';

export const FONT = '"Avenir Next", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';

const cache = new Map<string, CanvasTexture>();

/** Canvas drawing turned into a texture, cached by `key`. */
export function drawnTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is unavailable');
  draw(ctx, width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  cache.set(key, texture);
  return texture;
}

export interface LabelOptions {
  color?: string;
  /** Omit for a transparent background. */
  background?: string;
  width?: number;
  height?: number;
  weight?: number;
  /** Largest font size in texture pixels. Text shrinks to fit the width. */
  size?: number;
}

export function labelTexture(text: string, options: LabelOptions = {}): CanvasTexture {
  const { color = '#0d0d0d', background, width = 256, height = 256, weight = 800 } = options;
  const size = options.size ?? height * 0.6;
  const key = ['label', text, color, background, width, height, weight, size].join('|');
  return drawnTexture(key, width, height, (ctx) => {
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `${weight} ${size}px ${FONT}`;
    const fitted = Math.min(size, (size * width * 0.86) / Math.max(1, ctx.measureText(text).width));
    ctx.font = `${weight} ${fitted}px ${FONT}`;
    const box = ctx.measureText(text);
    const middle = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
    ctx.fillText(text, width / 2, height / 2 + middle);
  });
}

/** 24x24 path icons shared by HUD buttons and 3D surfaces. */
export const ICONS = {
  back: 'M15 5l-7 7 7 7',
  pause: 'M8 5v14M16 5v14',
  play: 'M8 5l11 7-11 7z',
  sound: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  muted: 'M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5',
  left: 'M14 6l-6 6 6 6',
  right: 'M10 6l6 6-6 6',
  up: 'M6 14l6-6 6 6',
  down: 'M6 10l6 6 6-6',
  rotate: 'M19 12a7 7 0 1 1-2.5-5.4M17 2.5v4.5h-4.5',
  drop: 'M12 4v11M7 11l5 5 5-5M6 20h12',
  hold: 'M6 4h12v16H6zM9 8h6M9 12h6',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6z',
  bolt: 'M13 2.5L5 13.5h5.5L10 21.5l8.5-11.5H13z',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.8 9c-.4-1-1.5-1.5-2.8-1.5-1.6 0-2.8.7-2.8 2 0 3 5.8 1.5 5.8 4.5 0 1.4-1.3 2.2-3 2.2-1.5 0-2.7-.6-3-1.8M12 6v12',
  card: 'M3 6h18v12H3zM3 10h18M6.5 14.5h4',
  crypto: 'M12 2.5l6 9.5-6 3.5L6 12zM6 14l6 7.5 6-7.5-6 3.5z',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 20h.1M20 14h.1',
  upi: 'M13 3l-5 18M17.5 6l-3 12 5-6z',
  key: 'M8 11a4 4 0 1 0 0 .1M12 11h9M18 11v4M21 11v3',
  wallet: 'M4 7h15v12H4zM4 7l11-3v3M15 13h4',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  gateway: 'M4 20V9l8-5 8 5v11M9 20v-7h6v7',
  vault: 'M4 4h16v15H4zM12 8a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 11.5V8M6 19v2M18 19v2',
  bank: 'M3 9l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  star: 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z',
  heart: 'M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20z',
  fire: 'M12 3l3 9-3 9-3-9zM5 12h14',
} as const;

export type IconName = keyof typeof ICONS;

/** Draws a stroked icon centred on a texture. */
export function iconTexture(
  name: IconName,
  options: { color?: string; background?: string; size?: number; caption?: string } = {},
): CanvasTexture {
  const { color = '#0d0d0d', background, size = 256, caption } = options;
  return drawnTexture(['icon', name, color, background, size, caption].join('|'), size, size, (ctx) => {
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, size, size);
    }
    ctx.save();
    const scale = (size / 24) * (caption ? 0.6 : 0.84);
    ctx.translate(size / 2, size * (caption ? 0.42 : 0.5));
    ctx.scale(scale, scale);
    ctx.translate(-12, -12);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(ICONS[name]));
    ctx.restore();
    if (!caption) return;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.font = `800 ${size * 0.13}px ${FONT}`;
    ctx.fillText(caption, size / 2, size * 0.86);
  });
}

/** The same icons as inline SVG for HTML buttons. */
export function iconSvg(name: IconName): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
