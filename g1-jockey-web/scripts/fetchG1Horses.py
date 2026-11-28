#!/usr/bin/env python3
"""
Historical horses (Phase 10-C): the winners of every JRA GI (flat) and J・GI (jumps) race from
2000 to 2026, with the facts the game needs to bring them into its world: name, sex, year of
birth, coat colour, sire and dam, and the GI races they won (year, race, date, venue, surface,
distance). No finishing orders, owners or breeders are kept.

Source: JRA's own pages — the yearly GI lists (https://www.jra.go.jp/datafile/seiseki/replay/<year>/g1.html),
each race's list of past winners (/datafile/seiseki/g1/<code>/index.html) and the result page of
each running (/datafile/seiseki/g1/<code>/result/<code><year>.html), fetched politely (one page
every 1.2 s) and cached outside the repository.

Ages: JRA counted ages the old way (数え年) until 2000 and as completed years from 2001, so the
year of birth is year − age + 1 for a 2000 race and year − age afterwards.

Usage: python3 scripts/fetchG1Horses.py <cache dir> <out.json>
"""
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request

BASE = 'https://www.jra.go.jp'
UA = 'Mozilla/5.0 (compatible; data-collection for a game; low rate)'
VENUES = {'東京': 'tokyo', '中山': 'nakayama', '京都': 'kyoto', '阪神': 'hanshin', '中京': 'chukyo', '新潟': 'niigata',
          '福島': 'fukushima', '小倉': 'kokura', '札幌': 'sapporo', '函館': 'hakodate'}
SEX = {'牡': 'colt', '牝': 'filly', 'せん': 'gelding', 'セ': 'gelding'}


