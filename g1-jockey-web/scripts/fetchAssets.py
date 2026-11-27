#!/usr/bin/env python3
"""
Downloads the CC0 textures and sky used by the game from Poly Haven (https://polyhaven.com,
licence CC0 1.0: commercial use, modification and redistribution allowed, no credit required),
resizes/recompresses them for the web and writes public/assets/textures|env plus a record of
where every file came from (public/assets/SOURCES.json).

Usage: python3 scripts/fetchAssets.py
"""
import io
import json
import os
import urllib.request

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets')
API = 'https://api.polyhaven.com'

# (asset id, map type, resolution to download, output file, output size, jpeg quality)
TEXTURES = [
    ('leafy_grass', 'Diffuse', '2k', 'textures/turf_detail.jpg', 1024, 84),
    ('leafy_grass', 'nor_gl', '2k', 'textures/turf_normal.jpg', 1024, 88),
    ('grass_ground', 'Diffuse', '1k', 'textures/ground_grass.jpg', 512, 82),
    ('dirt', 'Diffuse', '2k', 'textures/dirt.jpg', 1024, 84),
    ('dirt', 'nor_gl', '2k', 'textures/dirt_normal.jpg', 1024, 88),
    ('brown_leather', 'Diffuse', '2k', 'textures/leather.jpg', 512, 84),
    ('brown_leather', 'nor_gl', '2k', 'textures/leather_normal.jpg', 512, 88),
    ('crepe_satin', 'nor_gl', '1k', 'textures/satin_normal.jpg', 512, 88),
]
SKY = 'kloofendal_48d_partly_cloudy_puresky'


HEADERS = {'User-Agent': 'asset-fetch/1.0'}


def get_json(path):
    with urllib.request.urlopen(urllib.request.Request(f'{API}{path}', headers=HEADERS)) as r:
        return json.load(r)


def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS)) as r:
        return r.read()


def read_hdr(data):
    """Minimal Radiance RGBE (.hdr) decoder (new-style RLE scanlines)."""
    f = io.BytesIO(data)
    while True:
        line = f.readline().strip()
        if line.startswith(b'-Y'):
            _, h, _, w = line.split()
            h, w = int(h), int(w)
            break
    out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        head = f.read(4)
        assert head[0] == 2 and head[1] == 2, 'only RLE scanlines supported'
        for c in range(4):
            x = 0
            while x < w:
                n = f.read(1)[0]
                if n > 128:
                    n -= 128
                    out[y, x:x + n, c] = f.read(1)[0]
                else:
                    out[y, x:x + n, c] = np.frombuffer(f.read(n), np.uint8)
                x += n
    e = out[..., 3].astype(np.float32)
    scale = np.where(e > 0, np.ldexp(1.0, (e - 136).astype(np.int32)), 0)
    return out[..., :3].astype(np.float32) * scale[..., None]


def main():
    sources = {}
    for asset, kind, res, out, size, q in TEXTURES:
        files = get_json(f'/files/{asset}')
        url = files[kind][res]['jpg']['url'] if 'jpg' in files[kind][res] else files[kind][res]['png']['url']
        img = Image.open(io.BytesIO(fetch(url))).convert('RGB').resize((size, size), Image.LANCZOS)
        path = os.path.join(ROOT, out)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        img.save(path, quality=q, optimize=True)
        info = get_json(f'/info/{asset}')
        sources[out] = {'asset': asset, 'map': kind, 'url': f'https://polyhaven.com/a/{asset}', 'download': url, 'authors': list(info.get('authors', {}).keys()), 'licence': 'CC0 1.0'}
        print('wrote', out, os.path.getsize(path) // 1024, 'KB')

    files = get_json(f'/files/{SKY}')['hdri']
    info = get_json(f'/info/{SKY}')
    env_dir = os.path.join(ROOT, 'env')
    os.makedirs(env_dir, exist_ok=True)
    # lighting: the 1k HDR as is
    small = fetch(files['1k']['hdr']['url'])
    with open(os.path.join(env_dir, 'sky_1k.hdr'), 'wb') as fh:
        fh.write(small)
    # background: the 4k HDR tone-mapped to an sRGB JPEG (the sky only; below the horizon is hidden by the scenery)
    rgb = read_hdr(fetch(files['4k']['hdr']['url']))
    exposure = 0.55
    x = rgb * exposure
    a, b, c, d, e2 = 2.51, 0.03, 2.43, 0.59, 0.14  # ACES filmic approximation
    t = np.clip((x * (a * x + b)) / (x * (c * x + d) + e2), 0, 1)
    srgb = np.where(t <= 0.0031308, 12.92 * t, 1.055 * np.power(t, 1 / 2.4) - 0.055)
    img = Image.fromarray((np.clip(srgb, 0, 1) * 255).astype(np.uint8)).resize((4096, 2048), Image.LANCZOS)
    img.save(os.path.join(env_dir, 'sky_4k.jpg'), quality=82, optimize=True)
    for out, url in [('env/sky_1k.hdr', files['1k']['hdr']['url']), ('env/sky_4k.jpg', files['4k']['hdr']['url'])]:
        sources[out] = {'asset': SKY, 'map': 'hdri', 'url': f'https://polyhaven.com/a/{SKY}', 'download': url, 'authors': list(info.get('authors', {}).keys()), 'licence': 'CC0 1.0'}
    print('wrote env/sky_1k.hdr, env/sky_4k.jpg')
    with open(os.path.join(ROOT, 'SOURCES.json'), 'w') as fh:
        json.dump(sources, fh, indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main()
