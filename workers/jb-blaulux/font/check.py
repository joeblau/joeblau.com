# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools[woff]==4.69.1", "skia-pathops==0.9.2", "uharfbuzz==0.57.0"]
# ///
"""Check exported files and test adjacent characters with kerning enabled."""

from itertools import product
from pathlib import Path
from string import ascii_letters, digits
from unicodedata import category, normalize

import pathops
import uharfbuzz as hb
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

FONT = Path(__file__).resolve().parents[1] / 'public' / 'fonts' / 'Blaulux-Regular.ttf'
tt = TTFont(FONT)
web = TTFont(FONT.with_suffix('.woff2'))
cmap = tt.getBestCmap()
assert cmap == web.getBestCmap()
assert tt['hmtx'].metrics == web['hmtx'].metrics
assert tt['name'].getDebugName(6) == 'Blaulux-Regular'
for key in tt.getGlyphOrder():
    points, ends, flags = tt['glyf'][key].getCoordinates(tt['glyf'])
    assert (points, ends, flags) == web['glyf'][key].getCoordinates(web['glyf']), key
    start = 0
    for end in ends:
        contour = points[start:end + 1]
        assert all(p != contour[i - 1] for i, p in enumerate(contour)), key
        start = end + 1

for encoding in ('mac_roman', 'cp1252'):
    for c in bytes(range(256)).decode(encoding, errors='ignore'):
        if not category(c).startswith('C'):
            assert ord(c) in cmap, (encoding, c)
assert set(range(160, 384)) <= cmap.keys()

glyphs = tt.getGlyphSet()
paths = {}
for code, key in cmap.items():
    path = pathops.Path()
    pen = DecomposingRecordingPen(glyphs)
    glyphs[key].draw(pen)
    pen.replay(path.getPen())
    kind = category(chr(code))
    assert (path.area > 0) == (kind != 'Zs'), key
    assert (tt['hmtx'][key][0] == 0) == (kind == 'Mn'), key
    paths[key] = path

for c in ascii_letters + digits:
    g = tt['glyf'][cmap[ord(c)]]
    assert g.yMin == (-200 if c in 'gjpqy' else -117 if c == 'Q' else 0), c
    assert g.yMax == (500 if c.islower() and c not in 'bdfhijklt' else 700), c

font = hb.Font(hb.Face(FONT.read_bytes()))
order = tt.getGlyphOrder()


def shape(text, **features):
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(font, buf, features)
    return [(order[g.codepoint], pos.x_advance)
            for g, pos in zip(buf.glyph_infos, buf.glyph_positions)]


assert len({width for _, width in shape(digits, tnum=True)}) == 1
assert shape('AV')[0][1] < shape('AV', kern=False)[0][1]
visible = [chr(i) for i in cmap if category(chr(i))[0] not in 'MZC']
for c in visible:
    assert shape(normalize('NFD', c)) == shape(c), c
for a, b in product(visible, repeat=2):
    (first, advance), (second, _) = shape(a + b)
    left, right = paths[first], paths[second]
    if left.bounds[2] > advance + right.bounds[0]:
        shifted = right.transform(translateX=advance)
        assert not pathops.op(left, shifted, pathops.PathOp.INTERSECTION).area, a + b

print(f'Checked {len(cmap)} characters, outlines, metrics, shaping and {len(visible)**2:,} pairs.')
