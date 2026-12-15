"""Blaulux drawings in the 1000-unit grid of Pro Camera Regular."""

from math import cos, pi, sin

import pathops as sk
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates, flagOnCurve

STEM = 88
R = STEM // 2


def line(*points, width=STEM):
    path = sk.Path()
    path.moveTo(*points[0])
    for point in points[1:]:
        path.lineTo(*point)
    path.stroke(width, sk.LineCap.ROUND_CAP, sk.LineJoin.ROUND_JOIN, 4)
    path.convertConicsToQuads()
    return path


def box(x, y, right, top, radius=STEM):
    """Rounded outside, square inside, like the source O and o."""
    path = sk.Path()
    r = radius
    path.moveTo(x + r, y)
    for corner, end in [
        ((x, y), (x, y + r)),
        ((x, top), (x + r, top)),
        ((right, top), (right, top - r)),
        ((right, y), (right - r, y)),
    ]:
        a, b = corner
        c, d = end
        start = a + d - b, b + a - c
        path.lineTo(*start)
        arc(path, start, corner, end)
    path.close()
    return path


def arc(path, start, corner, end):
    """Two equal quadratic segments per quarter turn."""
    a, b = corner
    x, y = start
    u, v = end
    k = 0.414
    path.getPen().qCurveTo(
        (x + k * (a - x), y + k * (b - y)),
        (u + k * (a - u), v + k * (b - v)),
        end,
    )


def dot(x, y, r=R):
    return box(x - r, y - r, x + r, y + r, r)


def frame(x, y, right, top, width=STEM, radius=None):
    outer = box(x, y, right, top, radius or width)
    inner = box(x + width, y + width, right - width, top - width,
                max(0, (radius or width) - width))
    inner.reverse()
    outer.addPath(inner)
    return outer


def join(*parts):
    path = sk.Path()
    for part in parts:
        path.addPath(sk.simplify(part, clockwise=True))
    return sk.simplify(path, clockwise=True)


def move(path, x=0, y=0, sx=1, sy=1):
    return path.transform(sx, 0, 0, sy, x, y)


def remove_collapsed_segments(g):
    """Remove only lines or curves whose entire point sequence rounds to one point."""
    coords = []
    flags = g.flags[:0]
    start = 0
    for contour, end in enumerate(g.endPtsOfContours):
        anchor = None
        for i in range(start, end + 1):
            point = g.coordinates[i]
            if g.flags[i] & flagOnCurve:
                if anchor is not None and all(p == point for p in coords[anchor:]):
                    del coords[anchor + 1:]
                    del flags[anchor + 1:]
                    continue
                anchor = len(coords)
            coords.append(point)
            flags.append(g.flags[i])
        g.endPtsOfContours[contour] = len(coords) - 1
        start = end + 1
    g.coordinates, g.flags = GlyphCoordinates(coords), flags


def glyph(path):
    pen = TTGlyphPen(None)
    path.draw(pen)
    g = pen.glyph(dropImpliedOnCurves=True)
    # Off-curve controls at round diagonal ends can overshoot by a unit.
    left, bottom, right, top = map(round, path.bounds)
    for i, (x, y) in enumerate(g.coordinates):
        g.coordinates[i] = min(right, max(left, x)), min(top, max(bottom, y))
    remove_collapsed_segments(g)
    return g


def snap(value, guides):
    guide = min(guides, key=lambda g: abs(value - g))
    return guide if abs(guide - value) <= 4 else value


