/**
 * The movement seen through the sapphire caseback: a bridge plate with
 * Geneva stripes, a gold rotor with circular graining that swings with the
 * wrist, a balance wheel beating at 4 Hz (28,800 vph) and ruby jewels.
 * Finishes are drawn in TSL, so the whole movement is a handful of meshes.
 */

import { Color, CylinderGeometry, Group, Mesh, MeshPhysicalNodeMaterial, TorusGeometry, type BufferGeometry } from 'three/webgpu';
import { float, length, mix, positionLocal, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { lathe, toThree } from '../geometry';

const TAU = Math.PI * 2;

/** A flat disc sector on the lathe (rotor), facing −Y once flipped. */
function sector(r0: number, r1: number, y: number, arc: number, segments: number): BufferGeometry {
  return toThree(lathe([[r0, y], [r1, y]], segments, arc));
}

export class Movement3D {
  readonly group = new Group();
  private readonly rotor: Mesh;
  private readonly balance: Group;
  private readonly materials: MeshPhysicalNodeMaterial[] = [];
  private rotorAngle = 0;
  private rotorSpeed = 0;

  /**
   * @param radius visible radius of the caseback window
   * @param y height of the plate (inside the case, under the window)
   */
  constructor(radius: number, y: number, segments: number) {
    // Plate with Geneva stripes: broad parallel bands of alternating sheen.
    const plate = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.3, color: new Color('#AEB3B6') });
    const band = sin(positionLocal.x.mul(0.94).add(positionLocal.z.mul(0.34)).mul(14.0));
    plate.colorNode = vec3(0.42, 0.44, 0.45).mul(mix(0.82, 1.12, smoothstep(-0.2, 0.6, band)));
    plate.roughnessNode = mix(float(0.22), float(0.42), smoothstep(-0.6, 0.6, band));
    // Gold rotor with circular graining.
    const gold = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.25 });
    const r = length(vec2(positionLocal.x, positionLocal.z));
    gold.colorNode = vec3(0.86, 0.62, 0.32).mul(mix(0.88, 1.06, sin(r.mul(180.0)).mul(0.5).add(0.5)));
    gold.roughnessNode = float(0.2).add(sin(r.mul(180.0)).mul(0.06));
    const brass = new MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.2, color: new Color('#D9B777') });
    const ruby = new MeshPhysicalNodeMaterial({ metalness: 0, roughness: 0.05, clearcoat: 1, color: new Color('#9E1530') });
    this.materials.push(plate, gold, brass, ruby);

    // The movement is built facing +Y then flipped to face the back (−Y).
    const inner = new Group();
    inner.add(new Mesh(toThree(lathe([[0, 0], [radius, 0]], segments)), plate));

    // Rotor: a half-disc sector and its hub, turning about the centre.
    this.rotor = new Mesh(sector(0.16, radius * 0.94, 0.05, Math.PI, segments), gold);
    this.rotor.name = 'rotor';
    const hub = new Mesh(new CylinderGeometry(0.17, 0.17, 0.06, 32), gold);
    hub.position.y = 0.04;

    // Balance wheel: rim and two arms, oscillating about its staff.
    this.balance = new Group();
    const rim = new Mesh(new TorusGeometry(0.27, 0.022, 10, 48), brass);
    rim.rotation.set(Math.PI / 2, 0, 0);
    const arm = new Mesh(new CylinderGeometry(0.018, 0.018, 0.54, 8), brass);
    arm.rotation.set(0, 0, Math.PI / 2);
    this.balance.add(rim, arm);
    this.balance.position.set(-0.62, 0.0, 0.5); // below the rotor, which sweeps over it

    // Jewels: rubies set in polished chatons.
    const jewelGeo = new CylinderGeometry(0.035, 0.035, 0.03, 16);
    const chatonGeo = new CylinderGeometry(0.07, 0.07, 0.02, 24);
    for (const [x, z] of [[-0.62, 0.5], [0.55, -0.62], [0.78, 0.2], [-0.2, -0.85]] as const) {
      const ch = new Mesh(chatonGeo, brass);
      ch.position.set(x, 0.012, z);
      const j = new Mesh(jewelGeo, ruby);
      j.position.set(x, 0.022, z);
      inner.add(ch, j);
    }
    inner.add(this.rotor, hub, this.balance);
    inner.rotation.set(Math.PI, 0, 0); // face the caseback
    this.group.add(inner);
    this.group.position.y = y;
    this.group.name = 'movement';
  }

  /**
   * Advance the rotor (it swings when the watch is turned, then settles) and
   * the balance (4 Hz). `turn` is how fast the watch is being rotated (rad/s).
   */
  update(dt: number, time: number, turn: number, calm: boolean): void {
    if (calm) return;
    this.rotorSpeed += (turn * 1.6 - this.rotorSpeed) * Math.min(1, dt * 2);
    this.rotorSpeed *= Math.exp(-dt * 0.8);
    this.rotorAngle += (this.rotorSpeed + 0.15) * dt;
    this.rotor.rotation.y = this.rotorAngle % TAU;
    this.balance.rotation.y = Math.sin(time * TAU * 4) * 2.2;
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    this.materials.forEach((m) => m.dispose());
  }
}