def get(cache, path):
    fn = os.path.join(cache, re.sub(r'[^A-Za-z0-9_.-]', '_', path.strip('/')))
    if os.path.exists(fn):
        return open(fn, 'rb').read().decode('shift_jis', errors='replace')
    req = urllib.request.Request(BASE + path, headers={'User-Agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            b = r.read()
    except Exception as e:  # noqa: BLE001 - report and go on
        print('  fetch failed', path, e)
        return None
    finally:
        time.sleep(1.2)
    open(fn, 'wb').write(b)
    return b.decode('shift_jis', errors='replace')


def text_of(s):
    s = re.sub(r'<script.*?</script>|<style.*?</style>', '', s, flags=re.S)
    return unicodedata.normalize('NFKC', html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', s))))


class _Shift:
    """The winner match without its leading marks group (groups 1.. as before)."""

    def __init__(self, m):
        self.m = m

    def group(self, i):
        return self.m.group({1: 2, 2: 4, 3: 5, 4: 6, 5: 7, 6: 8}[i])

    def overseas(self):
        return self.m.group(3)


def parse_result(s, year):
    t = text_of(s)
    out = {}
    # date and venue: old pages "2000年6回中山8日( 12月 24日) 9R", new pages "2025年6月1日(日曜) 2回東京12日"
    m = re.search(r'(\d{4})年\s*(\d+)回\s*(\S\S)\s*(\d+)日\s*\(\s*(\d+)月\s*(\d+)日\)', t)
    if m:
        out['date'] = f'{int(m.group(1))}-{int(m.group(5)):02d}-{int(m.group(6)):02d}'
        out['venue'] = VENUES.get(m.group(3))
    else:
        m = re.search(r'(\d{4})年\s*(\d+)月\s*(\d+)日\s*\(\S+\)\s*(\d+)回\s*(\S\S)\s*(\d+)日', t)
        if m:
            out['date'] = f'{int(m.group(1))}-{int(m.group(2)):02d}-{int(m.group(3)):02d}'
            out['venue'] = VENUES.get(m.group(5))
        else:
            m = re.search(r'(\d+)月\s*(\d+)日\s*\(\S+\)\s*(\d+)回\s*(\S\S)\s*(\d+)日', t)
            if m:
                out['date'] = f'{year}-{int(m.group(1)):02d}-{int(m.group(2)):02d}'
                out['venue'] = VENUES.get(m.group(4))
    # distance and surface: "2500m 芝・右" or "コース: 2,400 メートル (芝・左)"
    m = re.search(r'コース\s*:\s*(\d[\d,]*)\s*メートル\s*\(\s*(芝|ダート|ダ|障害|障)', t) or re.search(r'(\d[\d,]*)\s*(?:m|メートル)\s*\(?\s*(芝|ダート|ダ|障害|障)', t)
    if m:
        out['distance'] = int(m.group(1).replace(',', ''))
        out['surface'] = {'芝': 'turf', 'ダート': 'dirt', 'ダ': 'dirt'}.get(m.group(2), 'jump')
        if '障' in t[max(0, m.start() - 40): m.end() + 10] and out['surface'] != 'dirt':
            out['surface'] = 'jump' if re.search(r'障害|\(障', t[m.start() - 40: m.end() + 10]) else out['surface']
    # the winner: "勝 馬 テイエムオペラオー [牡5・栗毛] 父:オペラハウス 母:ワンスウエド"
    # marks before the name: (外) foreign-bred, (市) bought at auction, (地) from local racing, (父) (抽) (持) …
    m = re.search(r'勝\s*馬\s*(?:の情報\s*勝\s*馬\s*)?((?:[(\[][^)\]]{1,2}[)\]]|○\S)*)\s*(\S+?)\s*(?:\(([^)]*[A-Za-z][^)]*)\))?\s*\[\s*(牡|牝|せん|セ)\s*(\d+)\s*歳?\s*・\s*([^\]]+?)\s*\]\s*父\s*:\s*(.+?)\s*母\s*:\s*(.+?)\s*(?:馬\s*主|$)', t)
    if m:
        m = _Shift(m)
        age = int(m.group(3))
        out['winner'] = {
            'name': m.group(1), 'sex': SEX[m.group(2)], 'age': age, 'coat': m.group(4).replace(' ', ''),
            'sire': m.group(5), 'dam': m.group(6),
            'birthYear': year - age + 1 if year <= 2000 else year - age,
        }
        if m.overseas():
            # trained abroad: came to Japan for the race (not part of the JRA population)
            out['winner']['overseas'] = True
            out['winner']['nameEn'] = m.overseas().strip()
    return out


def main():
    cache, out = sys.argv[1], sys.argv[2]
    os.makedirs(cache, exist_ok=True)
    codes = {}
    for y in range(2002, 2027):
        s = get(cache, f'/datafile/seiseki/replay/{y}/g1.html')
        if not s:
            continue
        for code in re.findall(r'href="/datafile/seiseki/g1/([a-z0-9]+)/index.html"', s):
            codes.setdefault(code, None)
    print('GI codes', len(codes), sorted(codes))
    races = []
    for code in sorted(codes):
        s = get(cache, f'/datafile/seiseki/g1/{code}/index.html')
        if not s:
            continue
        title = re.search(r'<h2[^>]*>\s*([^<]+?)\s*</h2>', s)
        rows = re.findall(r'<td class="year">\s*(\d{4})年\s*</td>\s*<td class="horse">\s*([^<]*?)\s*</td>\s*<td class="result">(?:\s*<a href="([^"]+)")?', s)
        for y, horse, link in rows:
            y = int(y)
            if y < 2000:
                continue
            rec = {'code': code, 'year': y, 'listedWinner': unicodedata.normalize('NFKC', horse).strip() or None}
            if link:
                r = get(cache, f'/datafile/seiseki/g1/{code}/{link}')
                if r:
                    rec.update(parse_result(r, y))
                    tt = text_of(r)
                    nm = re.search(r'第\s*\d+\s*回\s*(\S.*?)\s*\((?:J・)?G[I]+\)', tt) or re.search(r'第\s*\d+\s*回\s*(\S.*?)\s+(?:サラ系|\d歳)', tt)
                    # the race name only (the first word): headlines and comments on the page are not kept
                    words = nm.group(1).split() if nm else []
                    first = ' '.join(words[:2]) if words and words[0] == '農林水産省賞典' and len(words) > 1 else (words[0] if words else None)
                    rec['name'] = first if first and len(first) <= 30 else None
            races.append(rec)
        print(code, len([r for r in races if r['code'] == code]), 'runnings since 2000')
    # a running put back into January of the next year (2003 中山大障害, run on 2004-01-10) is listed
    # under that year next to the year's own running: it belongs to the season before
    for r in races:
        if r.get('date', '').endswith(tuple(f'-01-{d:02d}' for d in range(1, 32))) and r['date'][5:7] == '01' and \
                sum(1 for q in races if q['code'] == r['code'] and q['year'] == r['year']) > 1 and r['code'] in ('daishogai', 'arima', 'hopeful'):
            r['year'] -= 1
    # horses: one record per (name, year of birth)
    horses = {}
    for r in races:
        w = r.get('winner')
        if not w:
            continue
        key = f"{w['name']}|{w['birthYear']}"
        h = horses.setdefault(key, {k: w[k] for k in ('name', 'sex', 'birthYear', 'coat', 'sire', 'dam')} | ({'overseas': True, 'nameEn': w['nameEn']} if w.get('overseas') else {}) | {'g1': []})
        h['g1'].append({k: r.get(k) for k in ('year', 'code', 'name', 'date', 'venue', 'surface', 'distance')} | {'ageAtRace': w['age'] if r['year'] > 2000 else w['age'] - 1})
        if w['sex'] == 'gelding':
            h['sex'] = 'gelding'
    doc = {
        'source': 'JRA レース成績データ (GⅠ レース一覧・過去 GⅠ 成績・各回の競走成績) https://www.jra.go.jp/datafile/seiseki/',
        'retrieved': time.strftime('%Y-%m-%d'),
        'note': '2000〜2026 年の JRA GⅠ・J・GⅠ 勝ち馬。事実（馬名・性・生年・毛色・父母・勝った GⅠ）だけを記録。着順・馬主・生産者は持たない。'
                '生年は 2000 年の競走は数え年、2001 年以降は満年齢から計算。',
        'races': [{k: r.get(k) for k in ('code', 'year', 'name', 'date', 'venue', 'surface', 'distance')} | {'winner': (r.get('winner') or {}).get('name')} for r in races],
        'horses': sorted(horses.values(), key=lambda h: (h['birthYear'], h['name'])),
    }
    json.dump(doc, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
    missing = [r for r in races if r['year'] < 2027 and r.get('listedWinner') and not r.get('winner')]
    print('races', len(races), 'horses', len(horses), 'winner not parsed', len(missing))
    for r in missing[:10]:
        print('  ', r['code'], r['year'], r.get('listedWinner'))


if __name__ == '__main__':
    main()