def clean(original, char):
    # Keep the original nodes and distinctive angled joins. Only move points
    # near the shared horizontal metrics or a repeated stem/terminal.
    x_grid = [50, 94, 138, 362, 406, 450]
    y_grid = [-200, -156, -112, 0, 44, 88, 306, 350, 394, 412, 456, 500, 612, 656, 700]
    if char.isdigit():
        x_grid = [50, 94, 138, 422, 466, 510]
    if char in 'tT':
        x_grid += [206, 250, 294]
    if char == 'B':
        x_grid += [318]
    if char == 'j':
        x_grid += [274, 318]
    if char == '4':
        y_grid = [0, 44, 260, 304, 348, 396, 440, 656, 700]
    if char == '1':
        x_grid += [182, 226]
    # Align the isolated control points a few units outside the snap radius.
    x_fix = {89: 94} if char == 'b' else {}
    y_fix = {357: 368} if char == 'g' else {}
    path = sk.Path()
    first = 0
    for last in original.endPtsOfContours:
        points = [(snap(x_fix.get(x, x), x_grid), snap(y_fix.get(y, y), y_grid), flag & 1)
                  for (x, y), flag in zip(original.coordinates[first:last+1],
                                         original.flags[first:last+1])]
        first = last + 1
        i = next(i for i, (_, _, on) in enumerate(points) if on)
        x, y, _ = points[i]
        path.moveTo(x, y)
        controls = []
        for u, v, on in points[i+1:] + points[:i+1]:
            if not on:
                controls.append((u, v))
                continue
            if not controls:
                path.lineTo(u, v)
            elif abs(x - u) == abs(y - v) and abs(x - u) in (44, 88, 132):
                # Determine the tangent from the original outgoing handle.
                cx, cy = controls[0]
                corner = (u, y) if abs(cx - x) > abs(cy - y) else (x, v)
                arc(path, (x, y), corner, (u, v))
            else:
                path.getPen().qCurveTo(*controls, (u, v))
            controls.clear()
            x, y = u, v
        path.close()
    return path


def original_drawings(source):
    p = {chr(c): clean(source['glyf'][name], chr(c))
         for c, name in source.getBestCmap().items()
         if source['glyf'][name].numberOfContours > 0}

    # Mirror matching bowls and rebuild uneven diagonals on centerlines.
    p['d'] = move(p['b'], 500, sx=-1)
    p['q'] = move(p['p'], 500, sx=-1)
    p['u'] = move(p['n'], 500, 500, -1, -1)
    p['K'] = join(p['I'], line((94, 350), (280, 350)),
                  line((392, 656), (280, 350), (392, 44)))
    p['k'] = join(p['I'], line((94, 250), (260, 250)),
                  line((400, 456), (260, 250), (400, 44)))
    for c, w, h in [('X', 446, 659), ('x', 332, 459)]:
        p[c] = join(line((94, 41), (w, h), width=82), line((94, h), (w, 41), width=82))
    p['Y'] = join(line((94, 656), (270, 322), (446, 656)), line((270, 322), (270, 44)))
    p['y'] = join(line((94, 456), (264, 24)), line((420, 456), (200, -156)))
    p['W'] = line((94, 656), (254, 44), (320, 44), (478, 418),
                  (636, 44), (702, 44), (862, 656))
    p['w'] = line((94, 456), (212, 44), (268, 44), (370, 302),
                  (472, 44), (528, 44), (646, 456))
    p['2'] = line((94, 568), (94, 656), (466, 656), (466, 486),
                  (94, 152), (94, 44), (466, 44))
    p['3'] = join(line((94, 656), (466, 656), (466, 400), (422, 350),
                       (466, 300), (466, 44), (94, 44)), line((182, 350), (422, 350)))
    p['6'] = join(frame(50, 0, 510, 440), line((94, 370), (256, 656)))
    p['7'] = line((94, 656), (466, 656), (466, 612), (146, 44))
    p['9'] = move(p['6'], 560, 700, -1, -1)
    p['/'] = line((94, 44), (298, 656))
    p['\\'] = move(p['/'], 392, sx=-1)
    p['?'] = join(line((94, 568), (94, 656), (358, 656), (358, 488),
                       (226, 366), (226, 266)), dot(226, 44))
    p['¿'] = move(p['?'], 452, 500, -1, -1)
    p['¡'] = move(p['!'], y=500, sy=-1)
    p['.'] = dot(94, 44)
    p[','] = line((94, -110), (144, 44))
    p[':'] = join(p['.'], dot(94, 456))
    p[';'] = join(p[','], dot(144, 456))
    p['…'] = join(*(dot(x, 44) for x in (94, 250, 406)))
    p['‘'] = line((94, 656), (144, 502))
    p['’'] = move(p[','], y=612)
    for c, single in [('“', '‘'), ('”', '’'), ('„', ',')]:
        p[c] = join(p[single], move(p[single], 162))
    for left, right in [('(', ')'), ('[', ']'), ('{', '}')]:
        p[right] = move(p[left], sum(p[left].bounds[::2]), sx=-1)
    for c, w in [('-', 264), ('–', 440), ('—', 704), ('−', 440)]:
        p[c] = line((94, 320), (w+6, 320))
    p['+'] = join(p['−'], line((270, 144), (270, 496)))
    p['×'] = join(line((130, 180), (410, 460)), line((130, 460), (410, 180)))
    p['÷'] = join(p['−'], dot(270, 144), dot(270, 496))
    p['='] = join(move(p['−'], y=88), move(p['−'], y=-88))
    return p


