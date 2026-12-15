# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools[woff]==4.69.1", "skia-pathops==0.9.2", "brotli==1.2.1"]
# ///
"""Rebuild the installable font, webfont and specimen character inventory."""

import json
from pathlib import Path
from unicodedata import category, normalize

import pathops
from fontTools.agl import UV2AGL
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

from outlines import accents, frame, glyph, join, letters, line, move, original_drawings, symbols

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parent / 'public' / 'fonts'
SOURCE = TTFont(HERE / 'ProCamera-Regular.ttf')
BASIC = ''.join(map(chr, range(32, 127)))
LATIN = ''.join(map(chr, range(160, 384)))  # Latin-1 and Latin Extended-A
EXTRAS = 'ȘșȚțẀẁẂẃẄẅỲỳ'
SPACING = dict(zip('´`ˆ˜¯˘˙¨˚˝ˇ¸˛', '\u0301\u0300\u0302\u0303\u0304\u0306\u0307\u0308\u030a\u030b\u030c\u0327\u0328'))
MARKS = accents()


def name(c):
    return UV2AGL.get(ord(c), f'uni{ord(c):04X}')


def bearings(c):
    # Optical margins around open sides and diagonals. Most letters keep
    # the original 50-unit margins and 500-unit advance.
    left = right = 50
    if c in 'AVWXYTvwxyft':
        left = right = 30
    if c in 'LFPrklK':
        right = 28
    if c in 'Iıijȷ':
        right = 60
    if c in 'Iıi':
        left = 60
    if c in 'jȷ':
        left = 22
    if c in '.,:;!?':
        left = right = 68
    return left, right


def base_outlines():
    drawings = original_drawings(SOURCE)
    symbols(drawings)
    letters(drawings)
    drawings.update({c: MARKS[mark] for c, mark in SPACING.items()})
    drawings['\u00ad'] = drawings['-']
    drawings['‑'] = drawings['‐'] = drawings['-']
    drawings['‒'] = drawings['–']
    drawings['‛'] = drawings['‘']
    drawings['‖'] = join(drawings['|'], move(drawings['|'], 180))
    for c in 'ďľťĽ':
        base = drawings[normalize('NFD', c)[0]]
        x = base.bounds[2] + 92
        if c in 'ľĽ':
            x = 248
        drawings[c] = join(base, line((x + 54, 664), (x, 508), width=68))
    return drawings


def components(parts, outlines):
    pen = TTGlyphPen(outlines)
    for c, dx, dy in parts:
        pen.addComponent(name(c), (1, 0, 0, 1, dx, dy))
    result = pen.glyph()
    result.recalcBounds(outlines)
    return result


def anchor(c, mark, outlines):
    g = outlines[name(c)]
    center = (g.xMin + g.xMax) // 2
    if mark == '\u0328':
        return (center if c in 'Iıi' else g.xMax - 60), 0
    if mark in '\u0326\u0327':
        return center, min(0, g.yMin)
    if c in 'jȷJ':
        center = g.xMax - 44
    if c in 'Ll':
        center = g.xMin + 44
    return center, g.yMax - 500


def compose(c, outlines, metrics):
    base, mark = normalize('NFD', c)
    if mark not in '\u0326\u0327\u0328':
        base = {'i': 'ı', 'j': 'ȷ'}.get(base, base)
    if c in 'ĢĶķĻļŅņŖŗ':
        mark = '\u0326'
    if c == 'ģ':
        mark = '\u0301'
    x, y = anchor(base, mark, outlines)
    width = metrics[name(base)][0]
    # Allow for accents over a narrow stem or close to a sidebearing.
    accent = outlines[name(mark)]
    left = max(0, 30 - x - accent.xMin)
    right = max(0, x + accent.xMax + 30 - width)
    if mark in '\u0327\u0328':
        # Fuse the cedilla and ogonek into the stem to avoid a seam.
        path = pathops.Path()
        outlines[name(base)].draw(path.getPen(), None)
        g = glyph(join(move(path, left), move(MARKS[mark], x + left, y)))
        g.recalcBounds(None)
    else:
        g = components([(base, left, 0), (mark, x + left, y)], outlines)
    outlines[name(c)] = g
    metrics[name(c)] = width + left + right, g.xMin


