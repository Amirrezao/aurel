/**
 * Minimal typings for the parts of three.js (r187) this site uses.
 * three ships no TypeScript types of its own; @types/three can replace this
 * file later (delete it and add the package), with no code changes expected.
 */

declare module 'three/webgpu' {
  export type ColorInput = string | number | Color;

  export class Color {
    constructor(r?: ColorInput, g?: number, b?: number);
    r: number; g: number; b: number;
    set(c: ColorInput): this;
    setRGB(r: number, g: number, b: number): this;
    multiplyScalar(s: number): this;
    copy(c: Color): this;
  }

  export class Vector2 { constructor(x?: number, y?: number); x: number; y: number; set(x: number, y: number): this; }
  export class Vector3 {
    constructor(x?: number, y?: number, z?: number);
    x: number; y: number; z: number;
    set(x: number, y: number, z: number): this;
    setScalar(s: number): this;
    copy(v: Vector3): this;
    project(camera: Object3D): this;
    clone(): Vector3;
  }
  export class Euler { x: number; y: number; z: number; set(x: number, y: number, z: number, order?: string): this; }

  export class Object3D {
    name: string;
    visible: boolean;
    position: Vector3;
    rotation: Euler;
    scale: Vector3;
    renderOrder: number;
    children: Object3D[];
    parent: Object3D | null;
    add(...objects: Object3D[]): this;
    remove(...objects: Object3D[]): this;
    traverse(cb: (o: Object3D) => void): void;
    lookAt(x: number, y: number, z: number): void;
    up: Vector3;
    getWorldPosition(target: Vector3): Vector3;
    localToWorld(v: Vector3): Vector3;
    updateMatrixWorld(force?: boolean): void;
  }
  export class Group extends Object3D {}
  export class DirectionalLight extends Object3D { constructor(color?: ColorInput, intensity?: number); intensity: number; color: Color; }
  export class SpotLight extends Object3D {
    constructor(color?: ColorInput, intensity?: number, distance?: number, angle?: number, penumbra?: number, decay?: number);
    intensity: number; color: Color; angle: number; penumbra: number; decay: number; distance: number; target: Object3D;
  }

  export class Texture {
    dispose(): void;
    needsUpdate: boolean;
    colorSpace: string;
    flipY: boolean;
    anisotropy: number;
    generateMipmaps: boolean;
    minFilter: number;
    magFilter: number;
  }
  export class CanvasTexture extends Texture { constructor(canvas: HTMLCanvasElement | OffscreenCanvas); }
  export class RenderTarget { constructor(w?: number, h?: number, options?: Record<string, unknown>); texture: Texture; dispose(): void; setSize(w: number, h: number): void; }

  export class Scene extends Object3D {
    background: Color | Texture | null;
    environment: Texture | null;
    overrideMaterial: Material | null;
    environmentIntensity: number;
  }

  export class OrthographicCamera extends Object3D {
    constructor(left?: number, right?: number, top?: number, bottom?: number, near?: number, far?: number);
    up: Vector3;
    updateProjectionMatrix(): void;
  }
  export class PerspectiveCamera extends Object3D {
    setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    fov: number; aspect: number; near: number; far: number;
    updateProjectionMatrix(): void;
  }

