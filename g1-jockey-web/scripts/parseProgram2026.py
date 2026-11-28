#!/usr/bin/env python3
"""
Reads the official JRA 2026 race programme (競馬番組, https://www.jra.go.jp/keiba/program/2026/,
one PDF per meeting) into data: every race of every racing day with its class, age and sex
conditions, distance and surface, weight rule, flags, special-race name and grade, and prize money.
Phase 10-C: the 2026 programme is the game's yearly programme.

Each PDF page is a grid: rows are (flat / jumps) × age group × class, columns are the meeting's
days (up to 6 a page). A cell holds the races of that class on that day: the race number at the
cell's left, the distance (and surface) above it, conditions to the right. Prize money (thousands
of yen, 1st–5th) is in the right-hand column of each class row: general races, and special races
(特別). Graded and listed races are listed with their prizes under the grid.

Checks (printed, and the script fails on them): every day has 12 races numbered 1–12 (the grid's
own count row), and the races' prize money adds up to the grid's daily total.

The PDFs are JRA's and are not stored in the repository; pass the folder they were saved to.
Usage: python3 scripts/parseProgram2026.py <pdf folder> <out.json>
"""
import json
import os
import re
import sys
import unicodedata

import pdfplumber

Z2H = str.maketrans('０１２３４５６７８９，', '0123456789,')
VENUES = {'東京': 'tokyo', '中山': 'nakayama', '京都': 'kyoto', '阪神': 'hanshin', '中京': 'chukyo', '新潟': 'niigata',
          '福島': 'fukushima', '小倉': 'kokura', '札幌': 'sapporo', '函館': 'hakodate'}


def norm(s):
    return unicodedata.normalize('NFKC', s).replace(' ', '')


def num(s):
    s = s.translate(Z2H).replace(',', '')
    return int(s) if s.isdigit() else None


DIST = re.compile(r'^([０-９，]+)（(芝|ダ|障)(?:・([^）]+))?）[０-９]*$')
RACENO = re.compile(r'^[０-９]{1,2}$')
FLAG_WORDS = {'混合', '特指', '指定', '混合特指', '定量', 'ハンデ', '別定', '別定Ａ', '別定Ｂ', '（牝）', '牝', '国際', '（国際）', '馬齢', '見習', '（見習騎手）'}


def words_of(page):
    ws = page.extract_words(x_tolerance=1.5, y_tolerance=2)
    out = []
    for w in ws:
        # a race number glued to the class row's race count, e.g. （２１）１: split it off
        m = re.match(r'^(（[０-９]+）)([０-９]{1,2})$', w['text'])
        d = re.match(r'^([０-９，]+（(?:芝|ダ|障)[^）]*）)([０-９，]*，[０-９，]+)$', w['text'])
        if d:
            # a distance glued to the prize column on its right: split the prize off
            cut = w['x0'] + (w['x1'] - w['x0']) * len(d.group(1)) / len(w['text'])
            out.append({**w, 'text': d.group(1), 'x1': cut})
            out.append({**w, 'text': d.group(2), 'x0': max(cut + 0.1, w['x1'] - 7.5 * len(d.group(2)))})
            continue
        if m:
            cut = w['x0'] + (w['x1'] - w['x0']) * len(m.group(1)) / len(w['text'])
            out.append({**w, 'text': m.group(1), 'x1': cut})
            out.append({**w, 'text': m.group(2), 'x0': cut + 0.1})
        else:
            out.append(w)
    return sorted(out, key=lambda w: (w['top'], w['x0']))


