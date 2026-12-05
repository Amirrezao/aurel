/**
 * Try it on: the watch on the visitor's own wrist, through the
 * camera, in the browser.
 *
 * - The camera picture never leaves the device: it is drawn into a canvas on
 *   the page and nowhere else, nothing is recorded or uploaded, and the
 *   camera is released the moment the dialog closes or the page is hidden.
 * - Wrist tracking uses a hand-landmark model that runs on the device
 *   (MediaPipe Hand Landmarker, loaded on demand only when the visitor opens
 *   the dialog). From the wrist and knuckle points it places the watch where
 *   a watch sits, just above the wrist joint, sizes the 39 mm case from the
 *   width across the knuckles, and turns it so the crown faces the hand and
 *   the strap wraps around the wrist.
 * - If the model cannot load (offline, blocked, an old device), the watch
 *   can be placed by hand instead: drag it onto the wrist, pinch or scroll to
 *   size it, turn it with two fingers or the buttons.
 * - The watch is drawn from the same colours as the 3D watch and the
 *   configurator, with its hands at the visitor's real time.
 */
import { REFERENCES } from '../data/references';

const VERSION = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const CASE_MM = 39;
const KNUCKLES_MM = 80;   // index to little-finger knuckle, an adult average

interface Skin { m1: string; m2: string; m3: string; d1: string; d2: string; dt: string; h1: string; h2: string; s1: string; s2: string; st: string }
interface Pose { x: number; y: number; d: number; a: number; o: number }
interface Point { x: number; y: number; z?: number }
interface Landmarker {
  detectForVideo(v: HTMLVideoElement, t: number): { landmarks: Point[][]; handedness?: { categoryName: string }[][] };
  close(): void;
}

interface Pin { metal?: number; dial?: number; strap?: { a: string; b: string; st: string } }
interface TT { createPolicy(name: string, rules: { createScriptURL?: (u: string) => string | null }): unknown; defaultPolicy?: unknown }

/* ---- Look ---------------------------------------------------------------- */

function currentSkin(): Skin {
  const pin = (window as unknown as { __aurelProductInput?: Pin }).__aurelProductInput;
  const slug = document.documentElement.dataset.ref;
  const own = REFERENCES.find((r) => r.slug === slug) ?? REFERENCES[0];
  const metal = REFERENCES[pin?.metal ?? -1] ?? own;
  const dial = REFERENCES[pin?.dial ?? -1] ?? own;
  const s = { ...own.skin } as unknown as Skin;
  const m = metal.skin as unknown as Skin, d = dial.skin as unknown as Skin;
  Object.assign(s, { m1: m.m1, m2: m.m2, m3: m.m3, d1: d.d1, d2: d.d2, dt: d.dt, h1: d.h1, h2: d.h2 });
  if (pin?.strap) Object.assign(s, { s1: pin.strap.a, s2: pin.strap.b, st: pin.strap.st });
  return s;
}

/**
 * The watch seen from above, centred on (0,0), 1 unit = the case diameter.
 * Local +x is three o'clock (the crown), local -y is twelve o'clock; the
 * strap runs along y, around the wrist.
 */