def symbols(p):
    # Signature squared rings even at small sizes (percent, degree and at).
    p['#'] = join(line((120, 44), (232, 656), width=76),
                  line((352, 44), (464, 656), width=76),
                  line((94, 242), (490, 242), width=76),
                  line((94, 458), (490, 458), width=76))
    p['$'] = join(p['S'], line((250, -64), (250, 764), width=66))
    p['%'] = join(frame(50, 424, 282, 700, 64), frame(366, 0, 598, 276, 64),
                  line((106, 40), (542, 660), width=80))
    p['‰'] = join(p['%'], frame(656, 0, 888, 276, 64))
    p['&'] = join(line((574, 44), (126, 500), (126, 656), (414, 656),
                       (414, 504), (94, 242), (94, 44), (364, 44), (582, 310),
                       width=84))
    p['@'] = join(frame(214, 156, 484, 526, 74),
                  line((447, 509), (447, 194), (604, 194), (604, 662),
                       (88, 662), (88, 0), (440, 0), width=76))
    p['*'] = join(*(line((240 - 176*cos(a), 512 - 176*sin(a)),
                         (240 + 176*cos(a), 512 + 176*sin(a)), width=72)
                    for a in (pi/2, pi/6, -pi/6)))
    p['<'] = line((422, 516), (94, 320), (422, 124))
    p['>'] = move(p['<'], 516, sx=-1)
    p['^'] = line((90, 420), (250, 660), (410, 420), width=80)
    p['|'] = line((94, -100), (94, 744))
    p['¦'] = join(line((94, -100), (94, 218)), line((94, 426), (94, 744)))
    p['~'] = line((88, 278), (184, 376), (374, 270), (470, 368), width=76)
    p['¬'] = line((94, 394), (446, 394), (446, 200))
    p['·'] = dot(94, 250)
    p['°'] = frame(50, 430, 320, 700, 68)
    p['±'] = join(move(p['+'], y=110), line((94, 44), (446, 44)))
    p['≠'] = join(p['='], line((168, 70), (372, 570), width=70))
    for sign, arrow in [('≤', '<'), ('≥', '>')]:
        p[sign] = join(move(p[arrow], y=96), line((94, 44), (422, 44)))
    p['≈'] = join(move(p['~'], y=102), move(p['~'], y=-102))
    p['∞'] = line((90, 188), (90, 452), (214, 452), (444, 188),
                  (568, 188), (568, 452), (444, 452), (214, 188), (90, 188), width=80)
    # Remaining public Mac Roman math characters.
    p['∂'] = join(frame(50, 0, 450, 446),
                  line((406, 356), (406, 510), (258, 656), (128, 656)))
    p['∑'] = line((488, 656), (94, 656), (356, 350), (94, 44), (488, 44))
    p['∏'] = join(line((94, 656), (566, 656)),
                  line((170, 656), (170, 44)), line((490, 656), (490, 44)))
    p['π'] = join(line((94, 456), (542, 456)), line((198, 456), (198, 44)),
                  line((438, 456), (438, 44), (542, 44)))
    p['∫'] = line((94, -156), (244, -156), (244, 700), (394, 700))
    p['Ω'] = line((94, 44), (256, 44), (256, 132), (116, 274), (116, 656),
                  (516, 656), (516, 274), (376, 132), (376, 44), (538, 44))
    p['√'] = line((94, 268), (170, 268), (286, 44), (490, 656), (644, 656))
    p['∆'] = line((94, 44), (318, 656), (542, 44), (94, 44))
    p['◊'] = line((94, 350), (298, 656), (502, 350), (298, 44), (94, 350))
    p['‹'] = line((244, 442), (94, 250), (244, 58))
    p['›'] = move(p['‹'], 338, sx=-1)
    for c, single in [('«', '‹'), ('»', '›')]:
        p[c] = join(p[single], move(p[single], 228))
    p['‚'] = p[',']
    p['′'] = p['’']
    p['″'] = p['”']
    p['†'] = join(p['I'], line((-80, 490), (268, 490)))
    p['‡'] = join(p['†'], line((-80, 210), (268, 210)))
    p['¶'] = join(box(50, 296, 320, 700), line((280, 656), (280, -56)),
                  line((280, 656), (440, 656), (440, -56)))
    p['§'] = join(line((398, 716), (96, 716), (96, 542), (398, 370),
                       (398, 158), width=76),
                  line((96, -16), (398, -16), (398, 158), (96, 330),
                       (96, 542), width=76))
    p['¢'] = join(p['c'], line((250, -72), (250, 572), width=70))
    p['£'] = join(line((94, 44), (458, 44)), line((174, 44), (174, 656), (450, 656)),
                  line((94, 328), (370, 328)))
    p['€'] = join(line((460, 656), (186, 656), (186, 44), (460, 44)),
                  line((88, 446), (396, 446), width=76), line((88, 254), (396, 254), width=76))
    p['¥'] = join(p['Y'], line((94, 320), (446, 320), width=68),
                  line((94, 166), (446, 166), width=68))
    p['ƒ'] = join(line((94, -130), (246, -130), (340, 656), (480, 656)),
                  line((130, 430), (434, 430)))
    p['¤'] = join(frame(154, 150, 494, 490, 78),
                  *(line((324+dx*126, 320+dy*126), (324+dx*228, 320+dy*228), width=76)
                    for dx in (-1, 1) for dy in (-1, 1)))
    for c, base in [('©', 'C'), ('®', 'R')]:
        p[c] = join(frame(50, 0, 716, 700, 66, 170), move(p[base], 202, 140, .72, .60))
    p['™'] = join(move(p['T'], y=344, sx=.56, sy=.51),
                  move(p['M'], 290, 344, .60, .51))
    p['⁄'] = line((86, 36), (534, 664), width=68)
    for i, c in enumerate('⁰¹²³⁴⁵⁶⁷⁸⁹'):
        p[c] = move(p[str(i)], y=354, sx=.56, sy=.495)
    for c, a, b in [('¼', '¹', '⁴'), ('½', '¹', '²'), ('¾', '³', '⁴')]:
        p[c] = join(p[a], move(p['⁄'], 0 if a == '¹' else 126),
                    move(p[b], 356 if a == '¹' else 482, -354))
    p['→'] = join(line((94, 320), (674, 320)), line((456, 548), (684, 320), (456, 92)))
    p['←'] = move(p['→'], 778, sx=-1)
    p['↔'] = join(p['→'], p['←'])
    p['↑'] = p['→'].transform(0, 1, -1, 0, 640, -50)
    p['↓'] = move(p['↑'], y=678, sy=-1)
    for c in '↗↖↘↙':
        arrow = join(line((94, 88), (548, 542)), line((236, 552), (558, 552), (558, 230)))
        p[c] = move(arrow, y=640 if c in '↘↙' else 0, sx=-1 if c in '↖↙' else 1,
                    sy=-1 if c in '↘↙' else 1)


