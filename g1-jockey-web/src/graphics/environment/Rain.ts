import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments, type Scene, type Vector3 } from 'three';

/**
 * Rain (Phase 9-6): streaks falling in a box that follows the camera. The streaks are a few
 * thousand line segments updated on the CPU (one draw call); the box wraps, so the rain looks
 * endless without spawning anything.
 */
export class Rain {
  readonly lines: LineSegments;
  private readonly pos: Float32Array;
  private readonly drops: Float32Array; // x, y, z in the box's own frame
  private static readonly SIZE = 70; // box half-width (m)
  private static readonly HEIGHT = 40;
  private static readonly SPEED = 9; // m/s
  private static readonly LENGTH = 0.55; // streak length (m): ~1/16 s of fall

  constructor(scene: Scene, count = 4000, seed = 1) {
    let s = seed;
    const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    this.drops = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.drops[i * 3] = (rand() * 2 - 1) * Rain.SIZE;
      this.drops[i * 3 + 1] = rand() * Rain.HEIGHT;
      this.drops[i * 3 + 2] = (rand() * 2 - 1) * Rain.SIZE;
    }
    this.pos = new Float32Array(count * 6);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    const mat = new LineBasicMaterial({ color: new Color('#c9d3dc'), transparent: true, opacity: 0.38, depthWrite: false });
    this.lines = new LineSegments(geo, mat);
    this.lines.name = 'rain';
    this.lines.frustumCulled = false;
    scene.add(this.lines);
  }

  /** Advance the fall and centre the box on the camera. */
  update(camera: Vector3, dt: number): void {
    const n = this.drops.length / 3;
    const fall = Rain.SPEED * dt;
    const W = Rain.SIZE * 2;
    for (let i = 0; i < n; i++) {
      let y = this.drops[i * 3 + 1]! - fall;
      if (y < 0) y += Rain.HEIGHT;
      this.drops[i * 3 + 1] = y;
      // wrap x, z round the camera so the box follows it
      const wrap = (v: number, c: number) => c + ((((v - c + Rain.SIZE) % W) + W) % W) - Rain.SIZE;
      const x = wrap(this.drops[i * 3]!, camera.x);
      const z = wrap(this.drops[i * 3 + 2]!, camera.z);
      this.drops[i * 3] = x;
      this.drops[i * 3 + 2] = z;
      const wy = camera.y - Rain.HEIGHT / 2 + y;
      // slanted a little by the wind
      this.pos.set([x, wy, z, x + 0.06, wy + Rain.LENGTH, z + 0.03], i * 6);
    }
    (this.lines.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
    (this.lines.material as LineBasicMaterial).dispose();
  }
}
