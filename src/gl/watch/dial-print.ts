/**
 * The printed layer of the dial (minute track, logo, small-seconds track),
 * drawn with Canvas 2D in the site's own Bodoni Moda and used as a texture.
 * Real dials are pad-printed the same way: flat ink on top of the finish.
 *
 * Canvas orientation matches a watch face: 12 o'clock at the top.
 * The alpha channel says where ink is; the dial shader mixes it over the finish.
 */

import { LAYOUT } from './dial-spec';

const SERIF = "'Bodoni Moda Variable', 'Bodoni Moda Fallback', Didot, serif";
const SANS = "'Hanken Grotesk Variable', 'Hanken Grotesk Fallback', Arial, sans-serif";

export interface DialPrint {
  canvas: HTMLCanvasElement;
  draw(ink: string): void;
  /** resolves once the web fonts are in, after which draw() is exact */
  fontsReady: Promise<void>;
}

export function createDialPrint(size: number): DialPrint {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');

  const fontsReady = Promise.all([
    document.fonts.load(`400 64px ${SERIF}`),
    document.fonts.load(`500 64px ${SANS}`),
  ]).then(() => undefined, () => undefined);

  function draw(ink: string): void {
    if (!ctx) return;
    const c = size / 2;
    const r = size / 2; // dial radius in pixels
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(c, c);
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;

    // Minute track: 60 fine ticks, the five-minute ones slightly longer.
    for (let i = 0; i < 60; i++) {
      ctx.save();
      ctx.rotate((i / 60) * Math.PI * 2);
      const long = i % 5 === 0;
      const w = r * (long ? 0.011 : 0.007);
      const len = r * (long ? LAYOUT.trackTick * 1.25 : LAYOUT.trackTick);
      ctx.fillRect(-w / 2, -r * LAYOUT.trackOuter, w, len);
      ctx.restore();
    }
    // Thin ring framing the track.
    ctx.lineWidth = r * 0.004;
    ctx.beginPath();
    ctx.arc(0, 0, r * LAYOUT.trackOuter, 0, Math.PI * 2);
    ctx.stroke();

    // Logo and the line under it, letter-spaced like the drawn watch.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    spaced(ctx, 'AUREL', `400 ${r * LAYOUT.logoSize}px ${SERIF}`, 0, -r * LAYOUT.logoY, r * LAYOUT.logoSize * 0.34);
    spaced(ctx, 'AUTOMATIC', `500 ${r * LAYOUT.subTextSize}px ${SANS}`, 0, -r * LAYOUT.subTextY, r * LAYOUT.subTextSize * 0.36);

    // Small seconds at six: 60 ticks, longer every 15, and 15 · 30 · 45 · 60.
    const sy = r * LAYOUT.subCentre;
    const sr = r * LAYOUT.subRadius;
    ctx.save();
    ctx.translate(0, sy);
    for (let i = 0; i < 60; i++) {
      ctx.save();
      ctx.rotate((i / 60) * Math.PI * 2);
      const major = i % 15 === 0;
      const minor = i % 5 === 0;
      const len = sr * (major ? 0.2 : minor ? 0.13 : 0.08);
      const w = sr * (major ? 0.045 : 0.025);
      ctx.fillRect(-w / 2, -sr * 0.97, w, len);
      ctx.restore();
    }
    ctx.lineWidth = sr * 0.02;
    ctx.beginPath();
    ctx.arc(0, 0, sr * 0.97, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = `500 ${sr * 0.17}px ${SANS}`;
    for (const [label, a] of [['60', 0], ['15', 0.25], ['30', 0.5], ['45', 0.75]] as const) {
      const ang = a * Math.PI * 2;
      ctx.fillText(label, Math.sin(ang) * sr * 0.58, -Math.cos(ang) * sr * 0.58);
    }
    ctx.restore();
    ctx.restore();
  }

  return { canvas, draw, fontsReady };
}

/** Draw text with tracking (letter-spacing), centred on x. */
function spaced(ctx: CanvasRenderingContext2D, text: string, font: string, x: number, y: number, tracking: number): void {
  ctx.font = font;
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (text.length - 1);
  let cx = x - total / 2;
  ctx.textAlign = 'left';
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, cx, y);
    cx += widths[i] + tracking;
  });
  ctx.textAlign = 'center';
}