def letters(p):
    p['ı'] = line((94, 44), (94, 456))
    p['ȷ'] = line((94, -156), (318, -156), (318, 456))
    p['æ'] = join(p['a'], move(p['e'], 312))
    p['Æ'] = join(line((94, 44), (352, 656), (448, 656)),
                  line((184, 244), (448, 244)), move(p['E'], 354))
    for c, a, b in [('Œ', 'O', 'E'), ('œ', 'o', 'e')]:
        p[c] = join(p[a], move(p[b], 312))
    p['Ø'] = join(p['O'], line((66, -10), (434, 710), width=68))
    p['ø'] = join(p['o'], line((58, -12), (442, 512), width=68))
    p['Ð'] = join(p['D'], line((-4, 350), (240, 350), width=78))
    p['Đ'] = p['Ð']
    p['ð'] = join(p['o'], line((406, 398), (166, 710), width=82),
                  line((144, 538), (398, 710), width=68))
    p['đ'] = join(p['d'], line((232, 602), (520, 602), width=70))
    p['Þ'] = join(p['I'], frame(50, 158, 450, 550))
    p['þ'] = join(p['b'], move(p['I'], y=-200))
    p['ß'] = line((94, 44), (94, 656), (400, 656), (400, 476),
                  (250, 362), (438, 268), (438, 44), (256, 44))
    p['ẞ'] = line((94, 44), (94, 656), (484, 656), (330, 390), (500, 308),
                  (500, 44), (258, 44))
    p['Ħ'] = join(p['H'], line((-18, 526), (518, 526), width=68))
    p['ħ'] = join(p['h'], line((-12, 602), (244, 602), width=68))
    p['Ł'] = join(move(p['L'], 70), line((18, 276), (344, 448), width=76))
    p['ł'] = join(move(p['l'], 70), line((34, 278), (294, 434), width=76))
    p['Ĳ'] = join(p['I'], move(p['J'], 182))
    p['ĳ'] = join(p['i'], move(p['j'], 180))
    p['ĸ'] = join(p['ı'], line((94, 250), (260, 250)),
                  line((400, 456), (260, 250), (400, 44)))
    p['Ŀ'] = join(p['L'], dot(322, 350))
    p['ŀ'] = join(p['l'], dot(282, 350))
    p['ŉ'] = join(p['’'], move(p['n'], 206))
    p['Ŋ'] = join(p['N'], line((450, 44), (450, -156), (246, -156)))
    p['ŋ'] = join(p['n'], line((406, 44), (406, -156), (202, -156)))
    p['Ŧ'] = join(p['T'], line((140, 330), (360, 330), width=74))
    p['ŧ'] = join(p['t'], line((148, 258), (352, 258), width=74))
    p['ſ'] = line((94, 44), (94, 656), (258, 656))
    p['µ'] = join(p['u'], move(p['ı'], y=-200))
    for c, base in [('ª', 'a'), ('º', 'o')]:
        p[c] = join(move(p[base], y=370, sx=.7, sy=.66), line((68, 260), (282, 260), width=64))
    for c, base in [('ﬁ', 'i'), ('ﬂ', 'l')]:
        p[c] = join(p['f'], move(p[base], 474))


def accents():
    acute = line((-48, 588), (48, 684), width=72)
    caron = line((-98, 680), (0, 586), (98, 680), width=72)
    return {
        '\u0300': move(acute, sx=-1),
        '\u0301': acute,
        '\u0302': move(caron, y=1266, sy=-1),
        '\u0303': line((-142, 586), (-68, 674), (68, 586), (142, 674), width=68),
        '\u0304': line((-108, 614), (108, 614), width=72),
        '\u0306': line((-102, 678), (-66, 586), (66, 586), (102, 678), width=70),
        '\u0307': dot(0, 630),
        '\u0308': join(dot(-96, 630), dot(96, 630)),
        '\u030a': frame(-96, 546, 96, 738, 58, 70),
        '\u030b': join(move(acute, -84), move(acute, 84)),
        '\u030c': caron,
        '\u0326': line((26, -82), (-26, -196), width=62),
        '\u0327': line((18, 18), (-42, -84), (48, -84), (48, -176),
                       (-66, -176), width=60),
        '\u0328': line((48, 12), (-42, -88), (-42, -164), (62, -164), width=64),
    }
