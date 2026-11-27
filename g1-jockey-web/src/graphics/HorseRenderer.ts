import { BoxGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { LEGS, type LegId, type Pose } from './AnimationController';
import { JockeyKit, JockeyRig } from './JockeyRenderer';

const COAT_COLORS: Record<string, number> = {
  bay: 0x7a4426,
  'dark bay': 0x4a2a1a,
  chestnut: 0xa0522d,
  grey: 0xb8b8b4,
  black: 0x1f1b18,
};

/** Saddle-cloth colours by gate bracket (1–8), as on Japanese racecards. */
export const BRACKET_COLORS = [0xf7f7f7, 0x222222, 0xd83a34, 0x2f62c9, 0xf2d43a, 0x2e9d4b, 0xf08a24, 0xf28bb3];

export function bracketOf(gate: number, fieldSize: number): number {
  // Brackets 1..8. With more than 8 runners the extra horses go to the
  // outside brackets first (18 runners: brackets 1–6 have 2, 7–8 have 3).
  if (fieldSize <= 8) return gate;
  const base = Math.floor(fieldSize / 8);
  const extra = fieldSize % 8;
  let upto = 0;
  for (let b = 1; b <= 8; b++) {
    upto += base + (b > 8 - extra ? 1 : 0);
    if (gate <= upto) return b;
  }
  return 8;
}

/** Shared horse geometry & materials, created once for the whole field. */
export class HorseKit {
  readonly body = new CapsuleGeometry(0.42, 1.25, 6, 14);
  readonly neck = new CapsuleGeometry(0.2, 0.7, 4, 10);
  readonly head = new CapsuleGeometry(0.15, 0.42, 4, 10);
  readonly ear = new ConeGeometry(0.05, 0.16, 6);
  readonly upper = new CylinderGeometry(0.11, 0.08, 0.55, 8);
  readonly lower = new CylinderGeometry(0.06, 0.05, 0.5, 8);
  readonly hoof = new BoxGeometry(0.12, 0.06, 0.12);
  readonly tail = new CylinderGeometry(0.04, 0.09, 0.7, 6);
  readonly cloth = new BoxGeometry(0.7, 0.02, 0.95);
  readonly hoofMat = new MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 });
  readonly maneMat = new MeshStandardMaterial({ color: 0x15110e, roughness: 0.9 });
  readonly jockey = new JockeyKit();
  private readonly coats = new Map<number, MeshStandardMaterial>();
  private readonly cloths = new Map<number, MeshStandardMaterial>();

  constructor() {
    this.body.rotateZ(Math.PI / 2); // capsule along +X
    this.neck.translate(0, 0.45, 0);
    this.neck.rotateZ(-Math.PI / 2); // extends along +X from the pivot
    this.head.translate(0, 0.28, 0);
    this.head.rotateZ(-Math.PI / 2);
    this.upper.translate(0, -0.275, 0);
    this.lower.translate(0, -0.25, 0);
    this.tail.translate(0, -0.35, 0);
  }

  coat(name: string): MeshStandardMaterial {
    const c = COAT_COLORS[name] ?? COAT_COLORS.bay!;
    let m = this.coats.get(c);
    if (!m) {
      m = new MeshStandardMaterial({ color: c, roughness: 0.55 });
      this.coats.set(c, m);
    }
    return m;
  }

  clothMat(color: number): MeshStandardMaterial {
    let m = this.cloths.get(color);
    if (!m) {
      m = new MeshStandardMaterial({ color, roughness: 0.7 });
      this.cloths.set(color, m);
    }
    return m;
  }

  dispose(): void {
    for (const g of [this.body, this.neck, this.head, this.ear, this.upper, this.lower, this.hoof, this.tail, this.cloth]) g.dispose();
    for (const m of [this.hoofMat, this.maneMat, ...this.coats.values(), ...this.cloths.values()]) m.dispose();
    this.jockey.dispose();
  }
}

interface LegRig {
  hip: Group;
  knee: Group;
}

