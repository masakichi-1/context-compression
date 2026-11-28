"""
Retarget the CC-BY 4.0 'Horse Rig' by CreativeMachine (Sketchfab; Objaverse uid bd71883bad9845389ef4ec2801004801)
onto the game's horse skeleton (Phase 10-D): a yaw/scale/translation fit on the joints, then each joint moved
onto the game's along its bones (smoothed over the surface), the back under the saddle brought to the
code-built body's height, the hooves onto the ground, weights moved to the game's bones, masks and hair
directions as the builder writes them, and a clustered distant LOD.

Usage: python3 scripts/retargetHorse.py <work dir with glb/<uid>.glb and our_bones.json> <out.npz>
Then the export step (bottom of this file) writes scripts/assets/horse_body{,_lod}.{bin,json}.
"""
import json, sys, numpy as np
sys.path.insert(0, __import__("os").path.dirname(__file__)); from glbRead import load
g, acc = load(sys.argv[1] + '/glb/bd71883bad9845389ef4ec2801004801.glb')
ours = json.load(open(sys.argv[1] + '/our_bones.json')); OB = [b[0] for b in ours['bones']]; OP = {k: np.array(v) for k, v in ours['pos'].items()}
sk = g['skins'][0]; ibm = acc(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
J = np.array([np.linalg.inv(m)[:3, 3] for m in ibm]); names = [g['nodes'][j].get('name', '') for j in sk['joints']]
def jx(key, side=None):
    for i, n in enumerate(names):
        if key in n and (side is None or n.endswith('.' + side + n[n.rfind('_'):]) or ('.' + side + '_') in n): return i
    raise KeyError(key + str(side))
# ---- 1. similarity (rotation about y, uniform scale, translation) from joint landmarks
pairs = []  # (their joint index, our bone name) — sides decided after a first rough rotation
def find(key, side, excl=None):
    c = [i for i, n in enumerate(names) if key in n and ('.' + side + '_') in n and not n.lower().startswith('ik') and (excl is None or excl not in n)]
    return c[0] if c else None
def land(side):  # their 'L'/'R' chain: (their joint index, our joint kind)
    hock = find('dstopia', side)
    if hock is None: hock = [i for i, n in enumerate(names) if 'Bones_5' in n][0]
    return [(find('ramienna', side), 'shoulder'), (find('promieniowa', side), 'elbow'), (find('nadp', side), 'knee'), (find('cinowa', side, 'nadp'), 'ffetlock'), (find('kopytoprzod', side), 'fhoof'),
            (find('piszczelowa', side), 'stifle'), (hock, 'hock'), (find('palec.001', side), 'hfetlock'), (find('palec.002', side), 'hhoof')]
LL, RR = land('L'), land('R')
# rough frame: forward = front hooves − hind hooves (xz)
fh = (J[LL[4][0]] + J[RR[4][0]]) / 2; hh = (J[LL[8][0]] + J[RR[8][0]]) / 2; f = fh - hh; f[1] = 0; f /= np.linalg.norm(f)
left = np.cross(f, [0, 1, 0])
sideOf = lambda chain: 'L' if np.dot(J[chain[0][0]] - (fh + hh) / 2, left) > 0 else 'R'
sides = {sideOf(LL): LL, sideOf(RR): RR}
print('their L chain is on our', sideOf(LL), 'side')
OURJ = {'shoulder': 'F_shoulder', 'elbow': 'F_elbow', 'knee': 'F_knee', 'ffetlock': 'F_fetlock', 'fhoof': 'F_hoof', 'stifle': 'H_stifle', 'hock': 'H_hock', 'hfetlock': 'H_fetlock', 'hhoof': 'H_hoof'}
src, dst = [], []
for s, chain in sides.items():
    for i, k in chain: src.append(J[i]); dst.append(OP[s + OURJ[k]])
src.append(J[jx('eb_15')]); dst.append(OP['head'])          # poll
src.append(J[jx('ogon.001')]); dst.append(OP['tail1'])       # root of the tail
src, dst = np.array(src), np.array(dst)
# Procrustes in 3D restricted to yaw: solve with SVD on xz, scale from all coordinates
ms, md = src.mean(0), dst.mean(0); A, B = src - ms, dst - md
H = A[:, [0, 2]].T @ B[:, [0, 2]]; U, S, Vt = np.linalg.svd(H); R2 = Vt.T @ U.T
if np.linalg.det(R2) < 0: Vt[1] *= -1; R2 = Vt.T @ U.T
R = np.array([[R2[0, 0], 0, R2[0, 1]], [0, 1, 0], [R2[1, 0], 0, R2[1, 1]]])
s = np.sum(B * (A @ R.T)) / np.sum(A * A); t = md - s * (R @ ms)
T = lambda P: (s * (P @ R.T)) + t
print('scale', round(s, 4), 'landmark rms before correction', np.sqrt(((T(src) - dst) ** 2).sum(1).mean()).round(3))
for a, b in zip(T(src), dst): print('  ', a.round(3), b.round(3))
Jt = T(J)
# ---- 2. meshes
parts = []
for mi, m in enumerate(g['meshes']):
    pr = m['primitives'][0]
    P = acc(pr['attributes']['POSITION']).astype(float); N = acc(pr['attributes']['NORMAL']).astype(float)
    JI = acc(pr['attributes']['JOINTS_0']).astype(int); W = acc(pr['attributes']['WEIGHTS_0']).astype(float)
    I = acc(pr['indices']).astype(int).ravel() if 'indices' in pr else np.arange(len(P))
    parts.append((mi, T(P), N @ R.T, JI, W / np.maximum(W.sum(1, keepdims=True), 1e-9), I))
# ---- 3. their bone → our bone, and joint corrections along each bone
def side_of_joint(i): return 'L' if Jt[i][2] > 0 else 'R'
def our_bone(n, i):
    sd = side_of_joint(i)
    table = [('ramienna', sd + 'F_shoulder'), ('biceps', sd + 'F_shoulder'), ('promieniowa', sd + 'F_elbow'), ('nadp', sd + 'F_knee'), ('kopytoprzod', sd + 'F_hoof'), ('cinowa', sd + 'F_fetlock'),
             ('opatka', 'withers'), ('udowa', sd + 'H_hip'), ('piszczelowa', sd + 'H_stifle'), ('dstopia', sd + 'H_hock'), ('Bones_5', sd + 'H_hock'), ('palec.001', sd + 'H_fetlock'), ('palec.002', sd + 'H_hoof'),
             ('zad', 'pelvis'), ('ebra', 'spine1'), ('siodlo', 'spine2'), ('szyja.001', 'neck1'), ('szyja.002', 'neck1'), ('szyja.004', 'neck2'), ('szyja.003', 'neck2'), ('eb_15', 'head'), ('ogon.001', 'tail1'), ('ogon.002', 'tail2')]
    for k, v in table:
        if k in n and not n.lower().startswith('ik'): return v
    return 'pelvis'
MAP = [OB.index(our_bone(n, i)) for i, n in enumerate(names)]
# displacement of each landmark joint after the similarity
D = np.zeros_like(Jt)
for sd, chain in sides.items():
    for i, k in chain:
        # the point of the shoulder keeps its own place (moving it drags the chest); the leg below follows the elbow
        if k != 'shoulder': D[i] = OP[sd + OURJ[k]] - Jt[i]
D[jx('eb_15')] = OP['head'] - Jt[jx('eb_15')]
# each bone: displacement interpolated from its start joint to its end joint along the bone
def child_end(n, i):
    order = {'ramienna': 'promieniowa', 'biceps': 'promieniowa', 'promieniowa': 'nadp', 'nadp': 'cinowa', 'cinowa': 'kopytoprzod', 'udowa': 'piszczelowa', 'piszczelowa': 'dstopia', 'dstopia': 'palec.001', 'Bones_5': 'palec.001', 'palec.001': 'palec.002'}
    sd = side_of_joint(i)
    for k, v in order.items():
        if k in n and not n.lower().startswith('ik'):
            cands = [j for j, m in enumerate(names) if v in m and 'nadp' not in m.replace('nadp', 'nadp' if v == 'nadp' else '') and not m.lower().startswith('ik') and side_of_joint(j) == sd]
            if v == 'cinowa': cands = [j for j in cands if 'nadp' not in names[j]]
            if v == 'dstopia': cands = cands or [j for j, m in enumerate(names) if 'Bones_5' in m and side_of_joint(j) == sd]
            return cands[0] if cands else None
    return None
NECK = {'szyja.001': (0.0, 0.35), 'szyja.002': (0.35, 0.6), 'szyja.004': (0.6, 0.85), 'szyja.003': (0.85, 1.0), 'opatka': (0.0, 0.0)}
dpoll = D[jx('eb_15')]
def disp(bi, P):
    n = names[bi]
    for k, (a, b) in NECK.items():
        if k in n: 
            if k == 'opatka':  # shoulder blade: towards the shoulder joint's correction at its lower end
                sj = [j for j, m in enumerate(names) if 'ramienna' in m and side_of_joint(j) == side_of_joint(bi)][0]
                tt = np.clip((Jt[bi][1] - P[:, 1]) / max(1e-6, Jt[bi][1] - Jt[sj][1]), 0, 1)[:, None]
                return D[sj][None] * tt
            # neck: towards the poll's correction
            nxt = Jt[jx('eb_15')]; tt = np.clip(((P - Jt[bi]) @ (nxt - Jt[bi])) / max(1e-9, np.dot(nxt - Jt[bi], nxt - Jt[bi])), 0, 1)[:, None]
            return dpoll[None] * (a + (b - a) * tt)
    if 'eb_15' in n: return np.repeat(dpoll[None], len(P), 0)
    ce = child_end(n, bi)
    if ce is None:
        if any(k in n for k in ('kopyto', 'palec.002')): return np.repeat(D[bi][None], len(P), 0)
        return np.zeros_like(P)
    a, b = Jt[bi], Jt[ce]; tt = np.clip(((P - a) @ (b - a)) / max(1e-9, np.dot(b - a, b - a)), 0, 1)[:, None]
    d0 = D[bi] if 'udowa' not in n else np.zeros(3)   # the hip itself stays: only the lower thigh follows the stifle
    return d0[None] * (1 - tt) + D[ce][None] * tt
out = dict(pos=[], nrm=[], idx=[], skin=[], wt=[])
base = 0
nose = None
for mi, P, N, JI, W, I in parts:
    dP = np.zeros_like(P)
    for bi in range(len(names)):
        w = (W * (JI == bi)).sum(1)
        if w.max() <= 0: continue
        sel = w > 0; dP[sel] += w[sel][:, None] * disp(bi, P[sel])
    # smooth the correction over the surface (neighbouring vertices with slightly different weights
    # would otherwise be pulled apart into a sawtooth)
    # vertices split at texture seams share one position: weld them for the smoothing
    _, grp = np.unique(np.round(P, 5), axis=0, return_inverse=True); grp = grp.ravel(); G = grp.max() + 1
    tri = grp[I.reshape(-1, 3)]
    dG = np.zeros((G, 3)); cntG = np.bincount(grp, minlength=G).astype(float)
    for k in range(3): dG[:, k] = np.bincount(grp, weights=dP[:, k], minlength=G) / cntG
    dP_full = dP; dP = dG; Pn = len(P); P_ = P
    nb_i = np.concatenate([tri[:, 0], tri[:, 1], tri[:, 2], tri[:, 1], tri[:, 2], tri[:, 0]])
    nb_j = np.concatenate([tri[:, 1], tri[:, 2], tri[:, 0], tri[:, 0], tri[:, 1], tri[:, 2]])
    deg = np.bincount(nb_i, minlength=G).astype(float)
    for _ in range(60):
        acc_ = np.zeros_like(dP)
        for k in range(3): acc_[:, k] = np.bincount(nb_i, weights=dP[nb_j, k], minlength=G)
        avg = acc_ / np.maximum(deg, 1)[:, None]
        dP = np.where(deg[:, None] > 0, 0.5 * dP + 0.5 * avg, dP)
    dP = dP[grp]
    Q = P + dP * (0 if __import__("os").environ.get("NODISP") else 1)
    # our bones: sum weights by mapped bone, keep the 4 largest
    acc4 = np.zeros((len(Q), len(OB)))
    for k in range(4): np.add.at(acc4, (np.arange(len(Q)), np.array(MAP)[JI[:, k]]), W[:, k])
    top = np.argsort(-acc4, 1)[:, :4]; tw = np.take_along_axis(acc4, top, 1); tw /= np.maximum(tw.sum(1, keepdims=True), 1e-9)
    out['pos'].append(Q); out['nrm'].append(N); out['idx'].append(I + base); out['skin'].append(top); out['wt'].append(tw); base += len(Q)
    out.setdefault('part', []).append(np.full(len(Q), mi))
for k in list(out): out[k] = np.concatenate(out[k])
P, PART = out['pos'], out['part']
# the back under the saddle at the code-built body's height (the saddle and the rider's seat are fitted
# to it); only lowered, faded out in front of the withers and behind the cantle
OLD_TOP = np.array([(-0.6, 1.603), (-0.46, 1.592), (-0.32, 1.584), (-0.18, 1.579), (0.0, 1.587), (0.16, 1.589), (0.3, 1.624), (0.36, 1.661), (0.42, 1.698), (0.5, 1.749)])
bins = np.arange(-0.6, 0.55, 0.02)
newtop = np.array([P[(np.abs(P[:, 0] - x) < 0.015) & (np.abs(P[:, 2]) < 0.04), 1].max() for x in bins])
drop = np.minimum(0, np.interp(bins, OLD_TOP[:, 0], OLD_TOP[:, 1]) - newtop)
fade = np.clip((bins + 0.3) / 0.2, 0, 1) * np.clip((0.5 - bins) / 0.12, 0, 1)
dy_x = np.interp(P[:, 0], bins, drop * fade)
top_x = np.interp(P[:, 0], bins, newtop)
wy = np.clip((P[:, 1] - 1.2) / np.maximum(top_x - 1.2, 1e-3), 0, 1) ** 1.5
P[:, 1] += dy_x * wy
print('back lowered by up to', round(float(-drop.min()), 3))
# the rider's knees rest behind the shoulder: the source's barrel is narrower than the game's there,
# so it is filled out a little (a smooth bump outwards on both sides of the withers, at most 6 cm)
bump = np.exp(-((P[:, 0] - 0.38) / 0.18) ** 2 - ((P[:, 1] - 1.62) / 0.13) ** 2)
rad = np.stack([np.zeros(len(P)), P[:, 1] - 1.25, P[:, 2]], 1); rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-6)
P += rad * (0.062 * bump * np.clip(np.abs(P[:, 2]) / 0.15, 0, 1))[:, None]
# hooves on the ground: lift each foot so its sole is at y = 0
for foot in ('LF_hoof', 'RF_hoof', 'LH_hoof', 'RH_hoof'):
    fi = OB.index(foot)
    w = (out['wt'] * (out['skin'] == fi)).sum(1)
    near = np.linalg.norm(P[:, [0, 2]] - OP[foot][[0, 2]], axis=1) < 0.26
    sel = near & (P[:, 1] < 0.3)
    lift = -P[sel, 1].min()
    P[sel, 1] += lift * np.clip((0.3 - P[sel, 1]) / 0.2, 0, 1)
    print(foot, 'lifted', round(float(lift), 3))