function drawWatch(g: CanvasRenderingContext2D, s: Skin, now: Date) {
  const R = 0.5;
  // Strap, both halves, with a soft shadow on the skin.
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.45)';
  g.shadowBlur = 0.12;
  g.shadowOffsetY = 0.04;
  const strap = g.createLinearGradient(-0.26, 0, 0.26, 0);
  strap.addColorStop(0, s.s2); strap.addColorStop(0.25, s.s1); strap.addColorStop(0.75, s.s1); strap.addColorStop(1, s.s2);
  g.fillStyle = strap;
  g.beginPath(); g.roundRect(-0.26, -1.9, 0.52, 3.8, 0.08); g.fill();
  g.restore();
  g.strokeStyle = s.st; g.lineWidth = 0.008; g.setLineDash([0.035, 0.025]);
  for (const x of [-0.22, 0.22]) { g.beginPath(); g.moveTo(x, -1.85); g.lineTo(x, -0.62); g.moveTo(x, 0.62); g.lineTo(x, 1.85); g.stroke(); }
  g.setLineDash([]);
  // Lugs.
  const metal = g.createLinearGradient(-R, -R, R, R);
  metal.addColorStop(0, s.m1); metal.addColorStop(0.5, s.m2); metal.addColorStop(1, s.m3);
  g.fillStyle = metal;
  for (const [x, y] of [[-0.3, -0.62], [0.22, -0.62], [-0.3, 0.44], [0.22, 0.44]]) { g.beginPath(); g.roundRect(x, y, 0.08, 0.18, 0.02); g.fill(); }
  // Crown at three o'clock.
  g.beginPath(); g.roundRect(R - 0.01, -0.06, 0.07, 0.12, 0.015); g.fill();
  // Case, with a shadow, then a polished bezel.
  g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 0.1; g.shadowOffsetY = 0.03;
  g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill(); g.restore();
  const bezel = g.createRadialGradient(-0.15, -0.2, 0.05, 0, 0, R);
  bezel.addColorStop(0, s.m1); bezel.addColorStop(0.85, s.m2); bezel.addColorStop(1, s.m3);
  g.fillStyle = bezel; g.beginPath(); g.arc(0, 0, R * 0.95, 0, Math.PI * 2); g.fill();
  // Dial.
  const dial = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.84);
  dial.addColorStop(0, s.d1); dial.addColorStop(1, s.d2);
  g.fillStyle = dial; g.beginPath(); g.arc(0, 0, R * 0.84, 0, Math.PI * 2); g.fill();
  // Indices.
  g.strokeStyle = s.h1; g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    if (i === 6) continue;   // the small seconds sits there
    const a = (i / 12) * Math.PI * 2, sx = Math.sin(a), cy = -Math.cos(a);
    g.lineWidth = i % 3 === 0 ? 0.03 : 0.018;
    g.beginPath(); g.moveTo(sx * R * 0.62, cy * R * 0.62); g.lineTo(sx * R * 0.76, cy * R * 0.76); g.stroke();
  }
  // Small seconds.
  const sub = { x: 0, y: R * 0.42, r: R * 0.2 };
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.arc(sub.x, sub.y, sub.r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = s.dt; g.lineWidth = 0.006; g.beginPath(); g.arc(sub.x, sub.y, sub.r, 0, Math.PI * 2); g.stroke();
  // Hands at the visitor's time.
  const sec = now.getSeconds() + now.getMilliseconds() / 1000, min = now.getMinutes() + sec / 60, hr = (now.getHours() % 12) + min / 60;
  const hand = (turn: number, len: number, w: number, x = 0, y = 0, col = s.h1) => {
    g.save(); g.translate(x, y); g.rotate(turn * Math.PI * 2);
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(0, len * 0.18); g.lineTo(0, -len); g.stroke(); g.restore();
  };
  hand(hr / 12, R * 0.48, 0.032);
  hand(min / 60, R * 0.7, 0.024);
  hand(Math.floor(sec * 8) / 8 / 60, sub.r * 0.85, 0.008, sub.x, sub.y, s.h2);
  g.fillStyle = s.h1; g.beginPath(); g.arc(0, 0, 0.022, 0, Math.PI * 2); g.fill();
  // Sapphire: a soft reflection across the crystal.
  const glass = g.createLinearGradient(-R, -R, R * 0.2, R * 0.2);
  glass.addColorStop(0, 'rgba(255,255,255,0.16)'); glass.addColorStop(0.5, 'rgba(255,255,255,0.03)'); glass.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glass; g.beginPath(); g.arc(0, 0, R * 0.84, 0, Math.PI * 2); g.fill();
}

/* ---- Tracking -------------------------------------------------------------- */

let policyMade = false;
/** The model's loader adds a <script> from the CDN; allow that one address only. */
function allowLoaderScript() {
  const tt = (window as unknown as { trustedTypes?: TT }).trustedTypes;
  if (policyMade || !tt || tt.defaultPolicy) return;
  policyMade = true;
  try {
    tt.createPolicy('default', {
      createScriptURL: (u) => (u.startsWith(CDN + '/') ? u : null),
    });
  } catch { /* already defined */ }
}

async function loadLandmarker(): Promise<Landmarker | null> {
  try {
    allowLoaderScript();
    const url = `${CDN}/vision_bundle.mjs`;
    const mp = await import(/* @vite-ignore */ url) as {
      FilesetResolver: { forVisionTasks(root: string): Promise<unknown> };
      HandLandmarker: { createFromOptions(f: unknown, o: unknown): Promise<Landmarker> };
    };
    const files = await mp.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = (delegate: 'GPU' | 'CPU') => mp.HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try { return await make('GPU'); } catch { return await make('CPU'); }
  } catch {
    return null;
  }
}

/* ---- The dialog ------------------------------------------------------------ */

let dialog: HTMLDialogElement | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function button(label: string, cls = 'tr-btn'): HTMLButtonElement {
  const b = el('button', cls, label);
  b.type = 'button';
  return b;
}

