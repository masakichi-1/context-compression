#!/usr/bin/env python3
"""Phase 10-D: turns the venue images of the user's batch04 set into the textures the game loads.

usage: python3 scripts/buildVenueAssets.py [/path/to/g1-jockey-assets/batch04] [out dir = public/assets/venue]

The source images are AI-generated images the user made and supplied for this project (batch04, see
docs/ASSETS.md); nothing here is downloaded. What is made:
  turf_a/b/c.jpg  seamless turf tiles (SRF-001, -003, -002)        ground.jpg   lawn tile (SRF-011)
  dirt_a/b.jpg    seamless sand / earth tiles (SRF-006, -007)      rake.jpg     raked-sand lines (SRF-009)
  turf_n.jpg, dirt_n.jpg   normal maps made from the luminance of the tiles
  facade_floor.jpg, facade_glass.jpg   one floor of the stand's front, and a glazed floor (VNU-007)
  roof_top.jpg    the top of the roof (made here)   roof_truss.jpg  the underside of a stand roof (VNU-006)          concrete.jpg   a concrete wall (made here: fbm noise, joints, streaks)
  crowd_seated.webp   four rows of seated spectators, background removed (CRD-002)
  crowd_standing.webp three standing spectators, background removed (CRD-005, -006, -007)
Not used: CRD-001 (a dense crowd, kept for a far-LOD that the cards made unnecessary), SRF-004 and SRF-008 (animal paw prints in the ground: wrong for a racecourse), SRF-005, SRF-010,
SRF-TRACK-TRANS-01 (kept for a later edge treatment), CRD-003, CRD-008 (non-flat background), VNU-002..004
(whole-building renders, no repeating part), the rest of VNU (modelled in code from their shapes).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else '/home/user/g1-jockey-assets/batch04')
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else 'public/assets/venue')
OUT.mkdir(parents=True, exist_ok=True)


def load(rel):
    return Image.open(SRC / rel).convert('RGB')


def seamless(img: Image.Image) -> Image.Image:
    """Makes a tile repeat without a seam: the image blended with itself shifted by half, weighted so
    the shifted copy covers the original's edges (the usual offset blend)."""
    a = np.asarray(img).astype(np.float32)
    h, w, _ = a.shape
    b = np.roll(np.roll(a, h // 2, 0), w // 2, 1)
    y = np.abs(np.linspace(-1, 1, h))[:, None]
    x = np.abs(np.linspace(-1, 1, w))[None, :]
    wgt = np.clip(1 - (np.maximum(x, y) ** 2), 0, 1)[:, :, None]  # 1 in the middle, 0 at the borders
    # keep the contrast: renormalise to the original's mean and std
    out = a * wgt + b * (1 - wgt)
    out = (out - out.mean((0, 1))) / (out.std((0, 1)) + 1e-6) * a.std((0, 1)) + a.mean((0, 1))
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def center(img: Image.Image, size: int) -> Image.Image:
    w, h = img.size
    s = min(w, h)
    return img.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((size, size), Image.LANCZOS)


def normal_from(img: Image.Image, strength: float) -> Image.Image:
    g = np.asarray(img.convert('L')).astype(np.float32) / 255.0
    g = np.asarray(Image.fromarray((g * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32) / 255.0
    dx = (np.roll(g, -1, 1) - np.roll(g, 1, 1)) * strength
    dy = (np.roll(g, -1, 0) - np.roll(g, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(g)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))


def save_jpg(img, name, q=80):
    img.save(OUT / name, quality=q, optimize=True)
    print(name, img.size, (OUT / name).stat().st_size // 1024, 'KB')


# ---------------------------------------------------------------- surfaces
turf = {}
for name, src in [('turf_a', 'surface/SRF-001_raw.png'), ('turf_b', 'surface/SRF-003_raw.png'), ('turf_c', 'surface/SRF-002_raw.png')]:
    turf[name] = seamless(center(load(src), 1024))
    save_jpg(turf[name], name + '.jpg')
save_jpg(normal_from(turf['turf_a'], 3.0), 'turf_n.jpg', 82)
save_jpg(seamless(center(load('surface/SRF-011_raw.png'), 768)), 'ground.jpg')

dirt_b = seamless(center(load('surface/SRF-007_raw.png'), 1024))
save_jpg(seamless(center(load('surface/SRF-006_raw.png'), 1024)), 'dirt_a.jpg')
save_jpg(dirt_b, 'dirt_b.jpg')
save_jpg(normal_from(dirt_b, 4.0), 'dirt_n.jpg', 82)
# raked lines run along the image's x axis; one grayscale channel is enough
rake = seamless(center(load('surface/SRF-009_raw.png'), 1024)).convert('L')
rake.save(OUT / 'rake.jpg', quality=84)
print('rake.jpg', (OUT / 'rake.jpg').stat().st_size // 1024, 'KB')

# ---------------------------------------------------------------- the stand (VNU-007 front view, 2112x1168)
v7 = load('venue/VNU-007_raw.png')
# one floor of the front: glass and the seat balcony in front of it, three bays wide
floor = v7.crop((1000, 612, 1892, 792))
floor = floor.resize((1024, int(1024 * floor.height / floor.width)), Image.LANCZOS)
save_jpg(floor, 'facade_floor.jpg')
glass = v7.crop((1000, 226, 1892, 400))
glass = glass.resize((1024, int(1024 * glass.height / glass.width)), Image.LANCZOS)
save_jpg(glass, 'facade_glass.jpg')

# the underside of the roof (VNU-006), a repeating steel truss
roof = seamless(center(load('venue/VNU-006_raw.png'), 1024))
save_jpg(roof, 'roof_truss.jpg')
# concrete: made here, not cut from an image (the crops of the stand's concrete carried stair rails and made diagonal lattices);
# 4.5 m of wall at 512 px: fine grain, large soft stains, joints between panels 1.5 m wide, a few streaks
rng = np.random.default_rng(7)
def fbm(n, octaves):
    out = np.zeros((n, n), np.float32)
    for o in range(octaves):
        k = 4 * 2 ** o
        g = rng.random((k, k)).astype(np.float32)
        up = np.asarray(Image.fromarray((g * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)).astype(np.float32) / 255
        out += up / 2 ** o
    return out / sum(1 / 2 ** o for o in range(octaves))
n = 512
base = 0.62 + 0.10 * (fbm(n, 5) - 0.5) + 0.05 * (rng.random((n, n)).astype(np.float32) - 0.5)
yy, xx = np.mgrid[0:n, 0:n]
joint = ((xx % (n // 3) < 2) | (yy % (n // 3) < 2)).astype(np.float32)
streak = 0.03 * (fbm(n, 3) - 0.5) * np.linspace(0.4, 1.0, n)[:, None]
img = np.clip(base - 0.12 * joint + streak, 0, 1)
conc = Image.fromarray((np.stack([img, img * 0.99, img * 0.97], -1) * 255).astype(np.uint8))
save_jpg(conc, 'concrete.jpg', 84)


# the top of the roof: standing-seam sheet metal, 6 m in 512 px (seams every 1.2 m, a little grain and weathering); made here
rr = np.random.default_rng(11)
ry, rx = np.mgrid[0:512, 0:512]
top = 0.80 + 0.04 * (fbm(512, 4) - 0.5) + 0.02 * (rr.random((512, 512)).astype(np.float32) - 0.5)
seam = ((rx % 102) < 3).astype(np.float32)
top = np.clip(top - 0.16 * seam + 0.05 * (((rx % 102) > 3) & ((rx % 102) < 6)) + 0.03 * ((ry % 256) < 2), 0, 1)
save_jpg(Image.fromarray((np.stack([top, top, top * 1.01], -1).clip(0, 1) * 255).astype(np.uint8)), 'roof_top.jpg', 84)

# ---------------------------------------------------------------- spectators
def key_out(img: Image.Image, tol_lo=26.0, tol_hi=58.0, bg_color=None) -> Image.Image:
    """Removes a flat background: pixels near the border colour go transparent, with a soft edge; only
    background connected to the image border is removed (a white shirt on a white wall would not be)."""
    a = np.asarray(img).astype(np.float32)
    h, w, _ = a.shape
    border = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
    bg = np.median(border, 0) if bg_color is None else np.array(bg_color, np.float32)
    d = np.abs(a - bg).sum(2)
    alpha = np.clip((d - tol_lo) / (tol_hi - tol_lo), 0, 1)
    # connected-to-border background only (flood fill on the "background" mask)
    bgmask = d < tol_hi
    seen = np.zeros((h, w), bool)
    stack = [(y, x) for y in (0, h - 1) for x in range(w)] + [(y, x) for x in (0, w - 1) for y in range(h)]
    from collections import deque

    q = deque(p for p in stack if bgmask[p])
    for p in q:
        seen[p] = True
    while q:
        y, x = q.popleft()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx] and bgmask[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    out_alpha = np.where(seen, alpha, 1.0)
    # a one pixel erosion of the edge against halos
    im = Image.fromarray((out_alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    alpha_u8 = np.asarray(im)
    # under the transparent pixels the colour is the mean of the opaque ones, not black: mip-mapping and
    # filtering then never darken the edges of the people (black RGB in a transparent area bleeds in)
    solid = alpha_u8 > 128
    mean = a[solid].mean(0) if solid.any() else bg
    rgb = np.where(solid[..., None], a, a * 0 + mean).astype(np.uint8)
    # a few pixels of the real colours past the edge too
    rgba = np.dstack([rgb, alpha_u8])
    return Image.fromarray(rgba, 'RGBA')


# four rows of six seated people (CRD-002): one strip per row, the row behind showing above it
c2 = key_out(load('crowd/CRD-002_raw.png'), 20, 46, (127, 127, 127))  # the whole picture at once, so the border colour is the background's
top, bot = 61, 1239
band = (bot - top) / 4
strips = []
for i in range(4):
    y0 = int(top + band * i - 26)
    y1 = int(top + band * i + band + 6)
    strips.append(c2.crop((46, max(0, y0), 1874, min(c2.height, y1))))
W = 768
tiles = [s.resize((W, int(W * s.height / s.width)), Image.LANCZOS) for s in strips]
H = max(t.height for t in tiles)
atlas = Image.new('RGBA', (W, H * 4), (0, 0, 0, 0))
for i, t in enumerate(tiles):
    atlas.paste(t, (0, i * H))
atlas.save(OUT / 'crowd_seated.webp', quality=82, method=6)
print('crowd_seated.webp', atlas.size, (OUT / 'crowd_seated.webp').stat().st_size // 1024, 'KB (4 rows of', H, 'px)')

# three standing spectators (white background)
people = []
for f in ['crowd/CRD-005_raw.png', 'crowd/CRD-006_raw.png', 'crowd/CRD-007_raw.png']:
    im = key_out(load(f), 18, 50)
    bbox = im.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox()
    im = im.crop(bbox)
    people.append(im.resize((int(560 * im.width / im.height), 560), Image.LANCZOS))
AW = sum(p.width for p in people) + 8 * (len(people) + 1)
at2 = Image.new('RGBA', (AW, 576), (0, 0, 0, 0))
x = 8
cells = []
for p in people:
    at2.paste(p, (x, 8))
    cells.append((x, p.width))
    x += p.width + 8
at2.save(OUT / 'crowd_standing.webp', quality=82, method=6)
print('crowd_standing.webp', at2.size, (OUT / 'crowd_standing.webp').stat().st_size // 1024, 'KB cells', cells)
