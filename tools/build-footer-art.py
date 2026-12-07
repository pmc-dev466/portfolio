#!/usr/bin/env python3
"""Genera assets/footer-art.svg: el paseo de Cádiz dibujado a línea.

Sin dependencias. El dibujo es determinista (semilla fija), así que
regenerarlo sin tocar nada produce el mismo archivo. Los colores no van
aquí: cada pieza lleva una clase y styles.css decide la paleta de día
(tema claro) y de noche (tema oscuro).

    python tools/build-footer-art.py
"""
import math
import random
from pathlib import Path

random.seed(1812)  # la Pepa
W, H = 1400, 300
BASE = 196          # suelo del paseo
OUT = Path(__file__).resolve().parent.parent / 'assets' / 'footer-art.svg'

o = []
A = o.append


def j(v=0.7):
    return random.uniform(-v, v)


def f(n):
    return f'{n:.1f}'.rstrip('0').rstrip('.')


# ── Primitivas con trazo «a mano» ─────────────────────────────────
def seg(x1, y1, x2, y2, wob=0.7):
    mx, my = (x1 + x2) / 2 + j(wob), (y1 + y2) / 2 + j(wob)
    return f'M{f(x1+j(.3))} {f(y1+j(.3))}Q{f(mx)} {f(my)} {f(x2+j(.3))} {f(y2+j(.3))}'


def line(x1, y1, x2, y2, cls='l', wob=0.7):
    A(f'<path class="{cls}" d="{seg(x1, y1, x2, y2, wob)}"/>')


def poly(pts, cls='b', close=True, wob=0.6):
    pts = [(x + j(.3), y + j(.3)) for x, y in pts]
    d = f'M{f(pts[0][0])} {f(pts[0][1])}'
    seq = pts[1:] + ([pts[0]] if close else [])
    prev = pts[0]
    for x, y in seq:
        mx, my = (prev[0] + x) / 2 + j(wob), (prev[1] + y) / 2 + j(wob)
        d += f'Q{f(mx)} {f(my)} {f(x)} {f(y)}'
        prev = (x, y)
    A(f'<path class="{cls}" d="{d}{"Z" if close else ""}"/>')


def rect(x, y, w, h, cls='b'):
    poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], cls)


def hatch(x, y, w, h, step=3.2, cls='h'):
    """Rayado diagonal recortado a mano dentro del rectángulo."""
    d = ''
    k = -h
    while k < w:
        x1, y1 = x + max(k, 0), y + (0 if k >= 0 else -k)
        x2, y2 = x + min(k + h, w), y + (h if k + h <= w else h - (k + h - w))
        if x2 - x1 > 0.8:
            d += seg(x1, y1, x2, y2, .3)
        k += step
    if d:
        A(f'<path class="{cls}" d="{d}"/>')


def arch(x, y, w, h, cls='b'):
    """Hueco con arco de medio punto; (x, y) es la esquina inferior izquierda."""
    r = w / 2
    A(f'<path class="{cls}" d="M{f(x)} {f(y)}V{f(y-h+r)}A{f(r)} {f(r)} 0 0 1 {f(x+w)} {f(y-h+r)}V{f(y)}"/>')


# ── Piezas ────────────────────────────────────────────────────────
def window(x, y, kind, lit):
    wc = 'win lit' if lit else 'win'
    if kind == 'shutter':
        rect(x, y, 10, 15, wc)
        rect(x - 5, y, 4.5, 15, 'b')
        rect(x + 10.5, y, 4.5, 15, 'b')
        A('<path class="d" d="' + ''.join(seg(x - 5, y + k, x - .5, y + k, .2) + seg(x + 10.5, y + k, x + 15, y + k, .2) for k in range(3, 15, 3)) + '"/>')
        line(x - 6, y - 1.5, x + 16, y - 1.5)
    elif kind == 'balcony':
        rect(x, y - 3, 11, 19, wc)
        line(x + 5.5, y - 3, x + 5.5, y + 16, 'd')
        line(x - 4, y + 17, x + 15, y + 17)
        line(x - 4, y + 10, x + 15, y + 10)
        A('<path class="d" d="' + ''.join(seg(x - 4 + k * 2.4, y + 10, x - 4 + k * 2.4, y + 17, .1) for k in range(9)) + '"/>')
        if random.random() < .7:   # macetas con geranios
            for px in (x - 2, x + 9):
                A(f'<path class="b" d="M{f(px)} {f(y+10)}h5l-1 -3h-3z"/>')
                A(f'<circle class="leaf" cx="{f(px+1.5)}" cy="{f(y+5.6)}" r="1.6"/><circle class="flower" cx="{f(px+3.4)}" cy="{f(y+5)}" r="1.4"/>')
    else:   # reja
        rect(x, y, 10, 13, wc)
        A('<path class="d" d="' + ''.join(seg(x + k, y, x + k, y + 13, .1) for k in (2.5, 5, 7.5)) + '"/>')
        line(x - 1.5, y + 14, x + 11.5, y + 14)


