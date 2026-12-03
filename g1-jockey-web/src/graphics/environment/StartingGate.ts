import { BoxGeometry, Color, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RaceConfig } from '../../config/RaceConfig';
import type { RaceCourse } from '../../racing/RaceCourse';

/**
 * The starting gate (発馬機, Phase 10-E): one stall for every horse, standing on the start line where the field
 * waits (shapes after the venue images of the gate: green padded partitions, a steel frame with a walkway on top,
 * red posts at the front, a door that swings open). The rear is open, so the cameras behind the field see the
 * horses in their stalls. The doors open in the first 0.4 s of the race; the gate stays until the field is well
 * away, then is hidden.
 */
export interface StartingGate {
  group: Group;
  /** Open the doors for the time since the start (s), hide the gate when the field is far down the course. */
  update(elapsed: number): void;
}

/** Stall: the horse's origin sits in the middle of its length; the horse reaches about 1.25 m ahead of it and 1.2 m behind. */
const BACK = -1.55;
const FRONT = 1.95;
const OPEN_TIME = 0.4;
const OPEN_ANGLE = (100 * Math.PI) / 180;
const HIDE_AFTER = 9;

export function buildStartingGate(course: RaceCourse, fieldSize: number, cfg: Pick<RaceConfig, 'firstGateLane' | 'gateSpacing'>, railClearance = 0.6): StartingGate {
  const maxLane = course.width - railClearance;
  const lanes = Array.from({ length: fieldSize }, (_, i) => Math.min(maxLane, cfg.firstGateLane + i * cfg.gateSpacing));
  const w = cfg.gateSpacing;
  // the frame at the start line (progress 0): where lane 0 is, forwards and outwards (towards the outer rail)
  const p0 = course.worldPose(0, 0);
  const fwd = new Vector3(Math.cos(p0.heading), 0, -Math.sin(p0.heading));
  const up = new Vector3(0, 1, 0);
  const q = course.worldPose(0, 1).position;
  const out = new Vector3(q.x - p0.position.x, 0, q.z - p0.position.z).normalize();
  const origin = new Vector3(p0.position.x, p0.position.y, p0.position.z);
  const basis = new Matrix4().makeBasis(fwd, up, out);
  const at = (f: number, y: number, o: number) => origin.clone().addScaledVector(fwd, f).addScaledVector(up, y).addScaledVector(out, o);

  /** A box spanning [f0,f1] forwards, [y0,y1] up and [o0,o1] outwards. */
  const box = (f0: number, f1: number, y0: number, y1: number, o0: number, o1: number): BufferGeometry => {
    const g = new BoxGeometry(Math.abs(f1 - f0), Math.abs(y1 - y0), Math.abs(o1 - o0));
    const m = new Matrix4().makeBasis(fwd, up, out);
    m.setPosition(at((f0 + f1) / 2, (y0 + y1) / 2, (o0 + o1) / 2));
    g.applyMatrix4(m);
    return g;
  };

  const edges = [lanes[0]! - w / 2, ...lanes.map((l) => l + w / 2)];
  const pads: BufferGeometry[] = [];
  const steel: BufferGeometry[] = [];
  const red: BufferGeometry[] = [];
  // partitions: padded to 1.55 m, a rail above them to the top, posts at the corners
  for (const e of edges) {
    pads.push(box(BACK, FRONT, 0, 1.55, e - 0.06, e + 0.06));
    steel.push(box(BACK, FRONT, 1.55, 1.62, e - 0.05, e + 0.05));
    steel.push(box(BACK - 0.05, BACK + 0.05, 0, 2.5, e - 0.05, e + 0.05));
    red.push(box(FRONT - 0.07, FRONT + 0.07, 0, 2.5, e - 0.06, e + 0.06));
    steel.push(box(BACK, FRONT, 2.3, 2.38, e - 0.04, e + 0.04));
  }
  const total0 = edges[0]! - 0.1;
  const total1 = edges[edges.length - 1]! + 0.1;
  // the walkway on top, a rail round it, the front and rear beams
  steel.push(box(BACK - 0.1, FRONT + 0.1, 2.5, 2.58, total0, total1));
  steel.push(box(BACK - 0.1, FRONT + 0.1, 3.5, 3.55, total0, total0 + 0.05));
  steel.push(box(BACK - 0.1, FRONT + 0.1, 3.5, 3.55, total1 - 0.05, total1));
  // (only a thin top rail across the front and rear: a wall at the height of the rider's eyes would hide the course ahead)
  steel.push(box(FRONT + 0.05, FRONT + 0.1, 3.5, 3.55, total0, total1));
  steel.push(box(BACK - 0.1, BACK - 0.05, 3.5, 3.55, total0, total1));
  steel.push(box(FRONT - 0.05, FRONT + 0.05, 2.38, 2.5, total0, total1));
  for (const e of [total0, total1]) steel.push(box(BACK - 0.05, FRONT + 0.05, 2.5, 3.55, e - 0.04, e + 0.04));
  // numbered plates on the front of the walkway (plain, the gate number is the stall's place)
  const plate = (o: number) => box(FRONT + 0.1, FRONT + 0.13, 3.6, 4.1, o - 0.35, o + 0.35);
  const plates: BufferGeometry[] = lanes.map(plate);

  const mat = (hex: string, rough: number, metal: number, name: string) => {
    const m = new MeshStandardMaterial({ color: new Color(hex), roughness: rough, metalness: metal, side: DoubleSide });
    m.name = name;
    return m;
  };
  const group = new Group();
  group.name = 'startingGate';
  const parts: [BufferGeometry[], MeshStandardMaterial, string][] = [
    [pads, mat('#1f5b39', 0.85, 0, 'gatePad'), 'gate-pads'],
    [steel, mat('#a9b0b4', 0.4, 0.65, 'gateSteel'), 'gate-steel'],
    [red, mat('#a3221d', 0.6, 0.1, 'gateRed'), 'gate-red'],
    [plates, mat('#ecebe6', 0.6, 0, 'gatePlate'), 'gate-plates'],
  ];
  for (const [g, m, name] of parts) {
    const mesh = new Mesh(mergeGeometries(g), m);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // the doors: a padded lower panel and three bars above, hinged at the stall's inner edge, swinging forwards
  const doorW = w - 0.12;
  const padDoor = new BoxGeometry(doorW, 1.0, 0.05).translate(doorW / 2, 0.5 + 0.1, 0);
  const barDoor = mergeGeometries([0.0, 0.45, 0.9].map((y) => new BoxGeometry(doorW, 0.05, 0.05).translate(doorW / 2, 1.2 + y, 0)));
  const doorsPad = new InstancedMesh(padDoor, mat('#1f5b39', 0.85, 0, 'gateDoorPad'), fieldSize);
  const doorsBar = new InstancedMesh(barDoor, mat('#a9b0b4', 0.4, 0.65, 'gateDoorBar'), fieldSize);
  doorsPad.name = 'gate-doorPads';
  doorsBar.name = 'gate-doorBars';
  group.add(doorsPad, doorsBar);

  const m = new Matrix4();
  const rot = new Matrix4();
  let lastAngle = -1;
  const pose = (angle: number) => {
    lanes.forEach((l, i) => {
      // hinge at the stall's inner edge on the front line; the panel points outwards (+z of the local frame) when shut
      const hinge = at(FRONT - 0.02, 0, l - w / 2 + 0.06);
      // local frame of the door: x = across the stall (along out), z = the door's thickness; swing about the up axis
      const local = new Matrix4().makeBasis(out, up, fwd.clone().multiplyScalar(-1));
      rot.makeRotationY(-angle);
      m.copy(local).multiply(rot);
      m.setPosition(hinge);
      doorsPad.setMatrixAt(i, m);
      doorsBar.setMatrixAt(i, m);
    });
    doorsPad.instanceMatrix.needsUpdate = true;
    doorsBar.instanceMatrix.needsUpdate = true;
  };
  pose(0);
  void Quaternion;
  void basis;

  return {
    group,
    update(elapsed: number) {
      group.visible = elapsed < HIDE_AFTER;
      const t = Math.max(0, Math.min(1, elapsed / OPEN_TIME));
      const angle = OPEN_ANGLE * (t * t * (3 - 2 * t));
      if (Math.abs(angle - lastAngle) > 1e-4) {
        pose(angle);
        lastAngle = angle;
      }
    },
  };
}