export function openTryOn(opener?: HTMLElement): void {
  if (dialog) { dialog.remove(); dialog = null; }
  const d = el('dialog', 'tr');
  d.setAttribute('aria-labelledby', 'tr-title');
  d.setAttribute('data-dc-foreign', '');
  dialog = d;

  const head = el('div', 'tr-head');
  const title = el('h2', 'tr-title', 'Try it on');
  title.id = 'tr-title';
  const close = button('Close', 'tr-btn tr-close');
  head.append(title, close);

  const stage = el('div', 'tr-stage');
  const canvas = el('canvas', 'tr-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Your camera picture, with the watch drawn on your wrist');
  const video = el('video');
  video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
  const status = el('p', 'tr-status');
  status.setAttribute('role', 'status');
  stage.append(canvas, status);

  const bar = el('div', 'tr-bar');
  const flip = button('Switch camera');
  const turnL = button('↺', 'tr-btn tr-icon'); const turnR = button('↻', 'tr-btn tr-icon');
  turnL.setAttribute('aria-label', 'Turn the watch left'); turnR.setAttribute('aria-label', 'Turn the watch right');
  const shot = button('Save a photo', 'tr-btn tr-primary');
  bar.append(flip, turnL, turnR, shot);
  const note = el('p', 'tr-note', 'The camera picture stays on this device. Nothing is recorded or sent. On a phone, hold your wrist about 30 cm from the camera, the back of your hand towards it.');

  d.append(head, stage, bar, note);
  document.body.append(d);
  d.showModal();

  const g = canvas.getContext('2d')!;
  const skin = currentSkin();
  let facing: 'environment' | 'user' = matchMedia('(pointer: coarse)').matches ? 'environment' : 'user';
  let stream: MediaStream | null = null;
  let lm: Landmarker | null = null;
  let tracking: 'loading' | 'on' | 'off' = 'loading';
  let raf = 0, lastSeen = 0, lastVideoTime = -1, manual = false, alive = true, noCamera = false;
  const pose: Pose = { x: 0, y: 0, d: 0, a: 0, o: 0 };
  const target: Pose = { x: 0, y: 0, d: 0, a: 0, o: 0 };
  const say = (t: string) => { if (status.textContent !== t) status.textContent = t; };

  // Where the video sits in the canvas (cover, mirrored for the front camera).
  let map = { s: 1, ox: 0, oy: 0, mirror: false };
  const toCanvas = (p: Point) => {
    let x = p.x * video.videoWidth * map.s + map.ox;
    if (map.mirror) x = canvas.width - x;
    return { x, y: p.y * video.videoHeight * map.s + map.oy };
  };

  function resetManual() {
    target.x = canvas.width / 2; target.y = canvas.height / 2;
    target.d = Math.min(canvas.width, canvas.height) * 0.26; target.a = 0; target.o = 1;
    Object.assign(pose, target);
  }

  async function startCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    noCamera = false;
    if (!navigator.mediaDevices?.getUserMedia) { noCamera = true; say('This browser cannot open a camera here. Open the site in its own tab to try the watch on.'); return; }
    say('Opening the camera…');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) {
      const name = (e as { name?: string }).name;
      noCamera = true;
      let framed = false;
      try { framed = window.self !== window.top; } catch { framed = true; }
      if (framed) { say('The camera is blocked inside this preview. Open the site in its own tab to try the watch on.'); return; }
      say(name === 'NotAllowedError' ? 'Camera access was declined. You can allow it in the browser’s site settings and try again.' : 'No camera could be opened on this device.');
      return;
    }
    if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = stream;
    await video.play().catch(() => {});
    map.mirror = facing === 'user';
    if (tracking === 'off' || manual) resetManual();
    say(tracking === 'loading' ? 'Preparing wrist tracking…' : tracking === 'on' ? 'Show the back of your wrist to the camera.' : 'Drag the watch onto your wrist.');
  }

  function fit() {
    const r = stage.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    if (!pose.d) resetManual();
  }

  function track(now: number) {
    if (!lm || manual || video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    let res;
    try { res = lm.detectForVideo(video, now); } catch { return; }
    const hand = res.landmarks?.[0];
    if (!hand) return;
    const p0 = toCanvas(hand[0]), p5 = toCanvas(hand[5]), p9 = toCanvas(hand[9]), p17 = toCanvas(hand[17]);
    const knuckles = Math.hypot(p5.x - p17.x, p5.y - p17.y);
    const ux = p9.x - p0.x, uy = p9.y - p0.y, ul = Math.hypot(ux, uy) || 1;
    const hx = ux / ul, hy = uy / ul;   // from the wrist towards the fingers
    // The model names hands as seen in a mirror; the back camera is not one.
    let label = res.handedness?.[0]?.[0]?.categoryName ?? 'Left';
    if (!map.mirror) label = label === 'Left' ? 'Right' : 'Left';
    // Crown towards the hand on a left wrist; towards the elbow on a right one.
    const sign = label === 'Left' ? 1 : -1;
    target.a = Math.atan2(hy * sign, hx * sign);
    target.d = knuckles * (CASE_MM / KNUCKLES_MM);
    target.x = p0.x - hx * knuckles * 0.32;
    target.y = p0.y - hy * knuckles * 0.32;
    target.o = 1;
    if (!lastSeen) Object.assign(pose, target);
    lastSeen = now;
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (canvas.width !== Math.round(stage.clientWidth * Math.min(2, devicePixelRatio || 1))) fit();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#06090B';
    g.fillRect(0, 0, canvas.width, canvas.height);
    if (video.readyState >= 2 && video.videoWidth) {
      map.s = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      map.ox = (canvas.width - video.videoWidth * map.s) / 2;
      map.oy = (canvas.height - video.videoHeight * map.s) / 2;
      g.save();
      if (map.mirror) { g.translate(canvas.width, 0); g.scale(-1, 1); }
      g.drawImage(video, map.ox, map.oy, video.videoWidth * map.s, video.videoHeight * map.s);
      g.restore();
      track(now);
    }
    if (!manual && tracking === 'on') {
      if (lastSeen && now - lastSeen > 600) { target.o = 0; say('Looking for your wrist…'); }
      else if (lastSeen) say('On your wrist. Turn it to the light.');
    }
    // Ease towards the target: steady, without lagging behind a moving arm.
    const k = manual ? 1 : 0.45;
    pose.x += (target.x - pose.x) * k; pose.y += (target.y - pose.y) * k; pose.d += (target.d - pose.d) * k;
    let da = target.a - pose.a; da = Math.atan2(Math.sin(da), Math.cos(da)); pose.a += da * k;
    pose.o += (target.o - pose.o) * 0.2;
    if (pose.o > 0.02 && pose.d > 4) {
      g.save();
      g.globalAlpha = pose.o;
      g.translate(pose.x, pose.y); g.rotate(pose.a); g.scale(pose.d, pose.d);
      drawWatch(g, skin, new Date());
      g.restore();
    }
  }

  // Placing by hand: drag, pinch, scroll, turn.
  const pts = new Map<number, { x: number; y: number }>();
  let pinch = 0, twist = 0;
  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  };
  const goManual = () => {
    if (manual) return;
    manual = true; lastSeen = 0; target.o = 1;
    Object.assign(target, pose);
    if (!target.d) resetManual();
    say('Placed by hand. Drag, pinch or scroll to adjust.');
  };
  canvas.addEventListener('pointerdown', (e) => {
    goManual();
    pts.set(e.pointerId, local(e));
    canvas.setPointerCapture(e.pointerId);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); twist = Math.atan2(b.y - a.y, b.x - a.x); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const q = local(e);
    if (pts.size === 1) { target.x += q.x - p.x; target.y += q.y - p.y; }
    pts.set(e.pointerId, q);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (pinch) target.d = Math.max(30, Math.min(canvas.width, target.d * dist / pinch));
      target.a += ang - twist;
      pinch = dist; twist = ang;
    }
  });
  const up = (e: PointerEvent) => { pts.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); goManual(); target.d = Math.max(30, Math.min(canvas.width, target.d * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
  turnL.addEventListener('click', () => { goManual(); target.a -= Math.PI / 12; });
  turnR.addEventListener('click', () => { goManual(); target.a += Math.PI / 12; });
  flip.addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; lastSeen = 0; void startCamera(); });
  shot.addEventListener('click', () => {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = el('a');
      a.href = URL.createObjectURL(blob);
      a.download = `aurel-${document.documentElement.dataset.ref ?? 'watch'}-on-my-wrist.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      say('Photo saved to your downloads.');
    }, 'image/png');
  });

  function stop() {
    alive = false;
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    lm?.close();
    lm = null;
    document.removeEventListener('visibilitychange', onHide);
  }
  const onHide = () => { if (document.hidden) d.close(); };
  document.addEventListener('visibilitychange', onHide);
  close.addEventListener('click', () => d.close());
  d.addEventListener('close', () => { stop(); d.remove(); if (dialog === d) dialog = null; opener?.focus(); });

  fit();
  raf = requestAnimationFrame(frame);
  void startCamera();
  void loadLandmarker().then((m) => {
    if (!alive) { m?.close(); return; }
    lm = m;
    tracking = m ? 'on' : 'off';
    if (!m) { manual = true; resetManual(); if (!noCamera) say('Wrist tracking is not available here. Drag the watch onto your wrist; pinch or scroll to size it.'); }
    else if (stream && !noCamera) say('Show the back of your wrist to the camera.');
  });
}
