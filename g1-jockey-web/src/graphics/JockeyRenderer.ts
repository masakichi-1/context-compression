import { BoxGeometry, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import type { Pose } from './AnimationController';

/** Shared jockey geometry (spec §9-5 model sharing). */
export class JockeyKit {
  readonly torso = new BoxGeometry(0.22, 0.55, 0.34);
  readonly head = new SphereGeometry(0.13, 12, 10);
  readonly limb = new CapsuleGeometry(0.05, 0.3, 4, 8);
  readonly whip = new BoxGeometry(0.02, 0.6, 0.02);
  readonly skin = new MeshStandardMaterial({ color: 0xe0b48f, roughness: 0.8 });
  readonly breeches = new MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.8 });
  readonly whipMat = new MeshStandardMaterial({ color: 0x222222 });
  private readonly silks = new Map<number, MeshStandardMaterial>();

  silk(color: number): MeshStandardMaterial {
    let m = this.silks.get(color);
    if (!m) {
      m = new MeshStandardMaterial({ color, roughness: 0.5 });
      this.silks.set(color, m);
    }
    return m;
  }

  dispose(): void {
    for (const g of [this.torso, this.head, this.limb, this.whip]) g.dispose();
    for (const m of [this.skin, this.breeches, this.whipMat, ...this.silks.values()]) m.dispose();
  }
}

/** Procedural jockey (spec §9-3): crouch, rein hands, pushing, whip, lean. */
export class JockeyRig {
  readonly root = new Group();
  readonly torso = new Group();
  readonly armL = new Group();
  readonly armR = new Group();
  /** Small parts hidden at distance (LOD). */
  readonly detail = new Group();

  constructor(kit: JockeyKit, silkColor: number, capColor: number) {
    this.root.name = 'jockey';
    const silk = kit.silk(silkColor);
    // legs folded in short stirrups
    for (const side of [-1, 1]) {
      const thigh = new Mesh(kit.limb, kit.breeches);
      thigh.position.set(0.05, 0.02, side * 0.2);
      thigh.rotation.z = -1.1;
      const shin = new Mesh(kit.limb, kit.breeches);
      shin.position.set(0.14, -0.22, side * 0.24);
      shin.rotation.z = 0.5;
      this.root.add(thigh, shin);
    }
    this.root.add(this.torso);
    const body = new Mesh(kit.torso, silk);
    body.position.y = 0.28;
    body.castShadow = true;
    const head = new Mesh(kit.head, kit.silk(capColor));
    head.position.y = 0.66;
    head.castShadow = true;
    this.torso.add(body, head);
    for (const [arm, side] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(0.04, 0.5, side * 0.2);
      const upper = new Mesh(kit.limb, silk);
      upper.position.y = -0.2;
      arm.add(upper);
      this.detail.add(arm);
    }
    const whip = new Mesh(kit.whip, kit.whipMat);
    whip.position.set(0.02, -0.5, 0);
    this.armR.add(whip);
    this.torso.add(this.detail);
  }

  apply(p: Pose['jockey']): void {
    this.root.position.y = p.lift;
    this.root.rotation.x = p.lean;
    this.torso.rotation.z = -p.torso;
    this.armL.rotation.z = p.arms + 0.4;
    this.armR.rotation.z = p.arms + 0.4 + p.whipArm;
  }
}
