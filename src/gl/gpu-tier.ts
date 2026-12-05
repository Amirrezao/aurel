/**
 * A quick, private estimate of how much rendering this device can afford.
 * Reads only the GPU name and coarse hardware hints the browser already
 * exposes; nothing leaves the device. The estimate is only the starting
 * point: quality.ts corrects it from real frame times while the page runs.
 *
 *   tier 0  no WebGL2 at all: the page keeps its drawn (CSS) watch
 *   tier 1  software renderer or entry-level phone: 1x pixels, no extras
 *   tier 2  typical phone, tablet or integrated laptop GPU: up to 1.5x pixels
 *   tier 3  discrete desktop GPU, Apple silicon, recent iPhone/iPad: up to 2x
 */

export type Tier = 0 | 1 | 2 | 3;

export interface GpuTier {
  tier: Tier;
  renderer: string;
  mobile: boolean;
  /** highest device-pixel ratio worth rendering at on this tier */
  maxDpr: number;
  /** hardware anti-aliasing (MSAA); fixed when the renderer is created */
  msaa: boolean;
  /** lathe segments: smoothness of round parts */
  segments: number;
  reason: string;
}

interface NavigatorHints {
  deviceMemory?: number;
  userAgentData?: { mobile?: boolean };
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|lavapipe/i;
const APPLE = /apple/i;
const STRONG_DESKTOP = /nvidia|geforce|rtx|quadro|radeon (rx|pro)|arc\(tm\)|arc a\d/i;
const WEAK_MOBILE = /mali-(t|g[0-5]\d)\b|mali-4|adreno \(tm\) [2-5]\d\d|adreno \(tm\) 6[01]\d|powervr|sgx|vivante/i;

const TIERS: Record<Tier, Omit<GpuTier, 'tier' | 'renderer' | 'mobile' | 'reason'>> = {
  0: { maxDpr: 1, msaa: false, segments: 0 },
  1: { maxDpr: 1, msaa: false, segments: 96 },
  // Caps raised once frames at rest became the only ones drawn at full
  // resolution (frames in motion adapt): a still watch is never softer than
  // the screen showing it, up to 3x on phones that have it.
  2: { maxDpr: 2, msaa: true, segments: 128 },
  3: { maxDpr: 3, msaa: true, segments: 192 },
};

export function makeTier(tier: Tier, renderer: string, mobile: boolean, reason: string): GpuTier {
  const t = { tier, renderer, mobile, reason, ...TIERS[tier] };
  // Phones: one density for every frame, at most 2x. Fill rate is what a
  // phone GPU runs out of first, and switching density between moving and
  // still frames would reallocate the canvas each time (felt as a hitch).
  if (mobile) t.maxDpr = Math.min(t.maxDpr, 2);
  return t;
}

/**
 * Probe with a throwaway WebGL2 context (every 3D-capable browser has one,
 * WebGPU ones included), read the GPU name, then release the context at once.
 */
export function detectTier(): GpuTier {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = document.createElement('canvas').getContext('webgl2');
  } catch {
    gl = null;
  }
  let result = classify(gl);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  // ?tier=1|2|3 overrides the estimate (testing, support); never above what exists.
  const forced = Number(new URLSearchParams(location.search).get('tier'));
  if (gl && (forced === 1 || forced === 2 || forced === 3)) result = makeTier(forced as Tier, result.renderer, result.mobile, `forced tier ${forced}`);
  return result;
}

function classify(gl: WebGL2RenderingContext | null): GpuTier {
  if (!gl) return makeTier(0, 'none', false, 'no WebGL2');

  // Chromium and Safari put the real GPU name in RENDERER; Firefox needs the extension.
  let renderer = String(gl.getParameter(gl.RENDERER) ?? '');
  if (!renderer || /webkit|mozilla/i.test(renderer)) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? renderer);
  }

  const hints = navigator as Navigator & NavigatorHints;
  const mobile = hints.userAgentData?.mobile ?? matchMedia('(pointer: coarse)').matches;
  const memory = hints.deviceMemory ?? 8; // Safari and Firefox do not say: assume fine
  const cores = navigator.hardwareConcurrency ?? 4;

  if (SOFTWARE.test(renderer)) return makeTier(1, renderer, mobile, 'software rendering');
  // Safari reports "Apple GPU" and caps hardwareConcurrency, so iPhones must not
  // be judged by core count. Every iPhone/iPad that runs WebGL2 in Safari 17+
  // is an A12 or newer, which renders this scene easily.
  if (APPLE.test(renderer)) return makeTier(3, renderer, mobile, mobile ? 'iPhone or iPad' : 'Apple silicon');
  if (mobile) {
    if (WEAK_MOBILE.test(renderer) || memory <= 3 || cores <= 4) return makeTier(1, renderer, mobile, 'entry-level phone');
    return makeTier(2, renderer, mobile, 'phone or tablet');
  }
  if (STRONG_DESKTOP.test(renderer)) return makeTier(3, renderer, mobile, 'capable desktop GPU');
  return makeTier(2, renderer, mobile, 'integrated laptop GPU');
}

interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string; isFallbackAdapter?: boolean };
}

/**
 * Where WebGPU exists, its adapter tells the truth more plainly than the
 * WebGL renderer string (vendor and architecture, and whether it is a
 * software fallback). Only ever lowers the estimate, never raises it.
 */
export async function refineTier(tier: GpuTier): Promise<GpuTier> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } }).gpu;
  if (!gpu || tier.tier <= 1) return tier;
  try {
    const adapter = await gpu.requestAdapter();
    const info = adapter?.info;
    if (!adapter) return tier;
    if (info?.isFallbackAdapter || SOFTWARE.test(`${info?.vendor ?? ''} ${info?.architecture ?? ''}`)) {
      return makeTier(1, tier.renderer, tier.mobile, 'software GPU adapter');
    }
  } catch {
    /* WebGPU blocked or unavailable: keep the WebGL estimate */
  }
  return tier;
}
