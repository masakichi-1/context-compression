/** The starting gate (Phase 10-E): a stall for every horse on the start line, doors that open at the start. */
import { Box3, InstancedMesh, Matrix4, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RACE_CONFIG } from '../../config/RaceConfig';
import { buildStartingGate } from '../../graphics/environment/StartingGate';
import { RaceManager } from '../../racing/RaceManager';
import { fieldEntries } from '../helpers/fixtures';
import { builtVenue } from '../helpers/jra';

const course = builtVenue('hanshin').find((b) => b.data.id === 'hanshin-turf-outer-A')!.data;

describe('starting gate', () => {
  const rm = new RaceManager({ course, distance: 1600, going: 'good', seed: 'gate', entries: fieldEntries() });
  const gate = buildStartingGate(rm.course, rm.runners.length, DEFAULT_RACE_CONFIG);

  it('has a stall for each horse: every horse of the field stands inside the gate\'s footprint', () => {
    const box = new Box3().setFromObject(gate.group);
    for (const s of rm.states) {
      const p = new Vector3(s.position.x, box.min.y + 1, s.position.z);
      expect(box.containsPoint(p), `horse ${s.id}`).toBe(true);
    }
    // one door per horse
    const doors = gate.group.getObjectByName('gate-doorPads') as InstancedMesh;
    expect(doors.count).toBe(rm.runners.length);
    // a modest number of draw calls
    let meshes = 0;
    gate.group.traverse((o) => (o as InstancedMesh).isMesh && meshes++);
    expect(meshes).toBeLessThanOrEqual(8);
  });

  it('the doors are shut at the start and swing open in the first half second', () => {
    const doors = gate.group.getObjectByName('gate-doorPads') as InstancedMesh;
    const dir = (t: number) => {
      gate.update(t);
      const m = new Matrix4();
      doors.getMatrixAt(0, m);
      // where the panel's own x axis (its width) points
      return new Vector3(1, 0, 0).transformDirection(m);
    };
    const shut = dir(0);
    const open = dir(0.6);
    expect(shut.dot(open)).toBeLessThan(0.3); // turned by close to a right angle or more
  });

  it('is hidden once the field is far away', () => {
    gate.update(0);
    expect(gate.group.visible).toBe(true);
    gate.update(30);
    expect(gate.group.visible).toBe(false);
  });

  it('the rider can see the course ahead over the shut doors (nothing at eye height in front of the stall)', () => {
    gate.update(0);
    gate.group.updateMatrixWorld(true);
    const p0 = rm.course.worldPose(0, 0);
    const fwd = new Vector3(Math.cos(p0.heading), 0, -Math.sin(p0.heading));
    for (const i of [0, 8, 17]) {
      const st = rm.states[i]!.position;
      for (const h of [2.7, 3.0]) {
        const ray = new Raycaster(new Vector3(st.x - fwd.x * 1.2, st.y + h, st.z - fwd.z * 1.2), fwd, 0, 12);
        expect(ray.intersectObject(gate.group, true), `horse ${i} eye ${h}`).toHaveLength(0);
      }
    }
  });
});
