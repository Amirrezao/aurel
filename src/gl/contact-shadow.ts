/**
 * Contact shadow: the soft darkening where an object nearly touches a
 * surface, which is what makes a floating product look placed rather than
 * pasted in. Same method as the well-known drei ContactShadows (not yet
 * available for three's WebGPU renderer), rewritten in TSL:
 *
 *  1. an orthographic camera films the object, looking along the surface
 *     normal, into a small render target; every fragment writes how close it
 *     is to the surface (closer = stronger);
 *  2. a transparent plane on the surface samples that target through a soft
 *     disc blur and shows it as shadow.
 *
 * The capture is redone only when the object has moved (render on demand),
 * at 256 px, with a flat material: a fraction of a normal frame.
 */

import { Group, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, type Object3D, type Scene, type WebGPURenderer } from 'three/webgpu';
import { float, positionWorld, pow, smoothstep, texture, uniform, uv, vec2, vec3, type Node } from 'three/tsl';
import { maskFromBloom } from './bloom-mask';

export interface ContactShadowOptions {
  /** 'z': a backdrop behind the object; 'y': a floor below it */
  axis: 'y' | 'z';
  /** where the surface is, along the axis (world units) */
  at: number;
  /** distance over which the shadow fades to nothing */
  depth: number;
  /** side of the square surface (world units) */
  size: number;
  /** render-target resolution */
  resolution?: number;
  /** maximum darkness, 0–1 */
  opacity?: number;
  /** blur radius as a fraction of the surface size */
  blur?: number;
  /** shift of the shadow on the surface, away from the key light (world units) */
  shift?: [number, number];
}

const TAPS: [number, number][] = [[0, 0]];
for (let ring = 1; ring <= 2; ring++) {
  const n = ring * 6;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + ring * 0.4;
    TAPS.push([Math.cos(a) * ring / 2, Math.sin(a) * ring / 2]);
  }
}

export class ContactShadow {
  readonly root = new Group();
  private readonly plane: Mesh;
  private readonly target: RenderTarget;
  private readonly camera: OrthographicCamera;
  private readonly capture: MeshBasicNodeMaterial;
  private readonly shade: MeshBasicNodeMaterial;
  private readonly strength = uniform(1);
  private readonly opts: Required<ContactShadowOptions>;
  dirty = true;

  constructor(options: ContactShadowOptions) {
    this.opts = { resolution: 256, opacity: 0.55, blur: 0.022, shift: [0, 0], ...options };
    const o = this.opts;
    this.target = new RenderTarget(o.resolution, o.resolution);
    const h = o.size / 2;
    this.camera = new OrthographicCamera(-h, h, h, -h, 0, o.depth);

    // Capture: brightness = nearness to the surface, with a gentle curve so the
    // shadow is darkest where the object nearly touches and still spreads.
    this.capture = new MeshBasicNodeMaterial();
    const along = o.axis === 'z' ? positionWorld.z : positionWorld.y;
    const near = smoothstep(o.depth, 0, along.sub(o.at));
    this.capture.colorNode = vec3(pow(near, float(1.3)), 0, 0);

    // Shadow plane: a disc-blurred read of the capture, as black with alpha.
    this.shade = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const map = this.target.texture;
    let sum: Node = float(0);
    for (const [x, y] of TAPS) sum = sum.add(texture(map, uv().add(vec2(x * o.blur * 2, y * o.blur * 2))).x);
    // The blur spreads the capture thin; a perceptual curve brings the soft
    // spread back up to a visible, photographic shadow.
    const shadow = smoothstep(0.0, 0.42, sum.div(TAPS.length));
    this.shade.colorNode = vec3(0, 0, 0);
    this.shade.opacityNode = shadow.mul(o.opacity).mul(this.strength);
    maskFromBloom(this.shade); // never part of the lume bloom (see bloom-mask.ts)

    this.plane = new Mesh(new PlaneGeometry(o.size, o.size), this.shade);
    this.plane.renderOrder = -1;
    if (o.axis === 'z') {
      this.plane.position.set(o.shift[0], o.shift[1], o.at);
      this.camera.position.set(0, 0, o.at + o.depth);
      this.camera.lookAt(0, 0, o.at);
    } else {
      this.plane.rotation.set(-Math.PI / 2, 0, 0);
      this.plane.position.set(o.shift[0], o.at, o.shift[1]);
      this.camera.position.set(0, o.at + o.depth, 0);
      this.camera.up.set(0, 0, -1);
      this.camera.lookAt(0, o.at, 0);
    }
    this.root.add(this.plane, this.camera);
    this.root.name = 'contact-shadow';
  }

  /** 0–1: fade the whole shadow (night, transitions). */
  set intensity(v: number) {
    this.strength.value = v;
  }

  /**
   * Re-film the caster if it moved. Call just before the frame is rendered.
   * Everything in `scene` except the shadow plane is captured.
   */
  update(renderer: WebGPURenderer, scene: Scene): void {
    if (!this.dirty) return;
    this.dirty = false;
    const prevOverride = scene.overrideMaterial;
    const prevEnv = scene.environment;
    this.plane.visible = false;
    scene.overrideMaterial = this.capture;
    scene.environment = null;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = prevOverride;
    scene.environment = prevEnv;
    this.plane.visible = true;
  }

  /** Mark for a fresh capture (the caster moved). */
  touch(_by?: Object3D): void {
    this.dirty = true;
  }

  dispose(): void {
    this.target.dispose();
    this.plane.geometry.dispose();
    this.capture.dispose();
    this.shade.dispose();
  }
}
