#!/usr/bin/env python3
"""
Reads the elevation profile of each JRA course from the official 高低断面図 (course pages,
https://www.jra.go.jp/facilities/race/<venue>/course/) into numbers: ESTIMATED data.

Method: the green fill under the profile line spans the whole plot, from the goal (0 m) to one
lap. For every pixel column the top of the fill is the profile. Distance: the fill's left/right
edges are 0 m and the lap distance (goal at the left on right-handed courses, at the right on
left-handed ones, as the figures are drawn). Height: scaled so that max - min equals the
official 高低差 (so the figure's axis labels are not needed); the goal is height 0.
Error: about one pixel of the figure, i.e. ±0.05–0.1 m in height and ±4 m in distance.

The figures are JRA's work and are not stored in the repository; pass the folder they were
downloaded to. Writes public/data/racecourses/profiles.json and overlay images for checking.

Usage: python3 scripts/digitizeProfiles.py <downloaded figures dir> [overlay out dir]
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

OFFICIAL = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'racecourses', 'jra-official.json')))['venues']

# figure file → (venue, course key, lap, official elevation difference or None)
def figures():
    v = OFFICIAL
    out = []
    def add(venue, file, key, lap, elev):
        out.append((venue, file, key, lap, elev))
    add('tokyo', 'pic_course_turf.gif', 'turf', v['tokyo']['turf']['courses']['A']['lap'], v['tokyo']['turf']['elevation'])
    add('tokyo', 'pic_course_durt.gif', 'dirt', v['tokyo']['dirt']['lap'], v['tokyo']['dirt']['elevation'])
    n = v['nakayama']
    add('nakayama', 'pic_course_turf.gif', 'turf_inner', n['turf']['courses']['A']['inner']['lap'], n['turf']['elevation'])
    add('nakayama', 'pic_course_turf2.gif', 'turf_outer', n['turf']['courses']['A']['outer']['lap'], n['turf']['elevation'])
    add('nakayama', 'pic_course_durt.gif', 'dirt', n['dirt']['lap'], n['dirt']['elevation'])
    k = v['kyoto']
    add('kyoto', 'pic_course_shiba_in.gif', 'turf_inner', k['turf']['courses']['A']['inner']['lap'], k['turf']['elevation']['inner'])
    add('kyoto', 'pic_course_shiba_out.gif', 'turf_outer', k['turf']['courses']['A']['outer']['lap'], k['turf']['elevation']['outer'])
    add('kyoto', 'pic_course_durt.gif', 'dirt', k['dirt']['lap'], k['dirt']['elevation'])
    h = v['hanshin']
    add('hanshin', 'pic_course_turf.gif', 'turf_inner', h['turf']['courses']['A']['inner']['lap'], h['turf']['courses']['A']['inner']['elevation'])
    add('hanshin', 'pic_course_turf2.gif', 'turf_outer', h['turf']['courses']['A']['outer']['lap'], h['turf']['courses']['A']['outer']['elevation'])
    add('hanshin', 'pic_course_durt.gif', 'dirt', h['dirt']['lap'], h['dirt']['elevation'])
    c = v['chukyo']
    add('chukyo', 'pic_course_shiba.gif', 'turf', c['turf']['courses']['A']['lap'], c['turf']['elevation'])
    add('chukyo', 'pic_course_durt.gif', 'dirt', c['dirt']['lap'], c['dirt']['elevation'])
    g = v['niigata']
    add('niigata', 'pic_course_shiba_in.gif', 'turf_inner', g['turf']['courses']['A']['inner']['lap'], g['turf']['elevation']['inner'])
    add('niigata', 'pic_course_shiba_out.gif', 'turf_outer', g['turf']['courses']['A']['outer']['lap'], g['turf']['elevation']['outer'])
    add('niigata', 'pic_course_shiba_straight.gif', 'turf_straight', 1000, None)
    add('niigata', 'pic_course_durt.gif', 'dirt', g['dirt']['lap'], g['dirt']['elevation'])
    for venue in ['sapporo', 'hakodate', 'fukushima', 'kokura']:
        t = v[venue]['turf']
        add(venue, 'pic_course_shiba.gif', 'turf', t['courses']['A']['lap'], t['elevation'])
        add(venue, 'pic_course_durt.gif', 'dirt', v[venue]['dirt']['lap'], v[venue]['dirt']['elevation'])
    return out


def profile(path):
    im = np.array(Image.open(path).convert('RGB')).astype(int)
    # the fill is the most common saturated colour of the figure (green for turf, brown for dirt)
    sat = im.max(2) - im.min(2)
    # (the sky above the profile is a pale blue: never the fill)
    bluish = (im[:, :, 2] > im[:, :, 0]) & (im[:, :, 2] >= im[:, :, 1])
    cand = im[(sat > 40) & ~bluish]
    keys, counts = np.unique((cand // 8).reshape(-1, 3), axis=0, return_counts=True)
    fill = keys[counts.argmax()] * 8 + 4
    green = np.abs(im - fill).sum(2) < 60
    cols = np.where(green.sum(0) > 3)[0]
    c0, c1 = int(cols.min()), int(cols.max())
    tops = []
    for x in range(c0, c1 + 1):
        ys = np.where(green[:, x])[0]
        tops.append(int(ys.min()) if len(ys) else None)
    # a 5-column median removes the thin markers drawn over the profile
    med = []
    for i in range(len(tops)):
        win = [t for t in tops[max(0, i - 2): i + 3] if t is not None]
        med.append(int(np.median(win)) if win else None)
    return im, c0, c1, med


def main():
    src = sys.argv[1]
    over_dir = sys.argv[2] if len(sys.argv) > 2 else None
    result = {}
    px_per_m = {}
    for venue, file, key, lap, elev in figures():
        path = os.path.join(src, venue, file)
        if not os.path.exists(path):
            print('missing', path)
            continue
        im, c0, c1, tops = profile(path)
        left_handed = OFFICIAL[venue]['direction'] == 'left'
        valid = [t for t in tops if t is not None]
        span_px = max(valid) - min(valid)
        if elev is not None:
            scale = elev / span_px  # m per pixel
            px_per_m[venue] = 1 / scale
        else:
            scale = 1 / px_per_m[venue]
        pts = []
        for i, t in enumerate(tops):
            if t is None:
                continue
            frac = i / (c1 - c0)
            # distance before the goal along the course
            d = lap * (1 - frac) if left_handed else lap * frac
            pts.append((d, -t * scale))
        pts.sort()
        goal_h = pts[0][1]
        step = 10.0
        samples = []
        j = 0
        dd = 0.0
        while dd <= lap + 1e-6:
            while j < len(pts) - 2 and pts[j + 1][0] < dd:
                j += 1
            (d0, h0), (d1, h1) = pts[j], pts[j + 1]
            hh = h0 + (h1 - h0) * ((dd - d0) / (d1 - d0) if d1 > d0 else 0)
            samples.append([round(dd, 1), round(hh - goal_h, 2)])
            dd += step
        hs = [s[1] for s in samples]
        result.setdefault(venue, {})[key] = {
            'lap': lap,
            'source': f'https://www.jra.go.jp/facilities/race/{venue}/course/img/{file} (公式の高低断面図)',
            'estimated': True,
            'method': 'digitised from the official figure; height scaled to the official 高低差' if elev is not None else 'digitised from the official figure; height scale from the same venue\'s other figure (no official 高低差 for this course)',
            'officialElevation': elev,
            'measuredRange': round(max(hs) - min(hs), 2),
            'distanceBeforeGoal_height': samples,
        }
        print(f'{venue:10s} {key:14s} lap {lap:7.1f}  range {max(hs) - min(hs):.2f} m (official {elev})  {len(samples)} pts')
        if over_dir:
            os.makedirs(over_dir, exist_ok=True)
            img = Image.open(path).convert('RGB')
            dr = ImageDraw.Draw(img)
            xy = [(c0 + i, t) for i, t in enumerate(tops) if t is not None]
            dr.line(xy, fill=(255, 0, 0), width=1)
            img.save(os.path.join(over_dir, f'{venue}-{key}.png'))
    out = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'racecourses', 'profiles.json')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump({'note': 'ESTIMATED elevation profiles digitised from the official JRA figures; see scripts/digitizeProfiles.py', 'retrieved': '2026-11-27', 'venues': result}, open(out, 'w'), ensure_ascii=False)
    print('wrote', out)


if __name__ == '__main__':
    main()