def roof_bits(x, w, y, mirador):
    # pretil de azotea con remate
    line(x - 2, y, x + w + 2, y)
    line(x - 2, y - 3, x + w + 2, y - 3)
    line(x - 2, y - 3, x - 2, y)
    line(x + w + 2, y - 3, x + w + 2, y)
    if mirador:
        tw = 16
        tx = x + random.choice([6, w - tw - 6])
        th = random.choice([18, 22, 26])
        rect(tx, y - 3 - th, tw, th)
        hatch(tx + tw - 4, y - 3 - th, 4, th)
        line(tx - 2, y - 3 - th, tx + tw + 2, y - 3 - th)
        line(tx - 2, y - 6 - th, tx + tw + 2, y - 6 - th)
        arch(tx + 5, y - 7, 6, 11, 'win lit' if random.random() < .5 else 'win')
        A(f'<path class="d" d="M{f(tx)} {f(y-6-th)}' + ''.join(f'm4 0v-4m0 4' for _ in range(4)) + '"/>')
    else:
        r = random.random()
        if r < .35:   # tendedero
            px = x + 6
            line(px, y - 3, px, y - 16, 'd')
            line(px + 26, y - 3, px + 26, y - 16, 'd')
            A(f'<path class="d" d="M{f(px)} {f(y-15)}q13 4 26 0"/>')
            for k, c in enumerate(['cloth-a', 'cloth-b', 'cloth-a']):
                cx = px + 4 + k * 7
                A(f'<path class="{c} sway" d="M{f(cx)} {f(y-14)}h5v{random.choice([6,8,9])}h-5z"/>')
        elif r < .6:  # antena y chimenea
            ax = x + w - 10
            line(ax, y - 3, ax, y - 22, 'd')
            A(f'<path class="d" d="M{f(ax-7)} {f(y-18)}h14M{f(ax-5)} {f(y-14)}h10"/>')
            rect(x + 8, y - 10, 6, 7)
        else:         # macetas en la azotea
            for k in range(3):
                px = x + 8 + k * 9
                A(f'<path class="b" d="M{f(px)} {f(y-3)}h6l-1 -4h-4z"/><circle class="leaf" cx="{f(px+3)}" cy="{f(y-9)}" r="2.6"/>')


