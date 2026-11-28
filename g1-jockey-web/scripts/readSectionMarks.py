#!/usr/bin/env python3
"""
Reads the section marks (直線・1コーナー・…) under each official JRA 高低断面図 (course pages,
https://www.jra.go.jp/facilities/race/<venue>/course/): ESTIMATED data for the venue layouts
(public/data/racecourses/<venue>.json, `sections[].from`).

Below the profile there is a row of arrows with small tick marks where one section ends and the
next begins. The outermost ticks are the goal (0 m) and one lap; the others are converted to
metres before the goal (goal at the right on left-handed courses, at the left on right-handed
ones, as the figures are drawn). Error: about one pixel, i.e. ±4 m. The home straight read
this way agrees with the official 直線 within 0–8 m (checked for every figure).

The marks are JRA's nominal zones; the layouts treat them as starting values (see VenueLayout).
The figures are JRA's work and are not stored in the repository.

Usage: python3 scripts/readSectionMarks.py <figure> <lap m> <left|right> [first row to search]
"""
import sys, numpy as np
from PIL import Image
path, lap, left = sys.argv[1], float(sys.argv[2]), sys.argv[3] == 'left'
im = np.array(Image.open(path).convert('RGB')).astype(int)
H, W, _ = im.shape
sat = im.max(2) - im.min(2)
bluish = (im[:, :, 2] > im[:, :, 0]) & (im[:, :, 2] >= im[:, :, 1])
cand = im[(sat > 40) & ~bluish]
keys, counts = np.unique((cand // 8).reshape(-1, 3), axis=0, return_counts=True)
fill = keys[counts.argmax()] * 8 + 4
g = np.abs(im - fill).sum(2) < 60
cols = np.where(g.sum(0) > 3)[0]
c0, c1 = cols.min(), cols.max()
rows = np.where(g.sum(1) > 3)[0]
bottom = rows.max()
dark = im.sum(2) < 600
# find the arrow row: below the plot, a row with many dark pixels spanning the plot width
best = None
# the arrow row: the first long dark row below the plot (start below the axis labels when the
# fill's own bottom edge is dark)
for y in range(bottom + 5 if len(sys.argv) < 5 else int(sys.argv[4]), H):
    n = dark[y, c0:c1 + 1].sum()
    if n > 0.6 * (c1 - c0) and best is None:
        best = y
print('plot cols', c0, c1, 'bottom', bottom, 'arrow row', best)
y = best
# ticks: columns where dark extends >=2 px above and below the arrow row
ticks = [x for x in range(c0 - 3, c1 + 4) if dark[y - 4:y - 1, x].sum() + dark[y + 2:y + 4, x].sum() >= 4]
# merge
merged = []
for x in ticks:
    if merged and x - merged[-1][-1] <= 1: merged[-1].append(x)
    else: merged.append([x])
xs = [sum(m) / len(m) for m in merged]
a0, a1 = xs[0], xs[-1]
print('ends', a0, a1)
for x in xs:
    frac = (x - a0) / (a1 - a0)
    d = lap * (1 - frac) if left else lap * frac
    print(f'x={x:6.1f}  before goal {d:7.1f} m')