  export class BufferAttribute {
    constructor(array: ArrayLike<number>, itemSize: number);
    count: number;
    needsUpdate: boolean;
    getX(i: number): number; getY(i: number): number; getZ(i: number): number;
    setX(i: number, v: number): this; setY(i: number, v: number): this; setZ(i: number, v: number): this;
  }
  export class BufferGeometry {
    setAttribute(name: string, attr: BufferAttribute): this;
    getAttribute(name: string): BufferAttribute;
    setIndex(index: BufferAttribute | number[]): this;
    computeVertexNormals(): void;
    rotateX(a: number): this;
    rotateY(a: number): this;
    rotateZ(a: number): this;
    translate(x: number, y: number, z: number): this;
    scale(x: number, y: number, z: number): this;
    dispose(): void;
  }
  export class TorusGeometry extends BufferGeometry {
    constructor(radius?: number, tube?: number, radialSegments?: number, tubularSegments?: number, arc?: number);
  }
  export class RingGeometry extends BufferGeometry { constructor(inner?: number, outer?: number, thetaSegments?: number, phiSegments?: number); }
  export class CylinderGeometry extends BufferGeometry {
    constructor(rTop?: number, rBottom?: number, h?: number, radial?: number, hSeg?: number, open?: boolean);
  }
  export class Shape {
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    quadraticCurveTo(cx: number, cy: number, x: number, y: number): this;
    bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): this;
  }
  export class ExtrudeGeometry extends BufferGeometry {
    constructor(shape: Shape, options?: {
      depth?: number; steps?: number; curveSegments?: number;
      bevelEnabled?: boolean; bevelThickness?: number; bevelSize?: number; bevelOffset?: number; bevelSegments?: number;
    });
  }
  export class PlaneGeometry extends BufferGeometry { constructor(w?: number, h?: number); }
  export class SphereGeometry extends BufferGeometry { constructor(r?: number, ws?: number, hs?: number); }

  export interface MaterialParameters { [key: string]: unknown }
  export class Material {
    side: number;
    mrtNode: unknown;
    transparent: boolean;
    depthWrite: boolean;
    blending: number;
    blendEquation: number;
    blendSrc: number;
    blendDst: number;
    needsUpdate: boolean;
    blendSrcAlpha: number | null;
    blendDstAlpha: number | null;
    dispose(): void;
  }
  export class MeshBasicMaterial extends Material { constructor(p?: MaterialParameters); color: Color; }
  export class MeshBasicNodeMaterial extends MeshBasicMaterial { colorNode: unknown; opacityNode: unknown; vertexNode: unknown; }
  export class MeshPhysicalNodeMaterial extends Material {
    map: Texture | null;
    constructor(p?: MaterialParameters);
    color: Color;
    metalness: number;
    roughness: number;
    clearcoat: number;
    clearcoatRoughness: number;
    anisotropy: number;
    envMapIntensity: number;
    colorNode: unknown;
    roughnessNode: unknown;
    metalnessNode: unknown;
    clearcoatNode: unknown;
    clearcoatRoughnessNode: unknown;
    normalNode: unknown;
    anisotropyNode: unknown;
    specularColorNode: unknown;
    specularIntensity: number;
    opacityNode: unknown;
    transmission: number;
    emissive: Color;
    emissiveIntensity: number;
    emissiveNode: unknown;
  }

  export class Mesh extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
    geometry: BufferGeometry;
    material: Material | Material[];
    frustumCulled: boolean;
  }

  export interface DeviceLostInfo { api: string; message: string; reason: string | null }

  export class WebGPURenderer {
    compileAsync(scene: Object3D, camera: Object3D): Promise<void>;
    constructor(p?: {
      canvas?: HTMLCanvasElement;
      antialias?: boolean;
      alpha?: boolean;
      forceWebGL?: boolean;
      powerPreference?: 'high-performance' | 'low-power';
    });
    domElement: HTMLCanvasElement;
    backend: { isWebGPUBackend?: boolean; isWebGLBackend?: boolean };
    toneMapping: number;
    toneMappingExposure: number;
    outputColorSpace: string;
    info: { render: { calls: number; triangles: number } };
    onDeviceLost: (info: DeviceLostInfo) => void;
    init(): Promise<this>;
    render(scene: Scene, camera: PerspectiveCamera | OrthographicCamera): void;
    setRenderTarget(target: RenderTarget | null): void;
    getRenderTarget(): RenderTarget | null;
    setPixelRatio(n: number): void;
    setSize(w: number, h: number, updateStyle?: boolean): void;
    setClearColor(c: ColorInput, alpha?: number): void;
    dispose(): void;
  }

  export class PMREMGenerator {
    constructor(renderer: WebGPURenderer);
    fromScene(scene: Scene, sigma?: number, near?: number, far?: number): RenderTarget;
    dispose(): void;
  }

  export class RenderPipeline {
    constructor(renderer: WebGPURenderer);
    outputNode: unknown;
    render(): void;
    dispose(): void;
  }
  export const MaterialBlending: number;
  export const NeutralToneMapping: number;
  export const CustomBlending: number;
  export const AddEquation: number;
  export const OneFactor: number;
  export const ZeroFactor: number;
  export const LinearFilter: number;
  export const OneMinusSrcAlphaFactor: number;
  export const SRGBColorSpace: string;
  export const FrontSide: number;
  export const BackSide: number;
  export const DoubleSide: number;
}