def house(x, w, h, mirador=False, shop=None):
    y = BASE - h
    rect(x, y, w, h)
    hatch(x + w - 7, y + 4, 7, h - 4)          # sombra lateral
    line(x - 1, y + 5, x + w + 1, y + 5, 'd')  # imposta
    roof_bits(x, w, y, mirador)
    # zócalo
    line(x, BASE - 9, x + w, BASE - 9, 'd')
    hatch(x, BASE - 9, w - 7, 9, 5.5, 'hh')
    floors = max(1, int((h - 34) // 26))
    cols = max(1, int((w - 8) // 24))
    gap = (w - cols * 11) / (cols + 1)
    kind = random.choice(['shutter', 'balcony', 'balcony', 'grille'])
    for r in range(floors):
        wy = y + 14 + r * 26
        for c in range(cols):
            window(x + gap + c * (11 + gap), wy, kind if r else random.choice(['balcony', 'shutter']), random.random() < .45)
    # planta baja
    if shop:
        sw = min(w - 10, 46)
        sx = x + (w - sw) / 2
        aw_y = BASE - 30
        # toldo a rayas
        A(f'<path class="awning" d="M{f(sx-3)} {f(aw_y)}h{f(sw+6)}l-4 9h{f(-sw+2)}z"/>')
        A('<path class="aw-stripe" d="' + ''.join(f'M{f(sx-1+k*6)} {f(aw_y)}l-1.2 9h3l1.2 -9z' for k in range(int(sw // 6) + 1)) + '"/>')
        rect(sx, aw_y + 9, sw, BASE - aw_y - 9, 'win lit')
        line(sx + sw / 2, aw_y + 9, sx + sw / 2, BASE, 'd')
    else:
        dx = x + w / 2 - 6 + random.choice([-w / 4, 0, w / 4])
        arch(dx, BASE, 12, 22)
        line(dx + 6, BASE - 16, dx + 6, BASE, 'd')
        A(f'<path class="d" d="M{f(dx-2)} {f(BASE)}h16"/>')


def palm(x, h, lean=1):
    top_x, top_y = x + 8 * lean, BASE - h
    d = f'M{x} {BASE}Q{f(x+2*lean)} {f(BASE-h/2)} {f(top_x)} {f(top_y)}'
    A(f'<path class="l" d="{d}"/><path class="l" d="M{x+3} {BASE}Q{f(x+5*lean)} {f(BASE-h/2)} {f(top_x+2)} {f(top_y)}"/>')
    rings = ''
    for k in range(4, int(h) - 4, 5):
        t = k / h
        cx = (1 - t) ** 2 * x + 2 * (1 - t) * t * (x + 2 * lean) + t * t * top_x
        cy = BASE - k
        rings += f'M{f(cx)} {f(cy)}l3 -1'
    A(f'<path class="d" d="{rings}"/>')
    A('<g class="palm-top">')
    for ang, ln in [(-160, 30), (-130, 28), (-100, 22), (-70, 24), (-40, 30), (-15, 26), (-185, 24), (10, 20)]:
        a = math.radians(ang)
        ex, ey = top_x + 1 + math.cos(a) * ln, top_y + math.sin(a) * ln * .6 + ln * .45
        cx, cy = top_x + 1 + math.cos(a) * ln * .5, top_y + math.sin(a) * ln * .6 - 4
        A(f'<path class="l" d="M{f(top_x+1)} {f(top_y)}Q{f(cx)} {f(cy)} {f(ex)} {f(ey)}"/>')
        leaf = ''
        for s in range(2, 9):
            t = s / 9
            px = (1 - t) ** 2 * (top_x + 1) + 2 * (1 - t) * t * cx + t * t * ex
            py = (1 - t) ** 2 * top_y + 2 * (1 - t) * t * cy + t * t * ey
            leaf += f'M{f(px)} {f(py)}l{f(math.cos(a+1.2)*4)} {f(abs(math.sin(a+1.2))*4+1)}'
        A(f'<path class="d" d="{leaf}"/>')
    A('</g>')


def lamp(x):
    A(f'<circle class="glow" cx="{x}" cy="{BASE-37}" r="14"/>')
    A(f'<path class="l" d="M{x} {BASE}v-30M{x-3} {BASE}h6M{x-1.5} {BASE-12}h3"/>')
    A(f'<path class="b" d="M{x-5} {BASE-31}h10l-2 -8h-6z"/><path class="lampglass" d="M{x-3} {BASE-32}h6l-1.3 -5.5h-3.4z"/>')
    A(f'<path class="l" d="M{x-3} {BASE-39}q3 -4 6 0M{x} {BASE-43}v-2"/>')


# ── Cielo ─────────────────────────────────────────────────────────
A('<g class="stars">' + ''.join(
    f'<circle class="star s{random.randint(0,2)}" cx="{random.randint(10,W-10)}" cy="{random.randint(8,110)}" r="{random.choice([0.6,0.8,1,1.2])}"/>'
    for _ in range(70)) + '</g>')
A('<g class="sun"><circle class="sun-disc" cx="1010" cy="58" r="22"/>' + ''.join(
    f'<path class="sun-ray" d="M{f(1010+math.cos(a)*28)} {f(58+math.sin(a)*28)}L{f(1010+math.cos(a)*35)} {f(58+math.sin(a)*35)}"/>'
    for a in [k * math.pi / 8 for k in range(16)]) + '</g>')
A('<g class="moon"><circle class="moon-disc" cx="1010" cy="58" r="18"/><circle class="moon-cut" cx="1019" cy="52" r="16"/></g>')
for cx, cy, s in [(150, 46, 1), (560, 30, .8), (1230, 70, 1.1)]:
    A(f'<g class="cloud" transform="translate({cx} {cy}) scale({s})">'
      '<path class="cloud-body" d="M0 14h70a10 10 0 0 0-6-16a14 14 0 0 0-26-6a12 12 0 0 0-22 6a9 9 0 0 0-16 16z"/>'
      '<path class="d" d="M14 8q8 -3 14 2M38 4q8 -2 12 4"/></g>')
A('<g class="gulls">' + ''.join(
    f'<path class="gull g{i}" d="M{x} {y}q5 -7 10 -1q5 -6 10 1"/>'
    for i, (x, y) in enumerate([(340, 70), (362, 58), (384, 74), (1120, 96), (1140, 86), (700, 40)])) + '</g>')

# ── Ciudad ────────────────────────────────────────────────────────
palm(22, 70, 1)
palm(66, 84, -1)
x = 96
for w, h, m, shop in [(62, 78, True, None), (52, 64, False, 'BAR'), (70, 96, True, None),
                      (48, 70, False, None), (66, 86, False, 'ULTRAMARINOS'), (54, 104, True, None),
                      (60, 72, False, None)]:
    house(x, w, h, m, shop)
    x += w
# Catedral
cx0 = x + 34
cw = 190
A(f'<g class="cathedral">')
rect(cx0, BASE - 92, cw, 92)
hatch(cx0 + cw - 10, BASE - 88, 10, 88)
for k in range(5):   # pilastras
    px = cx0 + 12 + k * (cw - 24) / 4
    line(px, BASE - 88, px, BASE, 'd')
    line(px + 4, BASE - 88, px + 4, BASE, 'd')
line(cx0 - 3, BASE - 92, cx0 + cw + 3, BASE - 92)
line(cx0 - 3, BASE - 86, cx0 + cw + 3, BASE - 86)
A('<path class="d" d="' + ''.join(f'M{f(cx0+2+k*5.4)} {f(BASE-92)}v-6' for k in range(int(cw / 5.4) + 1)) + f'M{cx0-3} {BASE-98}h{cw+6}"/>')
arch(cx0 + cw / 2 - 13, BASE, 26, 46)
arch(cx0 + cw / 2 - 9, BASE, 18, 38, 'win lit')
line(cx0 + cw / 2, BASE - 29, cx0 + cw / 2, BASE, 'd')
A(f'<ellipse class="win lit" cx="{f(cx0+cw/2)}" cy="{BASE-66}" rx="9" ry="11"/>')
for px in (cx0 + 30, cx0 + 52, cx0 + cw - 62, cx0 + cw - 40):
    arch(px, BASE - 40, 10, 22, 'win lit' if random.random() < .6 else 'win')
# tambor y cúpula
dx = cx0 + cw / 2
rect(dx - 46, BASE - 118, 92, 20)
A('<path class="d" d="' + ''.join(f'M{f(dx-40+k*10)} {f(BASE-102)}v-12' for k in range(9)) + '"/>')
A(f'<path class="dome" d="M{f(dx-50)} {f(BASE-118)}C{f(dx-50)} {f(BASE-160)} {f(dx+50)} {f(BASE-160)} {f(dx+50)} {f(BASE-118)}Z"/>')
tiles = ''
for row in range(1, 6):
    yy = BASE - 118 - row * 6.2
    half = 50 * math.sqrt(max(0, 1 - (row * 6.2 / 33) ** 2))
    n = int(half * 2 / 7)
    for k in range(n):
        tx = dx - half + 3.5 + k * (half * 2 / n)
        tiles += f'M{f(tx-3)} {f(yy+3)}q3 4 6 0'
A(f'<path class="tile" d="{tiles}"/>')
for k in range(-4, 5):   # nervios
    A(f'<path class="l" d="M{f(dx+k*11)} {f(BASE-118)}Q{f(dx+k*7)} {f(BASE-146)} {f(dx)} {f(BASE-152)}"/>')
rect(dx - 8, BASE - 166, 16, 14)
arch(dx - 3, BASE - 154, 6, 9, 'win lit')
A(f'<path class="dome" d="M{f(dx-9)} {f(BASE-166)}q9 -12 18 0z"/><path class="l" d="M{f(dx)} {f(BASE-172)}v-10M{f(dx-3.5)} {f(BASE-178)}h7"/>')
# torres
for tx in (cx0 - 14, cx0 + cw - 14):
    rect(tx, BASE - 150, 28, 150)
    hatch(tx + 22, BASE - 146, 6, 146)
    for yy in (BASE - 150, BASE - 112, BASE - 70):
        line(tx - 3, yy, tx + 31, yy)
        line(tx - 3, yy + 5, tx + 31, yy + 5, 'd')
    arch(tx + 8, BASE - 120, 12, 24, 'win')
    A(f'<path class="bell" d="M{tx+10.5} {BASE-123}q3.5 -10 7 0z"/>')
    arch(tx + 9, BASE - 82, 10, 18, 'win lit' if tx > cx0 else 'win')
    A(f'<path class="dome" d="M{tx-2} {BASE-150}C{tx-2} {BASE-172} {tx+30} {BASE-172} {tx+30} {BASE-150}Z"/>')
    A(f'<path class="tile" d="M{tx+4} {BASE-156}q3 4 6 0M{tx+11} {BASE-156}q3 4 6 0M{tx+18} {BASE-156}q3 4 6 0M{tx+8} {BASE-162}q3 4 6 0M{tx+15} {BASE-162}q3 4 6 0"/>')
    A(f'<path class="l" d="M{tx+14} {BASE-166}v-12M{tx+11} {BASE-174}h6"/>')
A('</g>')
x = cx0 + cw + 34
for w, h, m, shop in [(56, 70, False, None), (68, 92, True, None), (50, 62, False, 'CAFÉ'),
                      (64, 80, True, None), (52, 100, False, None), (60, 68, True, None)]:
    house(x, w, h, m, shop)
    x += w
# Torre vigía
tx = x + 10
rect(tx, BASE - 140, 30, 140)
hatch(tx + 23, BASE - 136, 7, 136)
for yy in (BASE - 140, BASE - 96, BASE - 52):
    line(tx - 3, yy, tx + 33, yy)
A(f'<path class="d" d="M{tx-3} {BASE-140}' + ''.join('m5 0v-5m0 5' for _ in range(7)) + f'M{tx-3} {BASE-145}h36"/>')
for yy in (BASE - 130, BASE - 86, BASE - 42):
    window(tx + 10, yy, 'grille', random.random() < .5)
palm(x + 66, 78, 1)
palm(x + 104, 66, -1)

# ── Paseo: farolas, balaustrada y muralla ─────────────────────────
for lx in range(130, W, 170):
    lamp(lx)
line(0, BASE, W, BASE)
line(0, BASE + 3, W, BASE + 3, 'd')
bal = ''
for bx in range(3, W, 7):
    bal += f'M{bx} {BASE+5}c-2 2 -2 4 0 5c2 2 2 4 0 6'
A(f'<path class="d" d="{bal}"/>')
line(0, BASE + 16, W, BASE + 16)
line(0, BASE + 19, W, BASE + 19, 'd')
# sillares de la muralla
stones = ''
for r, yy in enumerate(range(BASE + 19, BASE + 43, 8)):
    stones += f'M0 {yy+8}H{W}'
    for bx in range(-20 + (r % 2) * 14, W, 28):
        stones += f'M{bx} {yy}v8'
A(f'<path class="d" d="{stones}"/>')
hatch(0, BASE + 19, W, 24, 9, 'hh')
# rocas al pie
rocks = ''
rx = -10
while rx < W:
    rw = random.randint(14, 34)
    rh = random.randint(5, 10)
    rocks += f'M{rx} {BASE+46}q{f(rw*.2)} {-rh} {f(rw*.5)} {-rh}t{f(rw*.5)} {rh}'
    rx += rw - 4
A(f'<path class="rock" d="{rocks}"/>')
line(0, BASE + 46, W, BASE + 46)

# ── Personas ──────────────────────────────────────────────────────
def wheel(cx, cy):
    s = ''.join(f'M{f(cx)} {f(cy)}l{f(math.cos(a)*5.5)} {f(math.sin(a)*5.5)}' for a in [k * math.pi / 4 for k in range(8)])
    return f'<circle class="l" cx="{cx}" cy="{cy}" r="6"/><path class="d spin" d="{s}"/>'


A(f'<g class="cyclist">{wheel(0, BASE-6)}{wheel(20, BASE-6)}'
  f'<path class="l" d="M0 {BASE-6}l7 -10h10l3 10M7 {BASE-16}l4 10h6M17 {BASE-16}l-1 -5h4M10 {BASE-17}l-1.5 -3h4"/>'
  f'<path class="l" d="M11 {BASE-20}l4 -12l5 5M15 {BASE-32}l-3 9l2 7"/><circle class="head" cx="15" cy="{BASE-36}" r="3.4"/>'
  f'<path class="flower" d="M12 {BASE-28}h6v-7h-6z"/></g>')
A(f'<g class="walker"><circle class="head" cx="0" cy="{BASE-34}" r="3.4"/>'
  f'<path class="b" d="M-4 {BASE-30}h8l1 14h-10z"/><path class="l leg1" d="M-2 {BASE-16}l-2 16"/><path class="l leg2" d="M2 {BASE-16}l2 16"/>'
  f'<path class="d" d="M4 {BASE-26}q10 8 12 18"/>'
  f'<path class="b" d="M12 {BASE-8}h10l2 -4l2 2l-1 3v7M14 {BASE-8}v8M22 {BASE-8}v8"/><path class="l" d="M12 {BASE-8}l-3 -3"/></g>')
# pescador sentado en la muralla con caña
A(f'<g class="fisher"><circle class="head" cx="560" cy="{BASE+5}" r="3.4"/>'
  f'<path class="b" d="M556 {BASE+9}h8v8h-8z"/><path class="l" d="M558 {BASE+17}v8M563 {BASE+17}v8"/>'
  f'<path class="l" d="M564 {BASE+11}l26 -22"/><path class="d line-bob" d="M590 {BASE-11}Q600 {BASE+30} 604 {BASE+62}"/></g>')
# pareja en banco
A(f'<g><path class="l" d="M300 {BASE}v-7h26v7M298 {BASE-7}h30M300 {BASE-13}h26"/>'
  f'<circle class="head" cx="306" cy="{BASE-21}" r="3.2"/><circle class="head" cx="318" cy="{BASE-21}" r="3.2"/>'
  f'<path class="b" d="M302 {BASE-17}h8v10h-8zM314 {BASE-17}h8v10h-8z"/></g>')

# ── Mar ───────────────────────────────────────────────────────────
waves = []
for r in range(5):
    y = BASE + 58 + r * 10
    x0 = random.randint(-80, 20)
    while x0 < W:
        n = random.randint(2, 6)
        amp = 2.4 - r * .25
        waves.append(f'<path class="wave w{r}" d="M{x0} {y}' + f'q6 {-amp} 12 0t12 0' * n + '"/>')
        x0 += n * 24 + random.randint(30, 120)
A('<g class="waves">' + ''.join(waves) + '</g>')
A('<g class="moonpath">' + ''.join(f'<path class="moonlight" d="M{1000+random.randint(-30,30)} {BASE+56+k*7}h{random.randint(8,26)}"/>' for k in range(7)) + '</g>')
# barca de pesca con remos
A(f'<g class="boat"><path class="b" d="M0 {BASE+70}h52q-4 10 -12 11h-30q-8 -1 -10 -11z"/>'
  f'<path class="hull" d="M3 {BASE+74}h46"/><path class="d" d="M8 {BASE+77}h36"/>'
  f'<circle class="head" cx="24" cy="{BASE+60}" r="3.2"/><path class="b" d="M20 {BASE+64}h8v6h-8z"/>'
  f'<path class="l oar" d="M20 {BASE+66}l-18 12M28 {BASE+66}l18 12"/></g>')
# velero lejano
A(f'<g class="sail"><path class="b" d="M0 {BASE+60}h26l-4 5h-18z"/><path class="b" d="M12 {BASE+60}v-24l12 22z"/><path class="b" d="M11 {BASE+58}v-18l-8 18z"/></g>')
# faro (San Sebastián) sobre un islote, al fondo a la derecha
L = 1328
A(f'<g class="lighthouse"><path class="rock" d="M{L-34} {BASE+72}q10 -10 22 -9q12 -6 26 -1q14 0 20 10z"/>'
  f'<path class="b" d="M{L-8} {BASE+64}l3 -40h10l3 40z"/><path class="d" d="M{L-6.5} {BASE+52}h13M{L-5.5} {BASE+40}h11"/>'
  f'<path class="b" d="M{L-7} {BASE+24}h14v-8h-14z"/><path class="lampglass blink" d="M{L-5} {BASE+23}h10v-6h-10z"/>'
  f'<path class="b" d="M{L-8} {BASE+16}q8 -9 16 0z"/><circle class="glow" cx="{L}" cy="{BASE+20}" r="13"/></g>')

svg = (f'<svg xmlns="http://www.w3.org/2000/svg" class="footer-art" viewBox="0 0 {W} {H}" '
       f'preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">' + ''.join(o) + '</svg>\n')
OUT.write_text(svg, encoding='utf-8')
print(f'{OUT.relative_to(OUT.parent.parent)}: {len(svg)/1024:.1f} KB')