/**
 * Procedural articulated horse (spec §9-2): body, neck, head, ears, tail and
 * four two-segment legs, plus its jockey. Placed from the (interpolated)
 * simulation snapshot; never feeds anything back into the simulation.
 */
export class HorseRig {
  readonly root = new Group();
  readonly body = new Group();
  readonly neck = new Group();
  readonly head = new Group();
  readonly ears = new Group();
  readonly tail = new Group();
  readonly legs = {} as Record<LegId, LegRig>;
  readonly jockey: JockeyRig;
  /** Small parts hidden at distance (LOD). */
  readonly detail: Group[];

  constructor(kit: HorseKit, coat: string, clothColor: number, silkColor: number) {
    this.root.name = 'horse';
    const coatMat = kit.coat(coat);
    this.body.position.y = 1.25;
    this.root.add(this.body);
    const trunk = new Mesh(kit.body, coatMat);
    trunk.castShadow = true;
    this.body.add(trunk);
    const cloth = new Mesh(kit.cloth, kit.clothMat(clothColor));
    cloth.position.set(0.05, 0.42, 0);
    this.body.add(cloth);

    this.neck.position.set(0.75, 0.2, 0);
    this.body.add(this.neck);
    const neckMesh = new Mesh(kit.neck, coatMat);
    neckMesh.castShadow = true;
    this.neck.add(neckMesh);
    this.head.position.set(0.9, 0, 0);
    this.neck.add(this.head);
    const headMesh = new Mesh(kit.head, coatMat);
    headMesh.castShadow = true;
    this.head.add(headMesh);
    for (const side of [-1, 1]) {
      const ear = new Mesh(kit.ear, coatMat);
      ear.position.set(0.02, 0.14, side * 0.07);
      this.ears.add(ear);
    }
    this.head.add(this.ears);

    this.tail.position.set(-1.0, 0.25, 0);
    this.tail.add(new Mesh(kit.tail, kit.maneMat));
    this.body.add(this.tail);

    const attach: Record<LegId, [number, number]> = { LF: [0.62, 0.22], RF: [0.62, -0.22], LH: [-0.62, 0.22], RH: [-0.62, -0.22] };
    for (const leg of LEGS) {
      const [x, z] = attach[leg];
      const hip = new Group();
      hip.position.set(x, -0.15, z);
      const upper = new Mesh(kit.upper, coatMat);
      upper.castShadow = true;
      hip.add(upper);
      const knee = new Group();
      knee.position.y = -0.55;
      const lower = new Mesh(kit.lower, coatMat);
      lower.castShadow = true;
      const hoof = new Mesh(kit.hoof, kit.hoofMat);
      hoof.position.y = -0.52;
      knee.add(lower, hoof);
      hip.add(knee);
      this.body.add(hip);
      this.legs[leg] = { hip, knee };
    }

    this.jockey = new JockeyRig(kit.jockey, silkColor, clothColor);
    this.jockey.root.position.set(0.1, 0.5, 0);
    this.body.add(this.jockey.root);
    this.detail = [this.ears, this.tail, this.jockey.detail];
  }

  place(x: number, y: number, z: number, heading: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = heading;
  }

  apply(p: Pose, animateLegs = true): void {
    this.body.position.y = 1.25 + p.bob;
    this.body.rotation.z = p.pitch;
    this.body.rotation.x = p.roll;
    this.neck.rotation.z = p.neck;
    this.head.rotation.z = p.head;
    this.ears.rotation.z = p.ears;
    this.tail.rotation.z = p.tail;
    if (animateLegs) {
      for (const leg of LEGS) {
        const l = this.legs[leg];
        l.hip.rotation.z = p.legs[leg].upper;
        l.knee.rotation.z = (leg.endsWith('F') ? -1 : 1) * p.legs[leg].lower;
      }
    }
    this.jockey.apply(p.jockey);
  }

  setDetailVisible(v: boolean): void {
    for (const d of this.detail) d.visible = v;
  }
}