SK, WT = out['skin'], out['wt']
def wsum(names_):
    ids = [OB.index(n) for n in names_]
    return sum((WT * (SK == i)).sum(1) for i in ids)
# masks (COLOR_0): r = dark points (lower legs, tail), g = hoof horn, b = dark skin of the muzzle
hoofw = wsum(['LF_hoof', 'RF_hoof', 'LH_hoof', 'RH_hoof'])
tailw = wsum(['tail1', 'tail2'])
r = np.clip((0.62 - P[:, 1]) / 0.12, 0, 1) * (P[:, 1] < 0.7)
r = np.maximum(r, np.clip((tailw - 0.3) / 0.4, 0, 1) * (P[:, 0] < -0.75))
gm = np.clip((0.115 - P[:, 1]) / 0.02, 0, 1) * (hoofw > 0.3)
gm = np.maximum(gm, (PART == 1).astype(float))
headw = wsum(['head'])
tip = P[headw > 0.5][np.argmax(P[headw > 0.5] @ np.array([0.7, -0.7, 0]))]
dn = np.linalg.norm(P - tip, axis=1); b = np.clip((0.16 - dn) / 0.08, 0, 1) * (headw > 0.3)
out['mask'] = np.stack([np.maximum(r, gm), gm, b], 1)
print('muzzle tip', tip.round(3), 'hoof verts', int((gm > 0.5).sum()), 'points', int((r > 0.5).sum()))
# hair direction: along the dominant bone, towards its child (the body: backwards)
child = {}
for nm, par in [(b_[0], None) for b_ in ours['bones']]: pass
dirs = np.zeros_like(P); dom = SK[:, 0]
segs = {}
for i, n in enumerate(OB):
    kids = [j for j, b_ in enumerate(ours['bones']) if False]
