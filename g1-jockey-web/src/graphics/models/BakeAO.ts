import type { BufferGeometry } from 'three';

/**
 * Ambient occlusion baked per vertex (Phase 8-4, build time): how much of the sky a point on the
 * surface sees, so creases (where the legs meet the body, under the belly and jaw, between the
 * hindquarters) are darker. No dependencies: the mesh is voxelised (surface cells by sampling
 * the triangles, then everything the outside cannot reach is solid), and from each vertex rays
 * are marched through the grid over the hemisphere of its normal.
 *
 * Returns a 0..1 value per vertex (1 = fully open).
 */
export function bakeAO(geo: BufferGeometry, opts: { cell?: number; rays?: number; reach?: number } = {}): Float32Array {
  const cell = opts.cell ?? 0.02;
  const rays = opts.rays ?? 24;
  const reach = opts.reach ?? 0.35;
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const idx = geo.getIndex()!;
  // grid bounds
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    x0 = Math.min(x0, pos.getX(i)); y0 = Math.min(y0, pos.getY(i)); z0 = Math.min(z0, pos.getZ(i));
    x1 = Math.max(x1, pos.getX(i)); y1 = Math.max(y1, pos.getY(i)); z1 = Math.max(z1, pos.getZ(i));
  }
  const pad = 3 * cell;
  x0 -= pad; y0 -= pad; z0 -= pad; x1 += pad; y1 += pad; z1 += pad;
  const nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell), nz = Math.ceil((z1 - z0) / cell);
  const grid = new Uint8Array(nx * ny * nz); // 0 unknown, 1 surface, 2 outside
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const cellOf = (x: number, y: number, z: number) => [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell), Math.floor((z - z0) / cell)] as const;
  // surface: sample each triangle finely enough to touch every cell it crosses
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
    const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b);
    const cx = pos.getX(c), cy = pos.getY(c), cz = pos.getZ(c);
    const len = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz));
    const n = Math.max(1, Math.ceil(len / (cell * 0.5)));
    for (let u = 0; u <= n; u++) {
      for (let v = 0; v <= n - u; v++) {
        const w = n - u - v;
        const [i, j, k] = cellOf((ax * u + bx * v + cx * w) / n, (ay * u + by * v + cy * w) / n, (az * u + bz * v + cz * w) / n);
        grid[at(i, j, k)] = 1;
      }
    }
  }
  // flood the outside from the grid corner; whatever stays 0 is inside the horse
  const stack: number[] = [at(0, 0, 0)];
  grid[at(0, 0, 0)] = 2;
  while (stack.length) {
    const id = stack.pop()!;
    const i = id % nx, j = Math.floor(id / nx) % ny, k = Math.floor(id / (nx * ny));
    for (const [di, dj, dk] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const a = i + di, b = j + dj, c = k + dk;
      if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
      const q = at(a, b, c);
      if (grid[q] === 0) {
        grid[q] = 2;
        stack.push(q);
      }
    }
  }
  const solid = (x: number, y: number, z: number) => {
    const [i, j, k] = cellOf(x, y, z);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return false;
    return grid[at(i, j, k)] !== 2;
  };
  // hemisphere directions (Fibonacci sphere), cosine weighted by the normal
  const dirs: [number, number, number][] = [];
  const N = rays * 2;
  for (let i = 0; i < N; i++) {
    const yy = 1 - ((i + 0.5) / N) * 2;
    const r = Math.sqrt(1 - yy * yy);
    const th = i * 2.399963229728653;
    dirs.push([Math.cos(th) * r, yy, Math.sin(th) * r]);
  }
  const ground = 0; // the ground occludes too (rays going below y = 0)
  const out = new Float32Array(pos.count);
  const step = cell * 0.8;
  for (let v = 0; v < pos.count; v++) {
    const px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v);
    const ux = nrm.getX(v), uy = nrm.getY(v), uz = nrm.getZ(v);
    let open = 0;
    let total = 0;
    for (const [dx, dy, dz] of dirs) {
      const cos = dx * ux + dy * uy + dz * uz;
      if (cos <= 0.05) continue;
      total += cos;
      let hit = false;
      // start a little off the surface so the vertex's own cell does not count
      for (let s = 2.5 * cell; s < reach; s += step) {
        const x = px + dx * s, y = py + dy * s, z = pz + dz * s;
        if (y < ground || solid(x, y, z)) {
          hit = true;
          break;
        }
      }
      if (!hit) open += cos;
    }
    out[v] = total > 0 ? open / total : 1;
  }
  return out;
}
