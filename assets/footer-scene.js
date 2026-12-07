/**
 * Footer: el Campo del Sur de Cádiz, dibujado en canvas e interactivo.
 *
 * - El cielo sigue la posición real del sol (y una luna aproximada) en
 *   Cádiz a la hora elegida; por defecto, la hora actual. El control de
 *   hora de debajo permite recorrer el día.
 * - Capas con paralaje que siguen al ratón.
 * - Clic o toque: encender y apagar ventanas, tocar las campanas de la
 *   catedral, encender el faro, espantar las gaviotas. La barca sigue al
 *   cursor. Los sonidos usan window.Sfx (apagados salvo que se activen).
 * - Solo anima mientras el footer está en pantalla y la pestaña visible;
 *   con «reducir movimiento» pinta un fotograma fijo y repinta al
 *   interactuar.
 *
 * Todo el dibujo es procedimental con un generador pseudoaleatorio de
 * semilla fija: la escena es siempre la misma. Sin dependencias.
 */
(function () {
  'use strict';

  const box = document.getElementById('footer-scene');
  if (!box || !document.createElement('canvas').getContext) return;

  /* ── Mundo ─────────────────────────────────────────────────────── */
  const W = 1600, H = 360;
  const BASE = 232;          // suelo del paseo
  const SEA = 278;           // línea del agua al pie de la muralla
  const LAT = 36.53, LON = -6.30;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const INK = '#3a322b';
  const FACADES = ['#f4ecdc', '#f3dfb4', '#ecd6c4', '#e2eaea', '#f6f1e7', '#ead9bb', '#f0d39f', '#e6e0ef'];
  const SHUTTERS = ['#6f9a86', '#5f86a3', '#8aa66f', '#5f86a3'];

  /* Generador con semilla: mulberry32 */
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function mix(c1, c2, t) {
    const p = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    const a = p(c1), b = p(c2);
    return 'rgb(' + a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',') + ')';
  }

  /* ── Trazo a mano ──────────────────────────────────────────────── */
  let R = rng(1);
  const jit = v => (R() - 0.5) * 2 * v;

  function wpath(ctx, pts, close) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0] + jit(0.3), pts[0][1] + jit(0.3));
    const seq = close ? pts.slice(1).concat([pts[0]]) : pts.slice(1);
    let prev = pts[0];
    seq.forEach(function (p) {
      const mx = (prev[0] + p[0]) / 2 + jit(0.5), my = (prev[1] + p[1]) / 2 + jit(0.5);
      ctx.quadraticCurveTo(mx, my, p[0] + jit(0.3), p[1] + jit(0.3));
      prev = p;
    });
    if (close) ctx.closePath();
  }

  function shape(ctx, pts, fill, stroke, lw) {
    wpath(ctx, pts, true);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== false) { ctx.strokeStyle = stroke || INK; ctx.lineWidth = lw || 1.2; ctx.stroke(); }
  }

  function rect(ctx, x, y, w, h, fill, stroke, lw) {
    shape(ctx, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, stroke, lw);
  }

  function line(ctx, x1, y1, x2, y2, color, lw) {
    wpath(ctx, [[x1, y1], [x2, y2]], false);
    ctx.strokeStyle = color || INK; ctx.lineWidth = lw || 1; ctx.stroke();
  }

  /* Contorno de arco de medio punto cerrado: hueco completo, no una «U» */
  function archPath(ctx, x, y, w, h) {
    const r = w / 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - h + r);
    ctx.arc(x + r, y - h + r, r, Math.PI, 0);
    ctx.lineTo(x + w, y);
    ctx.closePath();
  }

  function hatch(ctx, x, y, w, h, step, color) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = color || 'rgba(58,50,43,0.22)'; ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let k = -h; k < w; k += step) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
    ctx.stroke();
    ctx.restore();
  }

  /* ── Elementos interactivos registrados al dibujar ─────────────── */
  const windows = [];       // {x, y, w, h, arch, lit, layer}
  let bells = [];           // {x, y, swing}
  let lighthouse = null;    // {x, y, on, angle}

  /* ── Ventanas ──────────────────────────────────────────────────── */
  const GLASS = '#a9c0cc';

  function glassPanes(ctx, x, y, w, h, cols, rows) {
    ctx.strokeStyle = INK; ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let c = 1; c < cols; c++) { ctx.moveTo(x + w * c / cols, y); ctx.lineTo(x + w * c / cols, y + h); }
    for (let r = 1; r < rows; r++) { ctx.moveTo(x, y + h * r / rows); ctx.lineTo(x + w, y + h * r / rows); }
    ctx.stroke();
    /* reflejo */
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 2, y + h * 0.45); ctx.lineTo(x + w * 0.45, y + 2); ctx.stroke();
  }

  function sashWindow(ctx, x, y, w, h, shutter, layer) {
    /* jambas y dintel en relieve */
    rect(ctx, x - 3, y - 4, w + 6, h + 6, 'rgba(255,255,255,0.55)', INK, 0.9);
    rect(ctx, x, y, w, h, GLASS, INK, 1);
    glassPanes(ctx, x, y, w, h, 2, 3);
    windows.push({ x: x, y: y, w: w, h: h, lit: false, layer: layer });
    /* alféizar */
    rect(ctx, x - 5, y + h + 2, w + 10, 3, '#efe7d7', INK, 0.9);
    if (shutter) {
      [[x - 3 - w / 2 - 1, y - 2], [x + w + 4, y - 2]].forEach(function (p) {
        rect(ctx, p[0], p[1], w / 2, h + 3, shutter, INK, 0.9);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.6; ctx.beginPath();
        for (let k = p[1] + 3; k < p[1] + h + 2; k += 2.6) { ctx.moveTo(p[0] + 1.5, k); ctx.lineTo(p[0] + w / 2 - 1.5, k); }
        ctx.stroke();
      });
    }
  }

  function balconyWindow(ctx, x, y, w, h, shutter, layer) {
    rect(ctx, x - 3, y - 5, w + 6, h + 5, 'rgba(255,255,255,0.55)', INK, 0.9);
    rect(ctx, x, y, w, h, GLASS, INK, 1);
    glassPanes(ctx, x, y, w, h, 2, 4);
    windows.push({ x: x, y: y, w: w, h: h, lit: false, layer: layer });
    if (shutter) {
      rect(ctx, x - w / 2 - 4, y - 3, w / 2, h + 3, shutter, INK, 0.9);
      rect(ctx, x + w + 4, y - 3, w / 2, h + 3, shutter, INK, 0.9);
    }
    /* balcón de forja: losa, barandal, barrotes y rizos */
    const bx = x - 8, bw = w + 16, by = y + h;
    rect(ctx, bx - 2, by, bw + 4, 4, '#e9e1d1', INK, 1);
    line(ctx, bx, by - 13, bx + bw, by - 13, INK, 1.4);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.beginPath();
    for (let k = bx; k <= bx + bw + 0.1; k += 3) { ctx.moveTo(k, by - 13); ctx.lineTo(k, by); }
    ctx.stroke();
    ctx.beginPath();
    for (let k = bx + 4; k < bx + bw - 2; k += 8) { ctx.moveTo(k + 2.5, by - 6.5); ctx.arc(k, by - 6.5, 2.5, 0, Math.PI * 2); }
    ctx.stroke();
    /* macetas con geranios */
    if (R() < 0.75) {
      [bx + 2, bx + bw - 9].forEach(function (px) {
        shape(ctx, [[px, by - 13], [px + 7, by - 13], [px + 6, by - 18], [px + 1, by - 18]], '#c06a44', INK, 0.8);
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = k % 2 ? '#5f8a4c' : '#d9473a';
          ctx.beginPath(); ctx.arc(px + 1 + k * 1.8 + jit(0.6), by - 20 - R() * 3, 1.8, 0, Math.PI * 2); ctx.fill();
        }
      });
    }
  }

  /* Cierro: balcón acristalado de madera blanca, típico de Cádiz */
  function cierro(ctx, x, y, w, h, layer) {
    rect(ctx, x - 4, y + h, w + 8, 5, '#e9e1d1', INK, 1);
    shape(ctx, [[x - 4, y], [x + w + 4, y], [x + w + 1, y - 6], [x - 1, y - 6]], '#f7f4ee', INK, 1);
    rect(ctx, x - 3, y, w + 6, h, '#f7f4ee', INK, 1.1);
    const cols = Math.max(3, Math.round(w / 7));
    rect(ctx, x, y + 3, w, h - 12, GLASS, INK, 0.9);
    glassPanes(ctx, x, y + 3, w, h - 12, cols, 3);
    windows.push({ x: x, y: y + 3, w: w, h: h - 12, lit: false, layer: layer });
    line(ctx, x - 3, y + h - 8, x + w + 3, y + h - 8, INK, 0.8);
  }

  function door(ctx, cx, w, h, color) {
    const x = cx - w / 2;
    archPath(ctx, x - 3, BASE, w + 6, h + 3);
    ctx.fillStyle = '#efe6d4'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
    archPath(ctx, x, BASE, w, h);
    ctx.fillStyle = color; ctx.fill(); ctx.stroke();
    /* montante acristalado */
    ctx.save(); archPath(ctx, x, BASE, w, h); ctx.clip();
    ctx.fillStyle = GLASS; ctx.fillRect(x, BASE - h, w, w / 2);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.beginPath();
    ctx.moveTo(x, BASE - h + w / 2); ctx.lineTo(x + w, BASE - h + w / 2);
    for (let k = 1; k < 4; k++) { ctx.moveTo(x + w / 2, BASE - h + w / 2); ctx.lineTo(x + w / 2 + Math.cos(Math.PI + k * Math.PI / 4) * w / 2, BASE - h + w / 2 + Math.sin(Math.PI + k * Math.PI / 4) * w / 2); }
    ctx.stroke(); ctx.restore();
    /* dos hojas con cuarterones */
    line(ctx, cx, BASE - h + w / 2, cx, BASE, INK, 0.9);
    [x + 2, cx + 2].forEach(function (px) {
      rect(ctx, px, BASE - h + w / 2 + 4, w / 2 - 4, (h - w / 2) / 2 - 6, false, 'rgba(0,0,0,0.35)', 0.7);
      rect(ctx, px, BASE - (h - w / 2) / 2 + 1, w / 2 - 4, (h - w / 2) / 2 - 5, false, 'rgba(0,0,0,0.35)', 0.7);
    });
    rect(ctx, x - 6, BASE - 2, w + 12, 3, '#d8cfbf', INK, 0.8);
  }

  /* ── Edificios ─────────────────────────────────────────────────── */
  function house(ctx, x, w, h, opt) {
    const y = BASE - h;
    const facade = opt.color;
    rect(ctx, x, y, w, h, facade, INK, 1.3);
    /* sombra del lateral derecho y zócalo */
    ctx.fillStyle = 'rgba(80,60,40,0.10)'; ctx.fillRect(x + w - 8, y + 1, 7, h - 1);
    hatch(ctx, x + w - 8, y + 1, 7, h - 1, 3.2);
    rect(ctx, x, BASE - 10, w, 10, 'rgba(60,50,40,0.12)', INK, 0.8);
    /* cornisa y pretil de azotea */
    rect(ctx, x - 3, y - 4, w + 6, 4, '#f7f2e8', INK, 1);
    rect(ctx, x - 1, y - 10, w + 2, 6, facade, INK, 1);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.7; ctx.beginPath();
    for (let k = x + 4; k < x + w - 2; k += 6) { ctx.moveTo(k, y - 10); ctx.lineTo(k, y - 4); }
    ctx.stroke();
    /* imposta entre plantas */
    const floors = Math.max(1, Math.floor((h - 46) / 34));
    for (let r = 1; r <= floors; r++) line(ctx, x, BASE - 46 - (r - 1) * 34 + 4, x + w, BASE - 46 - (r - 1) * 34 + 4, 'rgba(58,50,43,0.35)', 0.7);
    /* plantas altas */
    const cols = Math.max(1, Math.floor((w - 6) / 34));
    const gap = (w - cols * 13) / (cols + 1);
    for (let r = 0; r < floors; r++) {
      const wy = BASE - 76 - r * 34;
      for (let c = 0; c < cols; c++) {
        const wx = x + gap + c * (13 + gap);
        const kind = opt.kinds[(r + c) % opt.kinds.length];
        if (kind === 'cierro' && r === 0) cierro(ctx, wx - 3, wy + 2, 19, 26, 2);
        else if (kind === 'balcony') balconyWindow(ctx, wx, wy + 2, 13, 22, opt.shutter, 2);
        else sashWindow(ctx, wx, wy + 6, 13, 18, opt.shutter, 2);
      }
    }
    /* planta baja */
    if (opt.shop) shopFront(ctx, x, w, opt.shop);
    else door(ctx, x + w * opt.door, 16, 30, opt.doorColor);
    /* azotea */
    roof(ctx, x, w, y - 10, opt);
  }

  function shopFront(ctx, x, w, colors) {
    const sw = Math.min(w - 14, 52), sx = x + (w - sw) / 2, top = BASE - 36;
    rect(ctx, sx, top + 8, sw, BASE - top - 8, GLASS, INK, 1);
    glassPanes(ctx, sx, top + 8, sw, BASE - top - 8, 3, 1);
    windows.push({ x: sx, y: top + 8, w: sw, h: BASE - top - 8, lit: true, layer: 2 });
    /* toldo a rayas con faldón ondulado */
    ctx.save();
    wpath(ctx, [[sx - 5, top], [sx + sw + 5, top], [sx + sw + 9, top + 11], [sx - 9, top + 11]], true);
    ctx.clip();
    for (let k = 0; k < sw + 20; k += 6) {
      ctx.fillStyle = (k / 6) % 2 ? '#f7f2e8' : colors;
      ctx.fillRect(sx - 9 + k, top, 6, 12);
    }
    ctx.restore();
    wpath(ctx, [[sx - 5, top], [sx + sw + 5, top], [sx + sw + 9, top + 11], [sx - 9, top + 11]], true);
    ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath();
    for (let k = sx - 9; k < sx + sw + 9; k += 6) { ctx.moveTo(k, top + 11); ctx.arc(k + 3, top + 11, 3, Math.PI, 0, true); }
    ctx.fillStyle = colors; ctx.fill(); ctx.stroke();
    /* mesa y sillas */
    const tx = sx + sw + 6;
    if (tx + 14 < x + w + 20) {
      line(ctx, tx, BASE - 11, tx + 12, BASE - 11, INK, 1.4);
      line(ctx, tx + 6, BASE - 11, tx + 6, BASE, INK, 1);
    }
  }

  function roof(ctx, x, w, y, opt) {
    if (opt.mirador) {
      /* torre-mirador: el símbolo de Cádiz */
      const tw = 20, tx = x + (opt.mirador === 'l' ? 8 : w - tw - 8), th = 26;
      rect(ctx, tx, y - th, tw, th, opt.color, INK, 1.2);
      ctx.fillStyle = 'rgba(80,60,40,0.10)'; ctx.fillRect(tx + tw - 5, y - th, 4, th);
      rect(ctx, tx - 3, y - th - 3, tw + 6, 3, '#f7f2e8', INK, 1);
      ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.beginPath();
      for (let k = tx - 2; k <= tx + tw + 2; k += 3.5) { ctx.moveTo(k, y - th - 3); ctx.lineTo(k, y - th - 9); }
      ctx.moveTo(tx - 3, y - th - 9); ctx.lineTo(tx + tw + 3, y - th - 9);
      ctx.stroke();
      archPath(ctx, tx + 6, y - 5, 8, 15);
      ctx.fillStyle = GLASS; ctx.fill(); ctx.stroke();
      windows.push({ x: tx + 6, y: y - 20, w: 8, h: 15, arch: true, lit: false, layer: 2 });
    }
    if (opt.extra === 'clothes') {
      const px = x + 8;
      line(ctx, px, y, px, y - 14, INK, 0.9); line(ctx, px + 30, y, px + 30, y - 14, INK, 0.9);
      ctx.beginPath(); ctx.moveTo(px, y - 13); ctx.quadraticCurveTo(px + 15, y - 9, px + 30, y - 13); ctx.stroke();
      ['#7fa9c9', '#f2f2f2', '#d9473a', '#f0c75a'].forEach(function (c, k) {
        rect(ctx, px + 3 + k * 6.5, y - 12, 5, 6 + (k % 2) * 3, c, INK, 0.6);
      });
    } else if (opt.extra === 'plants') {
      for (let k = 0; k < 3; k++) {
        const px = x + 8 + k * 11;
        shape(ctx, [[px, y], [px + 7, y], [px + 6, y - 5], [px + 1, y - 5]], '#c06a44', INK, 0.8);
        ctx.fillStyle = '#5f8a4c'; ctx.beginPath(); ctx.arc(px + 3.5, y - 9, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    } else if (opt.extra === 'antenna') {
      const ax = x + w - 14;
      line(ctx, ax, y, ax, y - 22, INK, 0.9);
      line(ctx, ax - 8, y - 18, ax + 8, y - 18, INK, 0.9);
      line(ctx, ax - 5, y - 13, ax + 5, y - 13, INK, 0.9);
      rect(ctx, x + 10, y - 9, 7, 9, opt.color, INK, 0.9);
    }
  }

  /* ── Catedral ──────────────────────────────────────────────────── */
  function cathedral(ctx, x0) {
    const cw = 230, top = BASE - 112, cx = x0 + cw / 2;
    const stone = '#efe2c6';
    rect(ctx, x0, top, cw, 112, stone, INK, 1.4);
    ctx.fillStyle = 'rgba(80,60,40,0.10)'; ctx.fillRect(x0 + cw - 12, top, 11, 112);
    hatch(ctx, x0 + cw - 12, top, 11, 112, 3.4);
    /* pilastras con capitel */
    for (let k = 0; k < 6; k++) {
      const px = x0 + 14 + k * (cw - 34) / 5;
      rect(ctx, px, top + 8, 6, 104, '#f5ecd9', INK, 0.8);
      rect(ctx, px - 2, top + 6, 10, 4, '#f5ecd9', INK, 0.8);
    }
    /* cornisa y balaustrada */
    rect(ctx, x0 - 4, top - 5, cw + 8, 6, '#f5ecd9', INK, 1.1);
    rect(ctx, x0 - 2, top - 16, cw + 4, 11, stone, INK, 1);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.7; ctx.beginPath();
    for (let k = x0 + 2; k < x0 + cw; k += 5) {
      ctx.moveTo(k, top - 6); ctx.quadraticCurveTo(k - 2, top - 10.5, k, top - 15);
      ctx.moveTo(k + 2, top - 6); ctx.quadraticCurveTo(k + 4, top - 10.5, k + 2, top - 15);
    }
    ctx.stroke();
    /* portada */
    archPath(ctx, cx - 22, BASE, 44, 66);
    ctx.fillStyle = '#f5ecd9'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
    door(ctx, cx, 30, 56, '#7a4e33');
    /* rosetón */
    ctx.beginPath(); ctx.arc(cx, top + 26, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#f5ecd9'; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, top + 26, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = GLASS; ctx.fill(); ctx.stroke();
    ctx.beginPath();
    for (let k = 0; k < 8; k++) { ctx.moveTo(cx, top + 26); ctx.lineTo(cx + Math.cos(k * Math.PI / 4) * 9.5, top + 26 + Math.sin(k * Math.PI / 4) * 9.5); }
    ctx.lineWidth = 0.7; ctx.stroke();
    windows.push({ x: cx - 9.5, y: top + 16.5, w: 19, h: 19, round: true, lit: false, layer: 2 });
    /* ventanales laterales */
    [x0 + 34, x0 + 66, x0 + cw - 82, x0 + cw - 50].forEach(function (px) {
      archPath(ctx, px, BASE - 40, 14, 34);
      ctx.fillStyle = GLASS; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
      line(ctx, px + 7, BASE - 67, px + 7, BASE - 40, INK, 0.7);
      rect(ctx, px - 3, BASE - 40, 20, 3, '#f5ecd9', INK, 0.8);
      windows.push({ x: px, y: BASE - 74, w: 14, h: 34, arch: true, lit: false, layer: 2 });
    });
    /* tambor */
    const dTop = top - 16;
    rect(ctx, cx - 56, dTop - 26, 112, 26, stone, INK, 1.2);
    for (let k = 0; k < 7; k++) {
      const px = cx - 48 + k * 15;
      archPath(ctx, px, dTop - 6, 7, 15);
      ctx.fillStyle = GLASS; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.stroke();
    }
    rect(ctx, cx - 60, dTop - 30, 120, 4, '#f5ecd9', INK, 1);
    /* cúpula dorada con volumen, tejas y nervios */
    const domeY = dTop - 30, rx = 58, ry = 50;
    ctx.beginPath(); ctx.moveTo(cx - rx, domeY);
    ctx.bezierCurveTo(cx - rx, domeY - ry * 1.3, cx + rx, domeY - ry * 1.3, cx + rx, domeY); ctx.closePath();
    const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
    g.addColorStop(0, '#f2c766'); g.addColorStop(0.45, '#e0ad45'); g.addColorStop(1, '#a87a26');
    ctx.fillStyle = g; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(110,75,20,0.55)'; ctx.lineWidth = 0.7;
    for (let row = 0; row < 12; row++) {
      const yy = domeY - row * 5.2;
      ctx.beginPath();
      for (let k = -rx - 6 + (row % 2) * 3; k < rx + 6; k += 6) { ctx.moveTo(cx + k, yy); ctx.arc(cx + k + 3, yy, 3, Math.PI, 0, true); }
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(cx - rx, domeY);
    ctx.bezierCurveTo(cx - rx, domeY - ry * 1.3, cx + rx, domeY - ry * 1.3, cx + rx, domeY);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.stroke();
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath(); ctx.moveTo(cx + k * 16, domeY);
      ctx.quadraticCurveTo(cx + k * 11, domeY - ry * 0.85, cx, domeY - ry * 0.98);
      ctx.strokeStyle = 'rgba(58,50,43,0.8)'; ctx.lineWidth = 1; ctx.stroke();
    }
    /* linterna */
    const lY = domeY - ry * 0.97;
    rect(ctx, cx - 9, lY - 18, 18, 18, stone, INK, 1);
    archPath(ctx, cx - 3, lY - 3, 6, 11); ctx.fillStyle = GLASS; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 11, lY - 18); ctx.quadraticCurveTo(cx, lY - 34, cx + 11, lY - 18); ctx.closePath();
    ctx.fillStyle = '#e0ad45'; ctx.fill(); ctx.stroke();
    line(ctx, cx, lY - 30, cx, lY - 42, INK, 1.2); line(ctx, cx - 4, lY - 38, cx + 4, lY - 38, INK, 1.2);
    /* torres */
    bells = [];
    [x0 - 20, x0 + cw - 14].forEach(function (tx) {
      const tw = 34, tt = BASE - 178;
      rect(ctx, tx, tt, tw, 178, stone, INK, 1.3);
      ctx.fillStyle = 'rgba(80,60,40,0.10)'; ctx.fillRect(tx + tw - 7, tt, 6, 178);
      [tt, tt + 46, tt + 100].forEach(function (yy) {
        rect(ctx, tx - 4, yy - 4, tw + 8, 5, '#f5ecd9', INK, 1);
      });
      /* campanario */
      archPath(ctx, tx + 8, tt + 38, 18, 30);
      ctx.fillStyle = '#3c3a40'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
      bells.push({ x: tx + 17, y: tt + 16, swing: 0, t: 0 });
      archPath(ctx, tx + 11, tt + 92, 12, 22);
      ctx.fillStyle = GLASS; ctx.fill(); ctx.stroke();
      windows.push({ x: tx + 11, y: tt + 70, w: 12, h: 22, arch: true, lit: false, layer: 2 });
      /* cupulín */
      ctx.beginPath(); ctx.moveTo(tx - 3, tt - 4);
      ctx.bezierCurveTo(tx - 3, tt - 34, tx + tw + 3, tt - 34, tx + tw + 3, tt - 4); ctx.closePath();
      const g2 = ctx.createLinearGradient(tx, 0, tx + tw, 0);
      g2.addColorStop(0, '#f2c766'); g2.addColorStop(1, '#a87a26');
      ctx.fillStyle = g2; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
      line(ctx, tx + tw / 2, tt - 26, tx + tw / 2, tt - 40, INK, 1.2);
      line(ctx, tx + tw / 2 - 4, tt - 35, tx + tw / 2 + 4, tt - 35, INK, 1.2);
    });
  }

  /* ── Torre vigía ───────────────────────────────────────────────── */
  function watchTower(ctx, x) {
    const tw = 38, h = 168, y = BASE - h;
    rect(ctx, x, y, tw, h, '#f2e6cc', INK, 1.3);
    ctx.fillStyle = 'rgba(80,60,40,0.10)'; ctx.fillRect(x + tw - 8, y, 7, h);
    hatch(ctx, x + tw - 8, y, 7, h, 3.2);
    [y, y + 56, y + 112].forEach(yy => rect(ctx, x - 4, yy - 4, tw + 8, 5, '#f7f2e8', INK, 1));
    ctx.strokeStyle = INK; ctx.lineWidth = 0.9; ctx.beginPath();
    for (let k = x - 3; k <= x + tw + 3; k += 7) { ctx.rect(k, y - 12, 4, 8); }
    ctx.stroke();
    [y + 16, y + 72, y + 126].forEach(yy => sashWindow(ctx, x + tw / 2 - 7, yy, 14, 20, null, 2));
  }

  /* ── Palmera (se dibuja en cada fotograma: se mece) ────────────── */
  function palm(ctx, x, h, lean, t, seed) {
    const tx = x + lean * 10, ty = BASE - h;
    ctx.fillStyle = '#9b7a55'; ctx.strokeStyle = INK; ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x - 4, BASE); ctx.quadraticCurveTo(x - 3 + lean * 4, BASE - h / 2, tx - 2.5, ty);
    ctx.lineTo(tx + 2.5, ty); ctx.quadraticCurveTo(x + 3 + lean * 4, BASE - h / 2, x + 4, BASE); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(58,50,43,0.6)'; ctx.lineWidth = 0.7; ctx.beginPath();
    for (let k = 6; k < h - 4; k += 5) {
      const u = k / h, px = lerp(x, tx, u * u) + lean * 4 * Math.sin(u * Math.PI);
      ctx.moveTo(px - 3.5, BASE - k); ctx.lineTo(px + 3.5, BASE - k - 1.5);
    }
    ctx.stroke();
    const sway = Math.sin(t / 1400 + seed) * 0.06;
    const fronds = [-2.9, -2.45, -2.0, -1.55, -1.1, -0.65, -0.25, 0.15, -3.3];
    fronds.forEach(function (a0, i) {
      const a = a0 + sway * (1 + i * 0.1), len = 34 + (i % 3) * 6;
      const ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.55 + len * 0.42;
      const cx = tx + Math.cos(a) * len * 0.55, cy = ty + Math.sin(a) * len * 0.7 - 6;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.strokeStyle = '#3f5a33'; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.beginPath();
      for (let s = 2; s < 11; s++) {
        const u = s / 11;
        const px = (1 - u) * (1 - u) * tx + 2 * (1 - u) * u * cx + u * u * ex;
        const py = (1 - u) * (1 - u) * ty + 2 * (1 - u) * u * cy + u * u * ey;
        const l = 9 * (1 - u * 0.6);
        ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a + 1.3) * l, py + Math.abs(Math.sin(a + 1.3)) * l + 2);
        ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a - 1.3) * l * 0.7, py + Math.abs(Math.sin(a - 1.3)) * l * 0.7 + 2);
      }
      ctx.strokeStyle = '#5f8a4c'; ctx.lineWidth = 1.1; ctx.stroke();
    });
    ctx.fillStyle = '#7a5a36';
    for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(tx - 3 + k * 2, ty + 3, 1.8, 0, Math.PI * 2); ctx.fill(); }
  }

  /* ── Construcción de capas estáticas ───────────────────────────── */
  const LAYOUT_LEFT = [
    { w: 74, h: 128, color: FACADES[0], kinds: ['balcony', 'sash'], shutter: SHUTTERS[0], door: 0.3, doorColor: '#5f86a3', mirador: 'r', extra: 'plants' },
    { w: 62, h: 96, color: FACADES[1], kinds: ['sash'], shutter: SHUTTERS[1], shop: '#d9473a', extra: 'clothes' },
    { w: 84, h: 150, color: FACADES[3], kinds: ['cierro', 'balcony', 'balcony'], shutter: null, door: 0.7, doorColor: '#7a4e33', mirador: 'l', extra: null },
    { w: 58, h: 108, color: FACADES[2], kinds: ['balcony'], shutter: SHUTTERS[2], door: 0.5, doorColor: '#6f9a86', extra: 'antenna' },
    { w: 78, h: 134, color: FACADES[6], kinds: ['sash', 'balcony'], shutter: SHUTTERS[0], shop: '#3f6f8f', mirador: 'r', extra: null },
    { w: 64, h: 116, color: FACADES[4], kinds: ['cierro', 'sash'], shutter: SHUTTERS[3], door: 0.35, doorColor: '#7a4e33', extra: 'clothes' }
  ];
  const LAYOUT_RIGHT = [
    { w: 66, h: 112, color: FACADES[5], kinds: ['balcony'], shutter: SHUTTERS[1], door: 0.6, doorColor: '#5f86a3', extra: 'plants' },
    { w: 82, h: 146, color: FACADES[0], kinds: ['cierro', 'balcony', 'sash'], shutter: SHUTTERS[0], door: 0.3, doorColor: '#7a4e33', mirador: 'l', extra: null },
    { w: 60, h: 98, color: FACADES[7], kinds: ['sash'], shutter: SHUTTERS[2], shop: '#e0ad45', extra: 'clothes' },
    { w: 76, h: 126, color: FACADES[1], kinds: ['balcony', 'sash'], shutter: SHUTTERS[3], door: 0.5, doorColor: '#6f9a86', mirador: 'r', extra: null },
    { w: 62, h: 110, color: FACADES[3], kinds: ['balcony'], shutter: SHUTTERS[0], door: 0.4, doorColor: '#7a4e33', extra: 'antenna' }
  ];
  let PALMS = [];
  let LAMPS = [];

  function buildCity(ctx) {
    R = rng(1812);
    windows.length = 0;
    let x = 150;
    LAYOUT_LEFT.forEach(function (o) { house(ctx, x, o.w, o.h, o); x += o.w; });
    cathedral(ctx, x + 30);
    x += 30 + 230 + 26;
    LAYOUT_RIGHT.forEach(function (o) { house(ctx, x, o.w, o.h, o); x += o.w; });
    watchTower(ctx, x + 14);
    PALMS = [[60, 104, 1, 0.3], [112, 122, -1, 1.7], [x + 92, 112, 1, 2.4], [x + 140, 96, -1, 0.9], [1560, 118, -1, 3.1]];
    LAMPS = [];
    for (let lx = 200; lx < W; lx += 190) LAMPS.push(lx);
  }

  function buildWall(ctx) {
    R = rng(1755);
    /* balaustrada blanca */
    rect(ctx, -10, BASE, W + 20, 4, '#e6dccb', INK, 1.1);
    ctx.fillStyle = '#f6f1e7';
    ctx.strokeStyle = INK; ctx.lineWidth = 0.8;
    for (let bx = -4; bx < W + 8; bx += 8) {
      ctx.beginPath();
      ctx.moveTo(bx - 1.5, BASE + 4); ctx.bezierCurveTo(bx - 4, BASE + 8, bx - 4, BASE + 12, bx - 1.5, BASE + 16);
      ctx.lineTo(bx + 1.5, BASE + 16); ctx.bezierCurveTo(bx + 4, BASE + 12, bx + 4, BASE + 8, bx + 1.5, BASE + 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    rect(ctx, -10, BASE + 16, W + 20, 5, '#e6dccb', INK, 1.1);
    /* muralla de sillares */
    rect(ctx, -10, BASE + 21, W + 20, SEA - BASE - 21, '#d9c49c', INK, 1.1);
    ctx.strokeStyle = 'rgba(58,50,43,0.45)'; ctx.lineWidth = 0.7; ctx.beginPath();
    let row = 0;
    for (let yy = BASE + 21; yy < SEA; yy += 8, row++) {
      ctx.moveTo(-10, yy); ctx.lineTo(W + 10, yy);
      for (let bx = (row % 2) * 13 - 10; bx < W + 10; bx += 26) { ctx.moveTo(bx, yy); ctx.lineTo(bx, Math.min(yy + 8, SEA)); }
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(80,60,40,0.12)';
    for (let k = 0; k < 120; k++) ctx.fillRect(R() * W, BASE + 22 + R() * (SEA - BASE - 24), 2 + R() * 4, 1);
    /* rocas al pie */
    let rx = -20;
    while (rx < W + 20) {
      const rw = 16 + R() * 26, rh = 6 + R() * 9;
      ctx.beginPath(); ctx.moveTo(rx, SEA + 6);
      ctx.quadraticCurveTo(rx + rw * 0.15, SEA + 6 - rh, rx + rw * 0.5, SEA + 6 - rh);
      ctx.quadraticCurveTo(rx + rw * 0.9, SEA + 6 - rh * 0.8, rx + rw, SEA + 6);
      ctx.closePath();
      ctx.fillStyle = mix('#8d8478', '#a99f90', R()); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 0.9; ctx.stroke();
      rx += rw - 5;
    }
  }

  function buildFar(ctx) {
    R = rng(7);
    /* costa de la bahía al fondo y el faro de San Sebastián en su islote */
    ctx.fillStyle = 'rgba(120,140,160,0.35)';
    ctx.beginPath(); ctx.moveTo(0, SEA + 4);
    for (let x = 0; x <= W; x += 40) ctx.lineTo(x, SEA - 6 - Math.sin(x / 140) * 4 - R() * 3);
    ctx.lineTo(W, SEA + 4); ctx.closePath(); ctx.fill();
  }

  /* ── Estado del cielo ──────────────────────────────────────────── */
  function rad(d) { return d * Math.PI / 180; }

  function sunPos(date) {
    const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 864e5;
    const g = rad((357.529 + 0.98560028 * d) % 360);
    const q = (280.459 + 0.98564736 * d) % 360;
    const L = rad(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
    const e = rad(23.439 - 0.00000036 * d);
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    const ha = rad(gmst * 15 + LON) - ra;
    const lat = rad(LAT);
    const elev = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
    const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
    return { elev: elev * 180 / Math.PI, az: ((az * 180 / Math.PI) + 360) % 360 };
  }

  const SKY = {
    night: ['#0c1430', '#1d2b4f'],
    dusk:  ['#3d4a7f', '#f0a36a'],
    day:   ['#7fb8de', '#e8f2f4']
  };

  let sky = null;           // {L, D, sun, moon, top, bottom}

  function computeSky(date) {
    const s = sunPos(date);
    const L = clamp((s.elev + 7) / 15, 0, 1);              // 0 noche, 1 día
    const D = clamp(1 - Math.abs(s.elev - 1) / 9, 0, 1);    // intensidad de crepúsculo
    const base = t => (L > 0.5 ? mix(SKY.dusk[t], SKY.day[t], (L - 0.5) * 2) : mix(SKY.night[t], SKY.dusk[t], L * 2));
    const toXY = function (az, elev) {
      /* el Campo del Sur mira al sur: este a la izquierda, oeste a la derecha */
      /* Escala libre: el mediodía cae a la derecha de la cúpula para que
         el sol no se esconda detrás de la catedral. */
      return { x: W * 0.62 + (az - 180) / 110 * (W / 2), y: Math.max(44, SEA - 40 - elev / 40 * 220) };
    };
    const moonAz = (s.az + 180) % 360, moonEl = -s.elev * 0.85;
    return {
      L: L, D: D,
      top: base(0), bottom: base(1),
      sun: Object.assign(toXY(s.az, s.elev), { up: s.elev > -2 }),
      moon: Object.assign(toXY(moonAz, moonEl), { up: moonEl > 0 })
    };
  }

  /* ── Lienzos ───────────────────────────────────────────────────── */
  const canvas = document.createElement('canvas');
  canvas.className = 'footer-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  box.appendChild(canvas);
  let ctx = canvas.getContext('2d');

  function offscreen() { const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; return c; }
  const layers = { far: offscreen(), city: offscreen(), wall: offscreen() };
  const tinted = { far: offscreen(), city: offscreen(), wall: offscreen() };
  [['far', buildFar], ['city', buildCity], ['wall', buildWall]].forEach(function (p) {
    const c = layers[p[0]].getContext('2d'); c.scale(2, 2); c.lineCap = 'round'; c.lineJoin = 'round'; p[1](c);
  });

  function retint() {
    const nightA = 0.68 * (1 - sky.L), duskA = 0.22 * sky.D;
    Object.keys(layers).forEach(function (k) {
      const t = tinted[k].getContext('2d');
      t.globalCompositeOperation = 'copy'; t.drawImage(layers[k], 0, 0);
      t.globalCompositeOperation = 'source-atop';
      if (nightA > 0.01) { t.fillStyle = 'rgba(16,24,52,' + nightA + ')'; t.fillRect(0, 0, W * 2, H * 2); }
      if (duskA > 0.01) { t.fillStyle = 'rgba(240,130,70,' + duskA + ')'; t.fillRect(0, 0, W * 2, H * 2); }
      t.globalCompositeOperation = 'source-over';
    });
    /* Al anochecer se enciende parte de las ventanas (siempre las mismas) */
    const r = rng(99);
    windows.forEach(function (w) { const v = r(); if (!w.user) w.lit = sky.L < 0.45 ? v < 0.55 : false; });
  }

  /* ── Elementos animados ────────────────────────────────────────── */
  const gulls = Array.from({ length: 7 }, function (_, i) {
    return { x: 420 + i * 22 + (i % 2) * 10, y: 70 + (i % 3) * 12, vx: 0.18, vy: 0, ph: i, home: { x: 420 + i * 22, y: 70 + (i % 3) * 12 }, scared: 0 };
  });
  const boat = { x: 380, target: 380, bob: 0 };
  const clouds = [[180, 60, 1], [620, 40, 0.8], [1150, 78, 1.15], [1420, 46, 0.7]];
  const stars = (function () { const r = rng(3); return Array.from({ length: 90 }, () => [r() * W, r() * 170, r() * 1.2 + 0.4, r() * 6]); })();
  lighthouse = { x: 1500, y: SEA + 18, on: false, angle: 0 };

  function drawSky(t) {
    const g = ctx.createLinearGradient(0, 0, 0, SEA);
    g.addColorStop(0, sky.top); g.addColorStop(1, sky.bottom);
    ctx.fillStyle = g; ctx.fillRect(-W, 0, W * 3, SEA + 4);
    if (sky.L < 0.6) {
      const a = (0.6 - sky.L) / 0.6;
      stars.forEach(function (s) {
        ctx.globalAlpha = a * (0.55 + 0.45 * Math.sin(t / 700 + s[3]));
        ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.arc(s[0], s[1], s[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
    if (sky.sun.up) {
      const s = sky.sun;
      const halo = ctx.createRadialGradient(s.x, s.y, 10, s.x, s.y, 90);
      halo.addColorStop(0, 'rgba(255,220,150,0.55)'); halo.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = halo; ctx.fillRect(s.x - 90, s.y - 90, 180, 180);
      ctx.fillStyle = sky.D > 0.4 ? '#f07a45' : '#ffd36b';
      ctx.beginPath(); ctx.arc(s.x, s.y, 22, 0, Math.PI * 2); ctx.fill();
    }
    if (sky.moon.up) {
      const m = sky.moon;
      const halo = ctx.createRadialGradient(m.x, m.y, 8, m.x, m.y, 60);
      halo.addColorStop(0, 'rgba(240,235,210,0.35)'); halo.addColorStop(1, 'rgba(240,235,210,0)');
      ctx.fillStyle = halo; ctx.fillRect(m.x - 60, m.y - 60, 120, 120);
      ctx.fillStyle = '#f3ecd6'; ctx.beginPath(); ctx.arc(m.x, m.y, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(160,150,130,0.35)';
      [[-5, -4, 3.5], [4, 3, 2.6], [-2, 6, 2]].forEach(c => { ctx.beginPath(); ctx.arc(m.x + c[0], m.y + c[1], c[2], 0, Math.PI * 2); ctx.fill(); });
    }
    clouds.forEach(function (c, i) {
      const x = ((c[0] + t / (90 + i * 30)) % (W + 300)) - 150, y = c[1], s = c[2];
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
      ctx.fillStyle = mix('#ffffff', '#3a4466', 1 - sky.L) ; ctx.globalAlpha = 0.55 + sky.L * 0.35;
      ctx.beginPath();
      ctx.arc(0, 10, 14, 0, Math.PI * 2); ctx.arc(18, 2, 18, 0, Math.PI * 2); ctx.arc(40, 6, 15, 0, Math.PI * 2); ctx.arc(58, 12, 11, 0, Math.PI * 2);
      ctx.rect(0, 10, 58, 13); ctx.fill();
      ctx.restore();
    });
    ctx.globalAlpha = 1;
  }

  function drawGulls(t) {
    ctx.strokeStyle = sky.L > 0.4 ? INK : '#d8d2c4'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    gulls.forEach(function (g) {
      if (!reduced) {
        if (g.scared > 0) { g.scared -= 1; g.x += g.vx; g.y += g.vy; g.vy += 0.01; }
        else { g.x += (g.home.x + Math.sin(t / 4000 + g.ph) * 80 - g.x) * 0.01; g.y += (g.home.y + Math.cos(t / 3000 + g.ph) * 10 - g.y) * 0.02; }
      }
      const f = Math.sin(t / (g.scared ? 70 : 160) + g.ph * 2) * 5;
      ctx.beginPath(); ctx.moveTo(g.x - 9, g.y - f); ctx.quadraticCurveTo(g.x - 4, g.y - 5 - f * 0.4, g.x, g.y);
      ctx.quadraticCurveTo(g.x + 4, g.y - 5 - f * 0.4, g.x + 9, g.y - f); ctx.stroke();
    });
  }

  function drawSea(t) {
    const g = ctx.createLinearGradient(0, SEA, 0, H);
    g.addColorStop(0, mix('#6f9fb8', '#1a2a48', 1 - sky.L));
    g.addColorStop(1, mix('#3f6f8f', '#0b1428', 1 - sky.L));
    ctx.fillStyle = g; ctx.fillRect(-W, SEA, W * 3, H - SEA);
    /* reflejo del sol o de la luna */
    const src = sky.sun.up ? sky.sun : (sky.moon.up ? sky.moon : null);
    if (src) {
      ctx.fillStyle = sky.sun.up ? 'rgba(255,214,140,0.6)' : 'rgba(240,235,210,0.45)';
      for (let k = 0; k < 9; k++) {
        const w = 10 + ((k * 37 + Math.floor(t / 300)) % 26);
        ctx.fillRect(src.x - w / 2 + Math.sin(t / 500 + k) * 6, SEA + 22 + k * 7, w, 1.6);
      }
    }
    ctx.strokeStyle = sky.L > 0.4 ? 'rgba(255,255,255,0.65)' : 'rgba(170,190,220,0.4)'; ctx.lineWidth = 1.1;
    for (let r = 0; r < 6; r++) {
      const y = SEA + 18 + r * 12, off = (t / (60 + r * 25) * (r % 2 ? -1 : 1)) % 48;
      ctx.beginPath();
      for (let x = -48 + off + (r * 17) % 48; x < W + 48; x += 48 + (r % 3) * 14) {
        if (((x * 7 + r * 13) | 0) % 3 === 0) continue;
        ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 6, y - 2.5, x + 12, y); ctx.quadraticCurveTo(x + 18, y + 2.5, x + 24, y);
      }
      ctx.stroke();
    }
  }

  function drawLighthouse(t) {
    const L = lighthouse, x = L.x, y = L.y;
    ctx.fillStyle = mix('#8d8478', '#2a3044', 1 - sky.L);
    ctx.beginPath(); ctx.moveTo(x - 40, y + 10); ctx.quadraticCurveTo(x - 20, y - 6, x, y - 4); ctx.quadraticCurveTo(x + 26, y - 6, x + 44, y + 10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
    const body = mix('#f4ecdc', '#59607a', 1 - sky.L);
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(x - 7, y - 2); ctx.lineTo(x - 4, y - 46); ctx.lineTo(x + 4, y - 46); ctx.lineTo(x + 7, y - 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c94a3a'; ctx.fillRect(x - 5.5, y - 30, 11, 6); ctx.fillRect(x - 4.8, y - 16, 9.6, 6);
    ctx.fillStyle = '#a9c0cc'; ctx.fillRect(x - 4, y - 54, 8, 8); ctx.strokeRect(x - 4, y - 54, 8, 8);
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(x - 6, y - 54); ctx.quadraticCurveTo(x, y - 62, x + 6, y - 54); ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  function drawLighthouseLight() {
    const L = lighthouse, x = L.x, y = L.y;
    const lit = L.on || sky.L < 0.45;
    if (lit) {
      ctx.fillStyle = '#ffe08a'; ctx.fillRect(x - 3.4, y - 53.4, 6.8, 6.8);
      if (!reduced) L.angle += 0.012;
      const a = Math.sin(L.angle) * 1.2 + Math.PI;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const bg = ctx.createLinearGradient(x, y - 50, x + Math.cos(a) * 520, y - 50 + Math.sin(a) * 60);
      bg.addColorStop(0, 'rgba(255,224,140,' + (0.35 - sky.L * 0.2) + ')'); bg.addColorStop(1, 'rgba(255,224,140,0)');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(x, y - 50);
      ctx.lineTo(x + Math.cos(a - 0.06) * 520, y - 50 + Math.sin(a - 0.06) * 520 * 0.25);
      ctx.lineTo(x + Math.cos(a + 0.06) * 520, y - 50 + Math.sin(a + 0.06) * 520 * 0.25);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }

  function drawBoat(t) {
    if (!reduced) { boat.x += (boat.target - boat.x) * 0.008; boat.bob = Math.sin(t / 600); }
    const x = boat.x, y = SEA + 52 + boat.bob * 1.5, dir = boat.target >= boat.x ? 1 : -1;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1); ctx.rotate(boat.bob * 0.03);
    ctx.fillStyle = '#f6f1e7'; ctx.strokeStyle = INK; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-30, -8); ctx.lineTo(32, -8); ctx.quadraticCurveTo(28, 6, 18, 7); ctx.lineTo(-20, 7); ctx.quadraticCurveTo(-28, 4, -30, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#3f6f8f'; ctx.fillRect(-27, -4, 56, 4);
    ctx.fillStyle = '#d9473a'; ctx.fillRect(-25, 0.5, 50, 2);
    /* pescador remando */
    const row = Math.sin(t / 500);
    ctx.fillStyle = '#e8b48a'; ctx.beginPath(); ctx.arc(0, -22, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f0c75a'; ctx.fillRect(-4, -18, 8, 10); ctx.strokeRect(-4, -18, 8, 10);
    ctx.beginPath(); ctx.moveTo(2, -14); ctx.lineTo(24 + row * 4, 10 - row * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-2, -14); ctx.lineTo(-22 - row * 4, 10 - row * 2); ctx.stroke();
    ctx.restore();
    /* estela */
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - dir * 34, y + 6); ctx.quadraticCurveTo(x - dir * 50, y + 8, x - dir * 70, y + 6); ctx.stroke();
  }

  function drawWindowsLight() {
    ctx.save(); ctx.globalCompositeOperation = 'source-over';
    windows.forEach(function (w) {
      if (!w.lit) return;
      ctx.fillStyle = 'rgba(255,214,120,' + (sky.L < 0.45 ? 0.92 : 0.55) + ')';
      if (w.round) { ctx.beginPath(); ctx.arc(w.x + w.w / 2, w.y + w.h / 2, w.w / 2 - 0.5, 0, Math.PI * 2); ctx.fill(); }
      else if (w.arch) { archPath(ctx, w.x + 0.5, w.y + w.h, w.w - 1, w.h - 0.5); ctx.fill(); }
      else ctx.fillRect(w.x + 0.6, w.y + 0.6, w.w - 1.2, w.h - 1.2);
      ctx.strokeStyle = 'rgba(58,50,43,0.6)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(w.x + w.w / 2, w.y); ctx.lineTo(w.x + w.w / 2, w.y + w.h); ctx.stroke();
    });
    if (sky.L < 0.45) {
      ctx.globalCompositeOperation = 'lighter';
      windows.forEach(function (w) {
        if (!w.lit) return;
        const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, w.w * 1.6);
        g.addColorStop(0, 'rgba(255,190,90,0.22)'); g.addColorStop(1, 'rgba(255,190,90,0)');
        ctx.fillStyle = g; ctx.fillRect(cx - w.w * 1.6, cy - w.w * 1.6, w.w * 3.2, w.w * 3.2);
      });
    }
    ctx.restore();
  }

  function drawBells(t) {
    bells.forEach(function (b) {
      if (b.swing > 0 && !reduced) b.swing *= 0.985;
      const a = Math.sin(t / 180) * b.swing;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(a);
      ctx.fillStyle = '#d6a43e'; ctx.strokeStyle = INK; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-7, 12); ctx.quadraticCurveTo(-6, 0, 0, 0); ctx.quadraticCurveTo(6, 0, 7, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    });
  }

  function drawLamps() {
    LAMPS.forEach(function (x) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x, BASE); ctx.lineTo(x, BASE - 44); ctx.stroke();
      ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 5, BASE); ctx.lineTo(x + 5, BASE); ctx.moveTo(x, BASE - 40); ctx.quadraticCurveTo(x + 9, BASE - 46, x + 12, BASE - 40); ctx.stroke();
      ctx.fillStyle = '#cfd8dc'; ctx.beginPath(); ctx.moveTo(x + 8, BASE - 40); ctx.lineTo(x + 16, BASE - 40); ctx.lineTo(x + 14.5, BASE - 32); ctx.lineTo(x + 9.5, BASE - 32); ctx.closePath(); ctx.fill(); ctx.stroke();
    });
  }

  function drawLampLights() {
    if (sky.L >= 0.5) return;
    LAMPS.forEach(function (x) {
      ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.moveTo(x + 8.6, BASE - 39.4); ctx.lineTo(x + 15.4, BASE - 39.4); ctx.lineTo(x + 14, BASE - 32.6); ctx.lineTo(x + 10, BASE - 32.6); ctx.closePath(); ctx.fill();
      {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(x + 12, BASE - 34, 2, x + 12, BASE - 30, 46);
        g.addColorStop(0, 'rgba(255,200,110,0.35)'); g.addColorStop(1, 'rgba(255,200,110,0)');
        ctx.fillStyle = g; ctx.fillRect(x - 40, BASE - 80, 104, 96); ctx.restore();
      }
    });
  }

  function person(x, y, body, step, umbrella) {
    ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x, y - 12); ctx.lineTo(x - 3 * step, y); ctx.moveTo(x, y - 12); ctx.lineTo(x + 3 * step, y); ctx.stroke();
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(x - 4, y - 12); ctx.lineTo(x + 4, y - 12); ctx.lineTo(x + 3, y - 25); ctx.lineTo(x - 3, y - 25); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e8b48a'; ctx.beginPath(); ctx.arc(x, y - 29, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (umbrella) {
      ctx.beginPath(); ctx.moveTo(x + 4, y - 22); ctx.lineTo(x + 6, y - 40); ctx.stroke();
      ctx.fillStyle = umbrella; ctx.beginPath(); ctx.moveTo(x - 7, y - 39); ctx.quadraticCurveTo(x + 6, y - 54, x + 19, y - 39); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }

  function drawPromenade(t) {
    /* ciclista */
    const cx = ((t / 22) % (W + 200)) - 100, cy = BASE;
    const spin = t / 120;
    [cx - 10, cx + 12].forEach(function (wx) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(wx, cy - 7, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 0.6; ctx.beginPath();
      for (let k = 0; k < 4; k++) { const a = spin + k * Math.PI / 4; ctx.moveTo(wx - Math.cos(a) * 7, cy - 7 - Math.sin(a) * 7); ctx.lineTo(wx + Math.cos(a) * 7, cy - 7 + Math.sin(a) * 7); }
      ctx.stroke();
    });
    ctx.lineWidth = 1.3; ctx.strokeStyle = '#3f6f8f';
    ctx.beginPath(); ctx.moveTo(cx - 10, cy - 7); ctx.lineTo(cx - 2, cy - 18); ctx.lineTo(cx + 9, cy - 18); ctx.lineTo(cx + 12, cy - 7); ctx.moveTo(cx - 2, cy - 18); ctx.lineTo(cx + 2, cy - 7); ctx.lineTo(cx + 9, cy - 18); ctx.stroke();
    ctx.strokeStyle = INK;
    const p = Math.sin(spin);
    ctx.beginPath(); ctx.moveTo(cx, cy - 26); ctx.lineTo(cx + 2 + p * 3, cy - 14); ctx.lineTo(cx + 2, cy - 7); ctx.moveTo(cx, cy - 26); ctx.lineTo(cx + 8, cy - 22); ctx.stroke();
    ctx.fillStyle = '#d9473a'; ctx.beginPath(); ctx.moveTo(cx - 3, cy - 26); ctx.lineTo(cx + 3, cy - 26); ctx.lineTo(cx + 5, cy - 36); ctx.lineTo(cx - 1, cy - 36); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e8b48a'; ctx.beginPath(); ctx.arc(cx + 3, cy - 40, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    /* paseante con perro y pareja en el banco */
    const wx = W + 80 - ((t / 45) % (W + 200)), step = Math.sin(t / 220);
    person(wx, BASE, '#5f86a3', step, null);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(wx - 4, BASE - 18); ctx.quadraticCurveTo(wx - 12, BASE - 8, wx - 20, BASE - 10); ctx.stroke();
    ctx.fillStyle = '#c8a27a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(wx - 26, BASE - 7, 7, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(wx - 33, BASE - 10, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wx - 30, BASE - 4); ctx.lineTo(wx - 31 + step * 2, BASE); ctx.moveTo(wx - 22, BASE - 4); ctx.lineTo(wx - 21 - step * 2, BASE); ctx.moveTo(wx - 19, BASE - 8); ctx.lineTo(wx - 15, BASE - 12 + step); ctx.stroke();
    /* banco */
    const bx = 1010;
    ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.beginPath();
    ctx.moveTo(bx, BASE); ctx.lineTo(bx, BASE - 9); ctx.moveTo(bx + 34, BASE); ctx.lineTo(bx + 34, BASE - 9);
    ctx.moveTo(bx - 3, BASE - 9); ctx.lineTo(bx + 37, BASE - 9); ctx.moveTo(bx - 1, BASE - 17); ctx.lineTo(bx + 35, BASE - 17); ctx.stroke();
    person(bx + 10, BASE - 6, '#d9473a', 0.3, null);
    person(bx + 23, BASE - 6, '#6f9a86', -0.3, null);
  }

  /* ── Bucle de render ───────────────────────────────────────────── */
  let view = { s: 1, ox: 0, cw: 0, ch: 0, dpr: 1 };
  let mouse = { nx: 0, px: 0 };   // nx: -1..1, px: suavizado

  function resize() {
    const cw = box.clientWidth, ch = box.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    const s = ch / H;
    view = { s: s, ox: (cw / s - W) / 2, cw: cw, ch: ch, dpr: dpr };
  }

  const PAR = { sky: 6, far: 10, city: 18, wall: 26, sea: 30 };

  /* Lo que se pinta en cada fotograma (palmeras, personas, farolas, barca)
     pasa por un lienzo auxiliar para recibir el mismo velo de noche y de
     atardecer que las capas fijas. */
  const dyn = document.createElement('canvas');
  const dctx = dyn.getContext('2d');

  function frame(t) {
    const k = view.dpr * view.s;
    mouse.px += (mouse.nx - mouse.px) * 0.06;
    const at = (c, layer) => c.setTransform(k, 0, 0, k, k * (view.ox - mouse.px * PAR[layer]), 0);

    at(ctx, 'sky'); drawSky(t); drawGulls(t);
    at(ctx, 'far'); ctx.drawImage(tinted.far, 0, 0, W, H);
    at(ctx, 'sea'); drawSea(t);
    at(ctx, 'city'); ctx.drawImage(tinted.city, 0, 0, W, H); drawWindowsLight();
    at(ctx, 'wall'); ctx.drawImage(tinted.wall, 0, 0, W, H);

    if (dyn.width !== canvas.width || dyn.height !== canvas.height) { dyn.width = canvas.width; dyn.height = canvas.height; }
    dctx.setTransform(1, 0, 0, 1, 0, 0); dctx.clearRect(0, 0, dyn.width, dyn.height);
    const main = ctx;
    ctx = dctx;
    at(ctx, 'sea'); drawLighthouse(t); drawBoat(t);
    at(ctx, 'city'); drawBells(t); PALMS.forEach(p => palm(ctx, p[0], p[1], p[2], t, p[3]));
    at(ctx, 'wall'); drawLamps(); drawPromenade(t);
    ctx = main;
    const nightA = 0.68 * (1 - sky.L), duskA = 0.22 * sky.D;
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.globalCompositeOperation = 'source-atop';
    if (nightA > 0.01) { dctx.fillStyle = 'rgba(16,24,52,' + nightA + ')'; dctx.fillRect(0, 0, dyn.width, dyn.height); }
    if (duskA > 0.01) { dctx.fillStyle = 'rgba(240,130,70,' + duskA + ')'; dctx.fillRect(0, 0, dyn.width, dyn.height); }
    dctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(dyn, 0, 0);

    at(ctx, 'wall'); drawLampLights();
    at(ctx, 'sea'); drawLighthouseLight();
  }

  let running = false, visible = false, raf = 0;
  function loop(t) { frame(t); if (running) raf = requestAnimationFrame(loop); }
  function start() { if (running || reduced) return; running = true; raf = requestAnimationFrame(loop); }
  function stop() { running = false; cancelAnimationFrame(raf); }
  function paintOnce() { frame(performance.now()); }

  /* ── Hora ──────────────────────────────────────────────────────── */
  const range = document.getElementById('scene-time');
  const label = document.getElementById('scene-time-label');
  const nowBtn = document.getElementById('scene-now');
  const madrid = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });

  function madridMinutes(d) {
    const parts = madrid.formatToParts(d);
    const h = +parts.find(p => p.type === 'hour').value % 24, m = +parts.find(p => p.type === 'minute').value;
    return h * 60 + m;
  }
  let pinned = null;   // minutos elegidos a mano; null = hora real

  function currentDate() {
    const now = new Date();
    if (pinned === null) return now;
    return new Date(now.getTime() + (pinned - madridMinutes(now)) * 60000);
  }

  function updateSky() {
    const d = currentDate();
    sky = computeSky(d);
    retint();
    const mins = madridMinutes(d);
    if (range && document.activeElement !== range) range.value = String(mins);
    if (label) label.textContent = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
    if (nowBtn) nowBtn.hidden = pinned === null;
    if (!running) paintOnce();
  }

  if (range) {
    range.addEventListener('input', function () { pinned = +range.value; updateSky(); });
  }
  if (nowBtn) nowBtn.addEventListener('click', function () { pinned = null; updateSky(); });
  setInterval(function () { if (pinned === null) updateSky(); }, 60000);

  /* ── Interacción ───────────────────────────────────────────────── */
  function toWorld(e, layer) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / view.s - view.ox + mouse.px * PAR[layer], y: (e.clientY - r.top) / view.s };
  }
  const sfx = name => { if (window.Sfx) window.Sfx.play(name); };

  function hitWindow(p) {
    return windows.find(w => p.x >= w.x - 2 && p.x <= w.x + w.w + 2 && p.y >= w.y - 2 && p.y <= w.y + w.h + 2);
  }

  canvas.addEventListener('pointermove', function (e) {
    const r = canvas.getBoundingClientRect();
    mouse.nx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    boat.target = clamp(toWorld(e, 'sea').x, 60, W - 160);
    const p = toWorld(e, 'city');
    const over = hitWindow(p) || bells.some(b => Math.hypot(p.x - b.x, p.y - b.y - 6) < 14) ||
      Math.hypot(toWorld(e, 'sea').x - lighthouse.x, p.y - (lighthouse.y - 30)) < 30 ||
      gulls.some(g => Math.hypot(toWorld(e, 'sky').x - g.x, p.y - g.y) < 30);
    canvas.style.cursor = over ? 'pointer' : 'default';
    if (reduced) paintOnce();
  });
  canvas.addEventListener('pointerleave', function () { mouse.nx = 0; });

  canvas.addEventListener('click', function (e) {
    const p = toWorld(e, 'city');
    const w = hitWindow(p);
    if (w) { w.lit = !w.lit; w.user = true; sfx('toggle'); if (reduced) paintOnce(); return; }
    const b = bells.find(b => Math.hypot(p.x - b.x, p.y - b.y - 6) < 14);
    if (b) { b.swing = 0.5; sfx('pickup'); return; }
    const ps = toWorld(e, 'sea');
    if (Math.hypot(ps.x - lighthouse.x, ps.y - (lighthouse.y - 30)) < 30) { lighthouse.on = !lighthouse.on; sfx('select'); if (reduced) paintOnce(); return; }
    const pk = toWorld(e, 'sky');
    const near = gulls.filter(g => Math.hypot(pk.x - g.x, pk.y - g.y) < 60);
    if (near.length) {
      near.forEach(function (g) { g.scared = 220; g.vx = (g.x - pk.x) / 12 + (Math.random() - 0.5) * 2; g.vy = -1.6 - Math.random(); });
      sfx('back');
    }
  });

  /* ── Arranque perezoso ─────────────────────────────────────────── */
  function init() {
    resize();
    updateSky();
    box.classList.add('ready');
    if ('ResizeObserver' in window) new ResizeObserver(function () { resize(); if (!running) paintOnce(); }).observe(box);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries.some(e => e.isIntersecting);
        if (visible && !document.hidden) start(); else stop();
      }, { rootMargin: '100px 0px' }).observe(box);
    } else start();
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else if (visible) start(); });
    if (reduced) paintOnce();
  }
  init();
})();
