#!/usr/bin/env python3
"""
Draws the fitted plan of a venue's A courses (and the 1000 m straight) from a dump of
course-plane points (rail line and outer edge), for checking the layouts by eye.
Usage: python3 scripts/planPlot.py <plan.json> <venue> <right-handed: 0|1> <out.png>
"""
import json, sys
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1]))
venue, rot, out = sys.argv[2], int(sys.argv[3]), sys.argv[4]
ids = [k for k in d if k.startswith(venue + '-') and (k.endswith('-A') or k[-2] != '-')]
tr = (lambda p: (p[0], p[1])) if rot == 0 else (lambda p: (-p[0], -p[1]))
allp = [tr(p) for k in ids for p in d[k]['pts'] + d[k]['edge']]
x0, x1 = min(p[0] for p in allp), max(p[0] for p in allp)
y0, y1 = min(p[1] for p in allp), max(p[1] for p in allp)
W = 900; s = (W - 60) / (x1 - x0); H = int((y1 - y0) * s + 90)
im = Image.new('RGB', (W, H), 'white'); dr = ImageDraw.Draw(im)
cols = [(30, 140, 40), (200, 120, 20), (40, 90, 200), (200, 30, 30)]
P = lambda p: ((tr(p)[0] - x0) * s + 30, H - ((tr(p)[1] - y0) * s + 30))
for i, k in enumerate(ids):
    c = cols[i % len(cols)]
    dr.line([P(p) for p in d[k]['pts']], fill=c, width=2)
    dr.line([P(p) for p in d[k]['edge']], fill=tuple(int(v * 0.4 + 153) for v in c), width=1)
    f = P((d[k]['finish']['x'], d[k]['finish']['y']))
    dr.ellipse([f[0] - 4, f[1] - 4, f[0] + 4, f[1] + 4], fill=c)
    dr.text((10, 8 + 14 * i), k + ' (rail / outer edge)', fill=c)
im.save(out)