LEGS = {'shoulder': 'elbow', 'elbow': 'knee', 'knee': 'fetlock', 'fetlock': 'hoof', 'hip': 'stifle', 'stifle': 'hock', 'hock': 'fetlock'}
for i, n in enumerate(OB):
    v = np.array([-1.0, 0, 0])
    if '_' in n and n[:2] in ('LF', 'RF', 'LH', 'RH'):
        j = n.split('_')[1]
        if j in LEGS: v = OP[n[:3] + LEGS[j]] - OP[n]
        else: v = np.array([0, -1.0, 0])
    elif n in ('neck1', 'neck2'): v = OP['head'] - OP['neck1']
    elif n == 'head': v = OP['bit'] - OP['head']
    elif n.startswith('tail'): v = np.array([-0.2, -1.0, 0])
    segs[i] = v / np.linalg.norm(v)
dirs = np.array([segs[i] for i in dom])
out['dir'] = dirs
np.savez(sys.argv[2], **out)
print('verts', len(P), 'tris', len(out['idx']) // 3, 'bbox', P.min(0).round(3), P.max(0).round(3))

# ---- distant LOD: vertices clustered on a 3.5 cm grid (same attributes, skin weights averaged)
def cluster(o, cell=0.035):
    P = o['pos']; key = np.floor(P / cell).astype(np.int64)
    _, cid, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True); cid = cid.ravel(); C = len(cnt)
    mean = lambda A: np.stack([np.bincount(cid, weights=A[:, k], minlength=C) for k in range(A.shape[1])], 1) / cnt[:, None]
    pos, nrm, mask, dr = mean(P), mean(o['nrm']), mean(o['mask']), mean(o['dir'])
    acc4 = np.zeros((C, len(OB)))
    for k in range(4): np.add.at(acc4, (cid, o['skin'][:, k]), o['wt'][:, k])
    top = np.argsort(-acc4, 1)[:, :4]; tw = np.take_along_axis(acc4, top, 1); tw /= np.maximum(tw.sum(1, keepdims=True), 1e-9)
    tri = cid[o['idx'].reshape(-1, 3)]
    tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    tri = np.unique(np.sort(tri, 1), axis=0, return_index=True)[1]; tri = cid[o['idx'].reshape(-1, 3)][(lambda t: t)(np.arange(0))] if False else None
    T = cid[o['idx'].reshape(-1, 3)]
    T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
    _, keep = np.unique(np.sort(T, 1), axis=0, return_index=True); T = T[np.sort(keep)]
    return dict(pos=pos, nrm=nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9), skin=top, wt=tw, mask=mask, dir=dr, idx=T.ravel())
lod = cluster(out)
print('lod verts', len(lod['pos']), 'tris', len(lod['idx']) // 3)
def export(o, base):
    import os
    layout, blob = [], b''
    for name, key, dt in [('position', 'pos', '<f4'), ('normal', 'nrm', '<f4'), ('skinIndex', 'skin', '<u2'), ('skinWeight', 'wt', '<f4'), ('color', 'mask', '<f4'), ('_hair', 'dir', '<f4'), ('index', 'idx', '<u4')]:
        a = np.ascontiguousarray(o[key].astype(dt)); layout.append(dict(name=name, offset=len(blob), dtype=str(a.dtype), shape=list(a.shape))); blob += a.tobytes()
    open(base + '.bin', 'wb').write(blob)
    json.dump(dict(source='"Horse Rig" by CreativeMachine (Sketchfab, via Objaverse uid bd71883bad9845389ef4ec2801004801), CC BY 4.0; retargeted to the game skeleton by scripts/retargetHorse.py', verts=len(o['pos']), tris=len(o['idx']) // 3, layout=layout), open(base + '.json', 'w'), indent=1)
if len(sys.argv) > 3:
    export(out, sys.argv[3] + '/horse_body'); export(lod, sys.argv[3] + '/horse_body_lod')