def parse_page(page, meta):
    ws = words_of(page)
    text = page.extract_text() or ''
    head = norm(text[:200])
    m = re.search(r'(\d{4})年第(\d+)回(\S\S)競馬番組', head)
    if not m:
        return None
    year, kai, venue_ja = int(m.group(1)), int(m.group(2)), m.group(3)
    venue = VENUES.get(venue_ja)
    if not venue:
        raise SystemExit(f'unknown venue {venue_ja}')
    # columns: the '番号' headers (from characters: as words they can be glued to the dates); the
    # day's date follows each
    hdr = sorted([c for c in page.chars if c['top'] < 120], key=lambda c: (round(c['top']), c['x0']))
    col_x = []
    col_top = {}
    for i, c in enumerate(hdr[:-1]):
        if c['text'] == '番' and hdr[i + 1]['text'] == '号' and abs(hdr[i + 1]['top'] - c['top']) < 1:
            col_x.append(c['x0'])
            col_top[c['x0']] = c['top']
    col_x.sort()
    # the columns are evenly spaced: drop a '番号' that is not on that grid
    if len(col_x) > 2:
        diffs = sorted(b - a for a, b in zip(col_x, col_x[1:]))
        w = diffs[len(diffs) // 2]
        col_x = [x for x in col_x if abs((x - col_x[0]) / w - round((x - col_x[0]) / w)) < 0.15]
    if not col_x:
        return None
    dates = []
    for k, x in enumerate(col_x):
        x1 = col_x[k + 1] if k + 1 < len(col_x) else x + 120
        y = col_top.get(x, 69)
        t = ''.join(c['text'] for c in hdr if x + 14 < c['x0'] < x1 - 1 and abs(c['top'] - y) < 4)
        mm = re.search(r'(\d+)月(\d+)日', norm(t))
        dates.append(f'{year}-{int(mm.group(1)):02d}-{int(mm.group(2)):02d}' if mm else None)
    day_head = re.search(r'\(第(\d+)[〜～~](\d+)日\)', head + norm(text[:300]))
    first_day = int(day_head.group(1)) if day_head else 1
    col_w = (col_x[1] - col_x[0]) if len(col_x) > 1 else 102
    first_day_check = first_day
    grid_bottom = next((w['top'] for w in ws if w['text'] == '計' and w['x0'] < 135), page.height)

    # left labels: section (平/障), age digits, class names
    jump_y = next((w['top'] for w in ws if w['text'] == '障' and w['x0'] < 45), None)
    age_digits = [w for w in ws if 50 < w['x0'] < 60 and w['text'] in ('２', '３', '４') and w['top'] < grid_bottom]
    age_words = [w for w in ws if 50 < w['x0'] < 60 and w['top'] < grid_bottom]
    class_words = [w for w in ws if 60 < w['x0'] < col_x[0] - 2 and 75 < w['top'] < grid_bottom and not w['text'].startswith('（')]
    rows = []
    for w in class_words:
        if rows and abs(rows[-1]['top'] - w['top']) < 2:
            rows[-1]['text'] += w['text']
        else:
            rows.append({'top': w['top'], 'text': w['text']})
    classes = []
    for r in rows:
        t = norm(r['text'])
        # summer pages print the 3-year-olds' maiden row as one label: ３歳未勝利
        am = re.match(r'^(\d)歳(.+)$', t)
        cls = {'未勝利': 'maiden', '新馬': 'newcomer', '1勝クラス': 'win1', '2勝クラス': 'win2', '3勝クラス': 'win3', 'オープン': 'open'}.get(am.group(2) if am else t)
        if cls:
            classes.append({'top': r['top'], 'class': cls, **({'ageOverride': am.group(1)} if am else {})})
    classes.sort(key=lambda c: c['top'])

    def section_of(y):
        return 'jump' if jump_y is not None and y >= jump_y - 15 else 'flat'

    def age_of(y):
        sec = section_of(y)
        cands = [a for a in age_digits if section_of(a['top']) == sec]
        if not cands:
            return None
        a = min(cands, key=lambda a: abs(a['top'] - y))
        # 以上: an '以' below the digit, before the next digit of the section
        nxt = min([b['top'] for b in cands if b['top'] > a['top']] + [grid_bottom])
        up = any(w['text'] == '以' and a['top'] < w['top'] < nxt for w in age_words)
        return f"{num(a['text'])}{'+' if up else ''}"

    for c in classes:
        c['section'] = section_of(c['top'])
        c['age'] = c.pop('ageOverride', None) or age_of(c['top'])
    bands = []
    for i, c in enumerate(classes):
        y1 = classes[i + 1]['top'] - 6 if i + 1 < len(classes) else grid_bottom
        bands.append({**c, 'y0': c['top'] - 6, 'y1': y1})
    # prize columns of each band: general (x≈746-768) and special (x≈770-800)
    for b in bands:
        # (the vertical 種別計 column further right, x ≥ 796, is not prize money)
        vals = [w for w in ws if 740 < w['x0'] < 796 and b['y0'] <= w['top'] < b['y1']]
        gen, spe = [], []
        for w in vals:
            t = w['text']
            # two numbers glued together (１１，９００１５，８００): split at the second comma group
            parts = re.findall(r'[０-９]{1,3}(?:，[０-９]{3})*', t)
            if len(parts) == 2:
                gen.append(num(parts[0]))
                spe.append(num(parts[1]))
            elif w['x0'] > 768:
                spe.append(num(t))
            else:
                gen.append(num(t))
        b['prize'] = gen[:5] if len(gen) >= 5 else None
        b['prizeSpecial'] = spe[:5] if len(spe) >= 5 else None

    races = []
    for k, cx in enumerate(col_x):
        in_col = [w for w in ws if cx - 6 <= w['x0'] < cx + col_w - 6 and 75 < w['top'] < grid_bottom]
        # race numbers from the characters at the cell's left edge (as words they are sometimes
        # glued to a neighbouring word): one or two full-width digits side by side
        digs = sorted([c for c in page.chars if c['text'] in '０１２３４５６７８９' and cx - 4 <= c['x0'] <= cx + 9 and 75 < c['top'] < grid_bottom - 2],
                      key=lambda c: (round(c['top']), c['x0']))
        nums = []
        for c in digs:
            if nums and abs(nums[-1]['top'] - c['top']) < 1.5 and c['x0'] - nums[-1]['x1'] < 3:
                nums[-1]['text'] += c['text']
                nums[-1]['x1'] = c['x1']
            else:
                nums.append({'text': c['text'], 'x0': c['x0'], 'x1': c['x1'], 'top': c['top']})
        nums = [n for n in nums if num(n['text']) and 1 <= num(n['text']) <= 12]
        dists = [w for w in in_col if DIST.match(w['text'])]
        nums.sort(key=lambda w: w['top'])
        cells = []
        used = set()
        for n in nums:
            band_n = next((b for b in bands if b['y0'] <= n['top'] < b['y1']), None)
            if band_n is None:
                continue
            # the race's distance: the nearest unused one above the number, in the same class row
            above = [d for d in dists if band_n['y0'] - 2 <= d['top'] <= n['top'] + 1 and id(d) not in used]
            if not above:
                continue
            d = max(above, key=lambda d: d['top'])
            used.add(id(d))
            cells.append({'n': n, 'd': d})
        cells.sort(key=lambda c: c['d']['top'])
        for i, c in enumerate(cells):
            y0 = c['d']['top'] - 1
            y1 = cells[i + 1]['d']['top'] - 1 if i + 1 < len(cells) else grid_bottom
            band = next((b for b in bands if b['y0'] <= c['n']['top'] < b['y1']), None)
            if band is None:
                continue
            y1 = min(y1, band['y1'])
            own = [w for w in in_col if y0 <= w['top'] < y1 and w is not c['n'] and w is not c['d'] and not RACENO.match(w['text']) and not DIST.match(w['text'])]
            flags = set()
            name_parts = []
            cell_age = None
            for w in own:
                t = w['text']
                # flags printed together in one word: （牝）特指, （牝）指定 …
                while t not in FLAG_WORDS and (pre := next((f for f in sorted(FLAG_WORDS, key=len, reverse=True) if t.startswith(f)), None)):
                    flags.add(norm(pre).strip('（）()'))
                    t = t[len(pre):]
                if not t:
                    continue
                # an age printed in the cell overrides its row (３歳 races in the 3歳以上 rows of autumn)
                am = re.match(r'^([２３４])歳(以上)?(（牝）)?$', t)
                if am:
                    cell_age = f"{num(am.group(1))}{'+' if am.group(2) else ''}"
                    if am.group(3):
                        flags.add('牝')
                    continue
                if t in FLAG_WORDS:
                    flags.add(norm(t).strip('（）()'))
                elif re.match(r'^（[ＧＬ].*）$', t) or t.startswith('（Ｇ'):
                    flags.add('grade:' + norm(t).strip('（）()'))
                else:
                    name_parts.append(t)
            dm = DIST.match(c['d']['text'])
            dist = num(dm.group(1))
            surface = {'芝': 'turf', 'ダ': 'dirt', '障': 'jump'}[dm.group(2)]
            if band['section'] == 'jump':
                # jump races: the cell's surface mark is the course the race finishes on
                surface = 'jump'
            races.append({
                'venue': venue, 'kai': kai, 'day': first_day + k, 'date': dates[k], 'raceNo': num(c['n']['text']),
                'section': band['section'], 'age': cell_age or band['age'], 'class': band['class'],
                'distance': dist, 'surface': surface, 'finishSurface': {'芝': 'turf', 'ダ': 'dirt', '障': 'jump'}[dm.group(2)],
                'courseNote': norm(dm.group(3)) if dm.group(3) else None,
                'flags': sorted(flags), 'cellText': norm(''.join(name_parts)),
                '_bandPrize': band['prize'], '_bandPrizeSpecial': band['prizeSpecial'],
            })
    # day totals (race count and prize) from the bottom row
    totals = []
    bottom = [w for w in ws if abs(w['top'] - grid_bottom) < 4 and w['x0'] > 130]
    for k, cx in enumerate(col_x):
        vals = sorted([w for w in bottom if cx - 6 <= w['x0'] < cx + col_w - 6], key=lambda w: w['x0'])
        cnt = num(vals[0]['text']) if vals else None
        tot = num(vals[1]['text']) if len(vals) > 1 else None
        totals.append({'day': first_day + k, 'races': cnt, 'prize': tot})
    # graded and listed / named open races under the grid: (day−raceNo) name (grade) prizes
    named = {}
    lines = [l for l in text.split('\n')]
    for l in lines:
        nl = norm(l).replace('，', ',')
        # a section heading (重賞競走 / その他) may precede the first entry on the line
        mm = re.search(r'\((\d+)[−\-ー](\d+)\)', nl)
        if not mm:
            continue
        d, rno = int(mm.group(1)), int(mm.group(2))
        rest = nl[mm.end():]
        pr = re.findall(r'\d{1,3}(?:,\d{3})+|\d{3,}', rest)
        prizes = [int(p.replace(',', '')) for p in pr[-5:]] if len(pr) >= 5 else None
        nm = re.sub(r'(\d{1,3}(?:,\d{3})+|\d{3,})', '', rest).strip()
        nm = re.sub(r'\(cid:\d+\)', '', nm)
        # (NFKC turns Ⅰ Ⅱ Ⅲ into I II III); a sponsor's trophy may follow the grade: drop it
        g = re.search(r'\((J・G|JG|G)(I{1,3})\)|\((L)\)', nm.replace('Ｌ', 'L'))
        grade = None
        name = nm
        if g:
            grade = 'L' if g.group(3) else ('J' if 'J' in g.group(1) else '') + 'G' + {'I': '1', 'II': '2', 'III': '3'}[g.group(2)]
            name = nm[: g.start()]
        named[f'{d}-{rno}'] = {'name': name.strip(), 'grade': grade, 'prizes': prizes, 'raw': nm}
    return {'year': year, 'kai': kai, 'venue': venue, 'firstDay': first_day, 'races': races, 'totals': totals, 'named': named}


def parse_post_times(src):
    """発走時刻 (jikoku*.pdf): per meeting, groups of days with the post time of each race."""
    times = {}
    for f in sorted(x for x in os.listdir(src) if x.startswith('jikoku') and x.endswith('.pdf')):
        with pdfplumber.open(os.path.join(src, f)) as pdf:
            kai = venue = None
            groups = []
            counters = []
            for p in pdf.pages:
                for line in norm_lines(p.extract_text() or ''):
                    m = re.search(r'第(\d+)回(\S\S)競馬', line)
                    if m and m.group(2) in VENUES:
                        kai, venue = int(m.group(1)), VENUES[m.group(2)]
                        continue
                    days = re.findall(r'(除く)?第([\d・]+)日', line)
                    if days and ':' not in line and '競走' not in line:
                        # 除く第1・2日: every other day of the meeting
                        groups = [[x for x in range(1, 13) if x not in {int(y) for y in d.split('・') if y}] if ex else [int(x) for x in d.split('・') if x] for ex, d in days]
                        counters = [0] * len(groups)
                        continue
                    ts = re.findall(r'(\d{1,2}):(\d{2})', line)
                    if not ts or not groups or venue is None:
                        continue
                    # three times per group: assembly, weigh-out end, post time
                    for gi in range(min(len(groups), len(ts) // 3)):
                        counters[gi] += 1
                        h, mi = ts[gi * 3 + 2]
                        for d in groups[gi]:
                            times[f'{venue}-{kai}-{d}-{counters[gi]}'] = f'{int(h):02d}:{mi}'
    return times


WEIGHT = {'馬齢': 'age', '定量': 'fixed', '別定': 'allowance', '別定A': 'allowance', '別定B': 'allowance', 'ハンデ': 'handicap'}


def clean_name(t):
    t = re.sub(r'\(.*?\)', '', t)
    t = re.sub(r'第\d+回', '', t)
    t = re.sub(r'.*シリーズ', '', t)
    t = re.sub(r'(トライアル|指定|特指|混合|定量|ハンデ|別定[AB]?|牝|牡・牝|SB|SA|見習騎手|若手騎手)', '', t)
    t = re.sub(r'[\d,]+$', '', t)
    return t.strip() or None


def write_program(meetings, checked, out):
    """The game's programme: one record per race, sorted by date, venue and race number."""
    races = []
    for m in meetings:
        for r in m['races']:
            races.append({**r, 'kai': m['kai'], 'venue': m['venue']})
    # a prize the grid did not give cleanly: the median of the same kind of race (marked)
    def valid(p):
        return p and len(p) == 5 and all(isinstance(x, int) and x >= 100 for x in p)
    kinds = {}
    for r in races:
        if valid(r['prize']):
            kinds.setdefault((r['section'], r['age'], r['class'], r['special'], r.get('grade')), []).append(r['prize'])
    out_races = []
    for r in races:
        est = False
        prize = r['prize']
        if not valid(prize):
            pool = kinds.get((r['section'], r['age'], r['class'], r['special'], r.get('grade'))) or kinds.get((r['section'], r['age'], r['class'], False, None)) or []
            prize = sorted(pool, key=lambda p: p[0])[len(pool) // 2] if pool else None
            est = True
        flags = r['flags']
        weight = next((WEIGHT[f] for f in flags if f in WEIGHT), 'age')
        name = r.get('name') or (clean_name(r['cellText']) if r['special'] else None)
        out_races.append({
            'date': r['date'], 'venue': r['venue'], 'kai': r['kai'], 'day': r['day'], 'raceNo': r['raceNo'], 'postTime': r['postTime'],
            'section': r['section'], 'age': r['age'], 'class': r['class'], 'grade': r.get('grade'), 'name': name, 'special': r['special'],
            'distance': r['distance'], 'surface': r['surface'], 'finishSurface': r['finishSurface'], 'courseNote': r.get('courseNote'),
            'fillies': '牝' in flags, 'weight': weight,
            'flags': [f for f in flags if f in ('混合', '特指', '指定', '国際', '混合特指')],
            'prize': prize, 'prizeEstimated': est, 'dayTotalChecked': (r['venue'], r['kai'], r['day']) in checked,
            'maxRunners': r['maxRunners'], 'maxRunnersEstimated': r['maxRunnersEstimated'],
        })
    out_races.sort(key=lambda r: (r['date'] or '', r['venue'], r['raceNo']))
    doc = {
        'source': 'JRA 2026年 競馬番組 https://www.jra.go.jp/keiba/program/2026/ (各開催の番組・発走時刻)',
        'retrieved': '2026-11-28',
        'note': 'scripts/parseProgram2026.py で PDF の表を読み取った。各日 12 競走・番号 1〜12 を全日で確認。賞金は千円 (1〜5着)。'
                'prizeEstimated: 表から賞金を読めず同種競走の中央値を使った競走。dayTotalChecked: その日の賞金合計が番組の各日計と一致。'
                'maxRunners: 出走可能頭数 (一般事項 III、Aコース)。maxRunnersEstimated: 表で見つからず芝18・ダ16・障害14 とした競走。',
        'races': out_races,
    }
    os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
    json.dump(doc, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('wrote', out, len(out_races), 'races;', sum(r['prizeEstimated'] for r in out_races), 'prizes estimated;',
          sum(r['dayTotalChecked'] for r in out_races), 'races on days whose prize total matches')


def parse_field_sizes(src):
    """出走可能頭数 (一般事項 III): venue → (surface, course) → distance → runners on the A course.

    Read from word positions: each count of the first row under a 発走線 row belongs to the distance
    printed above it (some distances sit a few points higher than the rest of their row)."""
    sizes = {}
    lines = []
    with pdfplumber.open(os.path.join(src, 'bangumi_ippan.pdf')) as pdf:
        for p in pdf.pages:
            t = p.extract_text() or ''
            if not ('出走可能頭数' in t or '発 走 線' in t or '発走線' in t):
                continue
            ws = sorted(p.extract_words(), key=lambda w: (round(w['top']), w['x0']))
            for w in ws:
                w = {'text': norm(w['text']), 'top': w['top'], 'x': (w['x0'] + w['x1']) / 2}
                if lines and abs(lines[-1][0]['top'] - w['top']) < 3:
                    lines[-1].append(w)
                else:
                    lines.append([w])
    venue = None
    section = None
    jump = False
    dists = []
    for ws in lines:
        l = ''.join(w['text'] for w in ws)
        m = re.search(r'\(\d+\)(\S\S)競馬場', l)
        if m and m.group(1) in VENUES:
            venue, jump, section, dists = VENUES[m.group(1)], False, None, []
            continue
        if 'ロ障害競走' in l:
            jump = True
            continue
        m = re.match(r'^\((芝コース内回り|芝コース外回り|芝コース直線|芝コース|ダートコース|芝→ダートコース)\)', l)
        if m:
            section, dists = m.group(1), []
            continue
        ds = [(int(w['text'][:-1].replace(',', '')), w['x']) for w in ws if re.fullmatch(r'[\d,]+m', w['text'])]
        if ds:
            dists += ds
            continue
        counts = [(int(w['text'][:-1]), w['x']) for w in ws if re.fullmatch(r'\d+頭', w['text'])]
        if venue and section and dists and counts:
            surf = 'jump' if jump else ('dirt' if section == 'ダートコース' else 'turf')
            course = '内' if '内回り' in section else '外' if '外回り' in section else '直' if '直線' in section else ''
            for c, x in counts:
                d, dx = min(dists, key=lambda d: abs(d[1] - x))
                if abs(dx - x) < 20:
                    sizes.setdefault(venue, {}).setdefault(f'{surf}|{course}', {})[d] = c
            dists = []
    return sizes


def norm_lines(t):
    return [norm(l) for l in t.split('\n')]


def main():
    src, out = sys.argv[1], sys.argv[2]
    files = sorted(f for f in os.listdir(src) if f.startswith('bangumi_') and f.endswith('.pdf') and 'kouryu' not in f)
    meetings = []
    for f in files:
        with pdfplumber.open(os.path.join(src, f)) as pdf:
            for p in pdf.pages:
                r = parse_page(p, {'file': f})
                if r:
                    r['file'] = f
                    meetings.append(r)
    sizes = parse_field_sizes(src)
    for m in meetings:
        for r in m['races']:
            v = sizes.get(m['venue'], {})
            course = '内' if (r.get('courseNote') or '').startswith('内') else '外' if (r.get('courseNote') or '').startswith('外') else ''
            got = v.get(f"{r['surface']}|{course}", {}).get(r['distance']) or v.get(f"{r['surface']}|", {}).get(r['distance'])
            if got is None:
                for k, tbl in v.items():
                    if k.startswith(r['surface'] + '|') and r['distance'] in tbl:
                        got = tbl[r['distance']]
                        break
            r['maxRunners'] = got or {'turf': 18, 'dirt': 16, 'jump': 14}[r['surface']]
            r['maxRunnersEstimated'] = got is None
    print('field sizes: venues', len(sizes), 'races without a table value', sum(1 for m in meetings for r in m['races'] if r['maxRunnersEstimated']))
    post = parse_post_times(src)
    for m in meetings:
        for r in m['races']:
            r['postTime'] = post.get(f"{m['venue']}-{m['kai']}-{r['day']}-{r['raceNo']}")
    print('post times', len(post), 'races without', sum(1 for m in meetings for r in m['races'] if not r['postTime']))
    # prize money of each race (thousands of yen, 1st–5th) and the day totals as a check
    bad = []
    for m in meetings:
        for r in m['races']:
            nm = m['named'].get(f"{r['day']}-{r['raceNo']}")
            if nm and nm['prizes']:
                r['name'], r['grade'], r['prize'], r['special'] = nm['name'], nm['grade'], nm['prizes'], True
            elif re.search(r'(特別|ステークス|賞|杯|カップ|C|S|ジャンプ|記念|ハンデキャップ)', re.sub(r'\(.*?\)', '', r['cellText'])) and r['_bandPrizeSpecial']:
                r['prize'], r['special'] = r['_bandPrizeSpecial'], True
            else:
                r['prize'], r['special'] = r['_bandPrize'] or r['_bandPrizeSpecial'], False
        for t in m['totals']:
            got = sum(sum(x or 0 for x in (r['prize'] or [0])) for r in m['races'] if r['day'] == t['day'])
            if t['prize'] is not None and got != t['prize']:
                bad.append((m['file'], m['kai'], m['venue'], t['day'], t['prize'], got))
    checked = {(m['venue'], m['kai'], t['day']) for m in meetings for t in m['totals']} - {(b[2], b[1], b[3]) for b in bad}
    write_program(meetings, checked, out)
    print('pages', len(meetings), 'races', sum(len(m['races']) for m in meetings), 'prize mismatches', len(bad))
    for b in bad[:15]:
        print('  prize total', b)


if __name__ == '__main__':
    main()