declare module 'three/tsl' {
  /** A shader graph node. Kept loose on purpose: TSL is a chainable DSL. */
  export interface Node {
    add(v: NodeInput): Node; sub(v: NodeInput): Node; mul(v: NodeInput): Node; div(v: NodeInput): Node;
    x: Node; y: Node; z: Node; w: Node; xy: Node; xz: Node; rgb: Node; a: Node;
    oneMinus(): Node;
    dot(v: NodeInput): Node;
    abs(): Node;
    negate(): Node;
    max(v: NodeInput): Node;
    greaterThan(v: NodeInput): Node;
    lessThan(v: NodeInput): Node;
  }
  export type NodeInput = Node | number;
  export interface UniformNode<T> extends Node { value: T }

  export const positionLocal: Node;
  export const positionWorld: Node;
  export const positionGeometry: Node;
  export const screenCoordinate: Node;
  export function dot(a: NodeInput, b: NodeInput): Node;
  export function exp(v: NodeInput): Node;
  export function min(a: NodeInput, b: NodeInput): Node;
  export function sqrt(v: NodeInput): Node;
  export function sRGBTransferEOTF(c: NodeInput): Node;
  export const output: Node;
  export const emissive: Node;
  export interface PassNode extends Node { getTextureNode(name?: string): Node; setMRT(m: MRTNode): this }
  export interface MRTNode extends Node { setBlendMode(name: string, mode: BlendMode): this }
  export class BlendMode { constructor(blending: number) }
  export function pass(scene: import('three/webgpu').Scene, camera: import('three/webgpu').PerspectiveCamera): PassNode;
  export function mrt(outputs: Record<string, Node>): MRTNode;
  export const normalView: Node;
  export const positionViewDirection: Node;
  export function pow(a: NodeInput, b: NodeInput): Node;
  export function uniform<T>(value: T): UniformNode<T>;
  export function float(v: NodeInput): Node;
  export function vec3(x: NodeInput | import('three/webgpu').Color, y?: NodeInput, z?: NodeInput): Node;
  export function atan(y: NodeInput, x?: NodeInput): Node;
  export function vec2(x: NodeInput, y?: NodeInput): Node;
  export function vec4(x: NodeInput, y?: NodeInput, z?: NodeInput, w?: NodeInput): Node;
  export function length(v: NodeInput): Node;
  export function uv(index?: number): Node;
  export function texture(tex: import('three/webgpu').Texture, uv?: Node): Node;
  export function sin(v: NodeInput): Node;
  export function fwidth(v: NodeInput): Node;
  export function mix(a: NodeInput, b: NodeInput, t: NodeInput): Node;
  export function smoothstep(lo: NodeInput, hi: NodeInput, x: NodeInput): Node;
  export function step(edge: NodeInput, x: NodeInput): Node;
  export function abs(v: NodeInput): Node;
  export function fract(v: NodeInput): Node;
  export function floor(v: NodeInput): Node;
  export function sign(v: NodeInput): Node;
  export function normalize(v: NodeInput): Node;
  export function select(cond: NodeInput, a: NodeInput, b: NodeInput): Node;
  export function transformNormalToView(n: NodeInput): Node;
  export function hash(seed: NodeInput): Node;
  export function clamp(v: NodeInput, lo: NodeInput, hi: NodeInput): Node;
}

declare module 'three/addons/tsl/display/BloomNode.js' {
  import type { Node, UniformNode } from 'three/tsl';
  export interface BloomNode extends Node { strength: UniformNode<number>; radius: UniformNode<number>; threshold: UniformNode<number>; dispose(): void }
  export function bloom(node: Node, strength?: number, radius?: number, threshold?: number): BloomNode;
}