def layout(chars, outlines):
    rules = ['languagesystem DFLT dflt;', 'languagesystem latn dflt;']
    for mark in MARKS:
        rules.append(f'markClass {name(mark)} <anchor 0 0> @m{ord(mark)};')
    rules.append('feature mark {')
    for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzıȷ':
        for mark in MARKS:
            x, y = anchor(c, mark, outlines)
            rules.append(f'  pos base {name(c)} <anchor {x} {y}> mark @m{ord(mark)};')
    rules.append('} mark;')

    def group(bases):
        return '[' + ' '.join(name(c) for c in chars
                              if normalize('NFD', c)[0] in bases) + ']'

    rules.append('feature kern {')
    for left, right, adjustment in [
        ('A', 'VWY', -60), ('A', 'T', -54), ('A', 'vwy', -24),
        ('A', '’”', -62), ('L', 'TVWY', -74), ('L', 'vwy', -48),
        ('L', '’”', -90), ('P', 'A', -40), ('P', '.,', -72),
        ('F', 'A', -38), ('F', '.,', -60), ('F', 'aceoqs', -26),
        ('T', 'A', -54), ('T', 'acegmnopqrsu', -46), ('T', '.,', -82),
        ('T', 'vwxy', -28), ('T', '-–—', -60),
        ('VWY', 'A', -60), ('VWY', '.,', -72),
        ('VWY', 'acegmnopqrsu', -32), ('VWY', '-–—', -38),
        ('vwy', '.,', -46), ('‘“', 'A', -62),
        ('r', '.,', -54),
    ]:
        rules.append(f'  pos {group(left)} {group(right)} {adjustment};')
    rules.append('} kern;')
    rules.append('feature tnum { sub one by one.tnum; } tnum;')
    return '\n'.join(rules)


def build():
    outlines = {'.notdef': glyph(join(frame(50, 0, 450, 700, 60),
                                       line((100, 50), (400, 650), width=52)))}
    metrics = {'.notdef': (500, 50)}
    drawings = base_outlines()
    for c, path in drawings.items():
        left, right = bearings(c)
        g = glyph(join(move(path, left - round(path.bounds[0]))))
        g.recalcBounds(None)
        outlines[name(c)] = g
        metrics[name(c)] = g.xMax + right, g.xMin
    for c, path in MARKS.items():
        g = glyph(join(path))
        g.recalcBounds(None)
        outlines[name(c)] = g
        metrics[name(c)] = 0, g.xMin
    spaces = {' ': 280, '\u00a0': 280, '\u2002': 500, '\u2003': 1000,
              '\u2007': 560, '\u2009': 166, '\u202f': 166}
    for c, width in spaces.items():
        outlines[name(c)] = TTGlyphPen(None).glyph()
        metrics[name(c)] = width, 0
    chars = sorted(set(BASIC + LATIN + EXTRAS) | drawings.keys() | MARKS.keys() | spaces.keys())
    for c in chars:
        if name(c) not in outlines:
            compose(c, outlines, metrics)

    # Only 1 is proportional in the source. Center it for tables and clocks.
    digit_width = metrics['zero'][0]
    offset = (digit_width - metrics['one'][0]) // 2
    outlines['one.tnum'] = components([('1', offset, 0)], outlines)
    metrics['one.tnum'] = digit_width, outlines['one.tnum'].xMin

    fb = FontBuilder(SOURCE['head'].unitsPerEm, isTTF=True)
    fb.setupGlyphOrder(['.notdef'] + [name(c) for c in chars] + ['one.tnum'])
    fb.setupCharacterMap({ord(c): name(c) for c in chars})
    fb.setupGlyf(outlines)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=950, descent=-250, lineGap=0)
    fb.setupNameTable({
        'familyName': 'Blaulux', 'styleName': 'Regular', 'fullName': 'Blaulux Regular',
        'psName': 'Blaulux-Regular', 'uniqueFontIdentifier': '1.000;JBLU;Blaulux-Regular',
        'version': 'Version 1.000', 'copyright': SOURCE['name'].getDebugName(0),
        'designer': SOURCE['name'].getDebugName(9), 'manufacturer': SOURCE['name'].getDebugName(8),
        'designerURL': 'https://joeblau.com', 'vendorURL': 'https://blaulux.joeblau.com',
    })
    fb.setupOS2(version=4, sTypoAscender=950, sTypoDescender=-250, sTypoLineGap=0,
                usWinAscent=950, usWinDescent=250, sxHeight=500, sCapHeight=700,
                fsSelection=0xC0, fsType=SOURCE['OS/2'].fsType, achVendID='JBLU')
    fb.setupPost()
    fb.setupMaxp()
    font = fb.font
    font['OS/2'].recalcCodePageRanges(font)
    addOpenTypeFeaturesFromString(font, layout(chars, outlines))
    font.recalcTimestamp = False
    font['head'].created = SOURCE['head'].created
    font['head'].modified = 3880137600  # 2026-12-15, seconds since 1904
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for extension in ('ttf', 'woff2'):
        font.flavor = None if extension == 'ttf' else extension
        path = OUTPUT / f'Blaulux-Regular.{extension}'
        font.save(path)
        result = TTFont(path)
        cmap = result.getBestCmap()
        assert sorted(cmap) == list(map(ord, chars))
        for code, key in cmap.items():
            g = result['glyf'][key]
            if chr(code) not in spaces:
                assert g.numberOfContours and -250 <= g.yMin < g.yMax <= 950, key
        print(f'{path.name}: {len(cmap)} characters')

    visible = ''.join(c for c in chars if category(c)[0] not in 'MZC')
    (HERE.parent / 'src' / 'characters.json').write_text(
        json.dumps(visible, ensure_ascii=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    build()
