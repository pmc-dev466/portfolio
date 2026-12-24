/**
 * Footer: un embalse de la Sierra de Cádiz en pixel art con tramado.
 *
 * - La escena se calcula en baja resolución como un mapa de tonos (0 = tinta,
 *   4 = crema) y se cuantiza a una paleta de cinco colores con una matriz de
 *   Bayer 8×8. Cambiar de momento del día es cambiar de paleta y de ambiente;
 *   el fundido entre dos momentos usa la misma matriz.
 * - La hora es la de Cádiz, y el amanecer y el atardecer son los reales del
 *   día. El tiempo que hace (niebla, tormenta…) es un guion fijo, no una
 *   previsión: ver PHASES.
 * - La línea de tiempo es un <input type="range"> transparente sobre un
 *   canvas: teclado, táctil y lectores de pantalla funcionan de serie.
 * - Clic o toque en la escena: ondas en el agua (la barca acude), o
 *   relámpago si hay tormenta. Los sonidos usan window.Sfx.
 * - Solo anima con el footer en pantalla y la pestaña visible; con «reducir
 *   movimiento» pinta fotogramas fijos, sin fundidos ni relámpagos.
 *
 * Sin dependencias ni imágenes: todo es procedimental y con semilla fija.
 */
(function () {
  'use strict';

  const footer = document.getElementById('lake');
  const scene = document.getElementById('lake-scene');
  const range = document.getElementById('lake-time');
  if (!footer || !scene || !range || !document.createElement('canvas').getContext) return;

  const statusEl = document.getElementById('lake-status');
  const nowBtn = document.getElementById('lake-now');
  const timeline = document.getElementById('lake-timeline');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ── Utilidades ────────────────────────────────────────────────── */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const mod = (a, n) => ((a % n) + n) % n;

  function hash(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177);
    return ((h ^ h >>> 16) >>> 0) / 4294967296;
  }

  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = smooth(x - xi), v = smooth(y - yi);
    return lerp(
      lerp(hash(xi, yi), hash(xi + 1, yi), u),
      lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
  }
  const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 9, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3 + 7) * 0.15;

  /* Matriz de Bayer 8×8 normalizada a (0, 1) */
  const BAYER = new Float32Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let v = 0;
      for (let b = 0; b < 3; b++) {
        const xb = x >> b & 1, yb = y >> b & 1;
        v |= (xb ^ yb) << (5 - 2 * b) | yb << (4 - 2 * b);
      }
      BAYER[y * 8 + x] = (v + 0.5) / 64;
    }
  }

  /* ── Hora y sol en Cádiz ───────────────────────────────────────── */
  const LAT = 36.53, LON = -6.30, RAD = Math.PI / 180;
  const madrid = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
  });

  /* Minuto del día, y amanecer, atardecer y mediodía solar en minutos locales */
  function solarDay() {
    const now = new Date(), p = {};
    madrid.formatToParts(now).forEach(x => { p[x.type] = Number(x.value); });
    const minute = p.hour * 60 + p.minute;
    const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const offset = Math.round((local - now.getTime()) / 60000 / 15) * 15;
    const doy = (Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(p.year, 0, 0)) / 864e5;
    const g = 2 * Math.PI / 365 * (doy - 1);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
    const noon = 720 - 4 * LON - eq + offset;
    const half = 4 / RAD * Math.acos(Math.cos(90.833 * RAD) / (Math.cos(LAT * RAD) * Math.cos(dec)) - Math.tan(LAT * RAD) * Math.tan(dec));
    return { minute: minute, noon: noon, rise: noon - half, set: noon + half, dec: dec };
  }

  /* Seno de la altura del sol: da la altura de las barras */
  function sunHeight(day, m) {
    return Math.sin(LAT * RAD) * Math.sin(day.dec) +
      Math.cos(LAT * RAD) * Math.cos(day.dec) * Math.cos((m - day.noon) / 4 * RAD);
  }

  /* ── Momentos del día ──────────────────────────────────────────────
     pal: cinco colores, de tinta a crema. El primero es también el fondo
     de la barra inferior y el último el del texto: su contraste importa.
     El resto son tonos (0–4) o intensidades (0–1). */
  const PHASES = {
    night:  { pal: ['#0a1024', '#142449', '#274472', '#6590b5', '#fbe9b8'], top: 0.45, hor: 2.05, glow: 1.2, peak: 1.0, lit: 0.6, hill: 0.75, wall: 1.7, stars: 1, clouds: 0, windows: 1, icon: 'moon' },
    dawn:   { pal: ['#26284a', '#903f5c', '#cf5f60', '#f6a27c', '#ffe9c4'], top: 1.0, hor: 3.1, glow: 0.9, peak: 2.1, lit: 0.7, hill: 1.6, wall: 3.7, clouds: 0.35, fog: 1, birds: 1, icon: 'sun' },
    morning:{ pal: ['#15383e', '#28675f', '#4f9a86', '#f2c28d', '#fdeecb'], top: 1.0, hor: 3.1, glow: 0.8, peak: 2.0, lit: 0.8, hill: 1.45, wall: 3.9, clouds: 0.6, fog: 0.35, birds: 1, icon: 'sun' },
    day:    { pal: ['#0f3a4c', '#1666a0', '#2f92c0', '#7fcbd2', '#fff6dc'], top: 1.0, hor: 3.0, glow: 1.0, peak: 2.05, lit: 1.15, hill: 1.5, wall: 4, clouds: 1, birds: 1, icon: 'sun' },
    cloudy: { pal: ['#142c3a', '#264f69', '#447a92', '#83aebb', '#e6ecdc'], top: 0.9, hor: 2.5, glow: 0, peak: 1.6, lit: 0.3, hill: 1.2, wall: 3.3, overcast: 0.8, icon: 'cloud' },
    storm:  { pal: ['#111f28', '#29464f', '#4f7474', '#8aab9f', '#ece8cc'], top: 0.7, hor: 2.3, glow: 0, peak: 1.4, lit: 0.2, hill: 1.0, wall: 3.1, overcast: 1.1, rain: 1, windows: 1, icon: 'drop' },
    clearing:{ pal: ['#17302f', '#28695f', '#6a9a72', '#f0b056', '#ffe9b0'], top: 1.0, hor: 3.1, glow: 1.0, peak: 1.9, lit: 0.9, hill: 1.3, wall: 3.8, clouds: 1, birds: 1, icon: 'sun' },
    sunset: { pal: ['#2a1a20', '#8a2b28', '#cb5128', '#f5963c', '#ffe19a'], top: 1.0, hor: 3.1, glow: 1.0, peak: 1.5, lit: 0.5, hill: 1.0, wall: 2.4, clouds: 0.8, birds: 1, windows: 1, icon: 'sun' },
    dusk:   { pal: ['#181a36', '#3a3460', '#8a4a6c', '#e5806a', '#ffd9a8'], top: 0.8, hor: 2.9, glow: 0.6, peak: 1.2, lit: 0.3, hill: 0.8, wall: 1.8, stars: 0.5, clouds: 0.3, windows: 1, icon: 'moon' }
  };
  Object.keys(PHASES).forEach(function (k) {
    const p = PHASES[k];
    ['stars', 'clouds', 'fog', 'birds', 'overcast', 'rain', 'windows'].forEach(n => { p[n] = p[n] || 0; });
    p.key = k;
    /* Los colores como enteros ABGR, el orden de ImageData en little-endian */
    p.rgba = p.pal.map(c => (255 << 24 | parseInt(c.slice(5, 7), 16) << 16 | parseInt(c.slice(3, 5), 16) << 8 | parseInt(c.slice(1, 3), 16)) >>> 0);
  });

  function phaseAt(day, m) {
    if (m < day.rise - 40 || m >= day.set + 60) return PHASES.night;
    if (m < day.rise + 60) return PHASES.dawn;
    if (m >= day.set + 12) return PHASES.dusk;
    if (m >= day.set - 65) return PHASES.sunset;
    const f = (m - day.rise) / (day.set - day.rise);
    if (f < 0.26) return PHASES.morning;
    if (f < 0.54) return PHASES.day;
    if (f < 0.63) return PHASES.cloudy;
    if (f < 0.77) return PHASES.storm;
    return PHASES.clearing;
  }

  /* ── Lienzos ───────────────────────────────────────────────────── */
  function makeCanvas(cls, parent) {
    const c = document.createElement('canvas');
    c.className = cls;
    c.setAttribute('aria-hidden', 'true');
    parent.insertBefore(c, parent.firstChild);
    return c;
  }
  const canvas = makeCanvas('lake-canvas', scene);
  const ctx = canvas.getContext('2d');
  const hoursCanvas = makeCanvas('lake-hours', timeline);
  const hctx = hoursCanvas.getContext('2d');

  let W = 0, H = 0, HY = 0, cell = 3;      // tamaño en píxeles de arte; HY = orilla
  let CX = 0, SC = 1;                      // centro y escala horizontal
  let textL = 0, textR = 0, textB = 0;     // zona del rótulo
  let colR = 0;                            // borde derecho de la columna de contenido
  let image, out, tone, toneB;

  /* ── Terreno: se construye una vez por tamaño ──────────────────── */
  const SKY = 0, PEAK = 1, HILL = 2, TREE = 3, WALL = 4, SHADE = 5, ROOF = 6, GLASS = 7, INK = 8;
  const PEAK_X = -28;                      // cumbre, respecto al centro
  let kind, relief, side, fore, streak, STW, STH, mist, clouds, stars, reeds, house;

  /* # contorno · W fachada · w fachada en sombra · R tejado · o ventana */
  const HOUSE = [
    '.........................##......',
    '.......#.................##......',
    '......###...###############......',
    '.....##W##.##RRRRRRRRRRRRR##.....',
    '....##WWW##RRRRRRRRRRRRRRRR##....',
    '...##WWWWW##RRRRRRRRRRRRRRRR##...',
    '..##WW###WW##RRRRRRRRRRRRRRRR##..',
    '.##WWW#o#WWW###################..',
    '##WWWW###WWWW##wwwwwwwwwwwwwww#..',
    '..WWWWWWWWWWWwwwwwwwwwwwwwwwww...',
    '..WWWooWooWWWwwoowwww##wwwoowwwww',
    '..WWWooWooWWWwwoowww####wwoowwwww',
    '..WWWooWooWWWwwoowww####wwoowwwww',
    '..WWWWWWWWWWWwwwwwww####wwwwwwwww',
    '..WWWWWWWWWWWwwwwwww####wwwwwwwww',
    '#################################'
  ];

  const narrow = () => W < 260;

  function put(x, y, k, r) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || x >= W || y < 0 || y >= HY) return;
    const i = y * W + x;
    kind[i] = k; relief[i] = r || 0;
  }

  function mountain(px, height, halfL, halfR, seed, k) {
    for (let x = 0; x < W; x++) {
      const d = x - px, half = d < 0 ? halfL : halfR;
      const f = 1 - Math.abs(d) / half;
      if (f <= 0) continue;
      const rough = (fbm(x * 0.11 + seed, seed) - 0.5) * height * 0.34 * Math.min(1, f * 4) * (0.35 + 0.65 * Math.min(1, (1 - f) * 6));
      const top = HY - Math.round(Math.pow(f, 1.25) * height + rough);
      for (let y = Math.max(0, top); y < HY; y++) {
        const depth = y - (HY - height);
        /* La arista baja serpenteando desde la cumbre y separa las dos caras */
        const ridge = px + (noise(y * 0.09, seed) - 0.5) * Math.min(16, depth * 0.5) + depth * 0.12;
        const s = x < ridge ? -1 : 1;
        const gully = noise((x - ridge) / (6 + depth * 0.07) + seed, y * 0.05 + s * 3) - 0.5;
        const grain = noise(x * 0.45 + seed, y * 0.3) - 0.5;
        const i = y * W + x;
        kind[i] = k;
        relief[i] = gully * 1.5 + grain * 0.7;
        side[i] = s;
      }
    }
  }

  function conifer(x, base, h, seed) {
    for (let j = 0; j < h; j++) {
      const f = j / h;
      const w = f * h * 0.24 * (0.55 + 0.75 * (j % 4) / 3) + (hash(j, seed) < 0.4 ? 0.8 : 0);
      for (let d = -Math.floor(w); d <= Math.floor(w); d++) {
        /* Copa con algo de luz por un lado, para que no sea una mancha plana */
        put(x + d, base - h + j, TREE, d < 0 && hash(x + d, j + seed) < 0.45 ? 0.55 : -0.25);
      }
    }
    put(x, base, TREE, -0.4);
  }

  function buildTerrain() {
    const n = W * H;
    kind = new Uint8Array(n); relief = new Float32Array(n); side = new Int8Array(n); fore = new Uint8Array(n);

    /* Sierra: planos de atrás hacia delante */
    const px = Math.round(CX + PEAK_X * SC);
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const mx = CX + k * 128 * SC + (hash(k, 5) - 0.5) * 40;
      mountain(mx, HY * (0.27 + hash(k, 6) * 0.17) * (narrow() ? 0.6 : 1), 95, 105, k * 13 + 60, HILL);
    }
    const tall = narrow() ? 0.74 : 1;
    mountain(px + 46 * SC, HY * (narrow() ? 0.24 : 0.44), 50 * SC, 74 * SC, 31, PEAK);
    mountain(px, HY * 0.68 * tall, 74 * SC, 88 * SC, 11, PEAK);

    /* Torre vigía en el risco pequeño */
    const tx = Math.round(px + 46 * SC);
    let ty = 0;
    while (ty < HY - 1 && kind[ty * W + tx] === SKY) ty++;
    for (let j = -7; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      if (j === -7 && (i === -1 || i === 1)) continue;
      put(tx + i, ty + j, i < 0 ? SHADE : ROOF);
    }

    /* Arboleda de la otra orilla */
    for (let x = 0; x < W; x++) {
      const h = 4 + fbm(x * 0.07, 40) * 12;
      for (let j = 0; j < h; j++) {
        put(x, HY - 1 - j, TREE, noise(x * 0.5, j * 0.6) * 1.1 + 0.25 + j / h * 0.35);
      }
    }
    for (let x = 4; x < W; x += 5 + Math.floor(hash(x, 71) * 13)) {
      if (noise(x * 0.03, 77) > 0.42) conifer(x, HY - 1, 8 + Math.floor(hash(x, 72) * 9), x);
    }

    /* Casa y pinar */
    house = { x: Math.round(CX + 62 * SC), y: HY - HOUSE.length };
    for (let k = 0; k < 13; k++) {
      const x = house.x + 26 + k * 7 + hash(k, 80) * 6;
      conifer(Math.round(x), HY - 1, 20 + Math.floor(hash(k, 81) * 20 + Math.min(k, 6) * 2), k * 7);
    }
    conifer(house.x - 7, HY - 1, 17, 501);
    conifer(house.x - 13, HY - 1, 11, 502);
    for (let k = 0; k < 9; k++) {
      const x = CX - 150 * SC - k * 9 - hash(k, 90) * 6;
      conifer(Math.round(x), HY - 1, 18 + Math.floor(hash(k, 91) * 17 + k), k * 11 + 300);
    }
    const codes = { '#': INK, W: WALL, w: SHADE, R: ROOF, o: GLASS };
    HOUSE.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (codes[row[x]]) put(house.x + x, house.y + y, codes[row[x]], (x + y) % 5 === 0 ? 0.5 : 0);
    });
    for (let x = 0; x < W; x++) put(x, HY - 1, INK);

    /* Primer plano: hierba recortada que se funde con la barra inferior */
    for (let x = 0; x < W; x++) {
      const edge = Math.abs(x - CX) / (W / 2);
      const bank = 5 + edge * edge * 11 + fbm(x * 0.03, 12) * 7;
      const grass = q => Math.pow(hash(q, 13), 3) * (6 + edge * 10);
      const blade = Math.max(grass(x), grass(x - 1) * 0.6, grass(x + 1) * 0.45);
      for (let y = Math.max(HY, Math.round(H - bank - blade)); y < H; y++) fore[y * W + x] = 1;
    }
    reeds = [];
    for (let x = 3; x < W; x += 4 + Math.floor(hash(x, 21) * 9)) {
      const edge = Math.abs(x - CX) / (W / 2);
      if (hash(x, 22) < edge * 0.95 - 0.12) reeds.push({ x: x, h: 20 + edge * 12 + hash(x, 23) * 16, head: hash(x, 24) < 0.6, ph: hash(x, 25) * 6 });
    }

    /* Vetas del agua: ruido muy estirado, en mosaico horizontal */
    STW = 512; STH = 64;
    streak = new Float32Array(STW * STH);
    for (let y = 0; y < STH; y++) for (let x = 0; x < STW; x++) {
      const f = x / STW;
      const a = noise(x * 0.075, y * 0.9) * 0.6 + noise(x * 0.2, y * 1.7 + 50) * 0.4;
      const b = noise((x - STW) * 0.075, y * 0.9) * 0.6 + noise((x - STW) * 0.2, y * 1.7 + 50) * 0.4;
      streak[y * STW + x] = f > 0.75 ? lerp(a, b, (f - 0.75) * 4) : a;
    }
    /* Cielo cubierto y niebla */
    mist = new Float32Array(STW * 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < STW; x++) {
      const f = x / STW;
      const a = fbm(x * 0.022, y * 0.075), b = fbm((x - STW) * 0.022, y * 0.075);
      mist[y * STW + x] = f > 0.75 ? lerp(a, b, (f - 0.75) * 4) : a;
    }

    /* Cúmulos: círculos sobre una base plana, más claros arriba */
    clouds = [];
    const total = Math.max(5, Math.round(W / 62));
    for (let k = 0; k < total; k++) {
      const cw = Math.round((36 + hash(k, 31) * 46) * (0.6 + 0.4 * SC)), ch = Math.round(cw * 0.32);
      const px2 = new Float32Array(cw * ch).fill(-1);
      const lobes = [];
      for (let b = 0; b < 9; b++) {
        const u = (b + 0.5) / 9;
        lobes.push([u * cw, ch - 1, ch * (0.3 + 0.65 * Math.sin(u * Math.PI) * (0.55 + hash(k * 9 + b, 32) * 0.45))]);
      }
      for (let x = 0; x < cw; x++) {
        let first = -1;
        for (let y = 0; y < ch; y++) {
          const wob = (noise(x * 0.5 + k * 40, y * 0.5) - 0.5) * 3;
          const inside = lobes.some(l => (x - l[0]) ** 2 + ((y - l[1]) * 1.05) ** 2 < (l[2] + wob) ** 2);
          if (!inside) continue;
          if (first < 0) first = y;
          px2[y * cw + x] = clamp(1.25 - (y - first) / ch * 1.15 - noise(x * 0.18 + k, y * 0.3) * 0.5, 0, 1);
        }
      }
      clouds.push({ w: cw, h: ch, px: px2, x: (k + hash(k, 33) * 0.7) / total, y: HY * (0.52 + hash(k, 34) * 0.2), v: 0.6 + hash(k, 35) * 0.8 });
    }

    stars = [];
    for (let k = 0; k < W * 0.42; k++) {
      stars.push({ x: Math.floor(hash(k, 51) * W), y: Math.floor(Math.pow(hash(k, 52), 1.3) * HY * 0.85), ph: hash(k, 53) * 6.28, big: hash(k, 54) < 0.07 });
    }
  }

  /* ── Estado ────────────────────────────────────────────────────── */
  let day = solarDay();
  let minute = day.minute, live = true;
  let phase = phaseAt(day, minute), prevPhase = null, fadeStart = 0;
  let flash = null, nextBolt = 0;
  const ripples = [];
  const boat = { x: 0, target: 0, dir: 1 };
  const FADE = 650;

  /* Sol o luna: arco de izquierda a derecha entre su salida y su puesta */
  function astro(m) {
    const isDay = m >= day.rise - 40 && m < day.set + 12;
    let f;
    if (isDay) f = (m - day.rise) / (day.set - day.rise);
    else {
      const len = 1440 - (day.set - day.rise);
      f = mod(m - day.set, 1440) / len;
    }
    /* Sale por la izquierda, pasa entre el rótulo y el reloj y se pone en el
       hueco entre el risco y la casa: nunca queda tapado por el pinar */
    const k = Math.min(W / 330, 1.15);
    return {
      day: isDay,
      x: CX + (-135 + 395 * f - 210 * f * f) * k,
      /* El exponente lo despega pronto de los árboles; en móvil el arco es
         más bajo para no cruzarse con el texto */
      y: f <= 0 || f >= 1 ? HY + 14 * (f <= 0 ? -f : f - 1) * 8
        : HY - 4 - Math.pow(Math.sin(f * Math.PI), 0.6) * HY * (narrow() ? 0.47 : isDay ? 0.71 : 0.76),
      r: narrow() ? 8 : isDay ? 11 : 9
    };
  }

  /* ── Mapa de tonos de un momento ───────────────────────────────── */
  function paint(buf, p, t) {
    const a = astro(minute);
    const sec = t / 1000;
    const sunSide = a.x < CX + PEAK_X * SC ? -1 : 1;
    const showAstro = p.overcast === 0;

    /* Cielo */
    for (let y = 0; y < HY; y++) {
      const g = smooth((y / HY - 0.32) / 0.63);
      const base = lerp(p.top, p.hor, g);
      const my = (y + 20) % 128, mo = Math.floor(sec * 2.2);
      for (let x = 0; x < W; x++) {
        let v = base;
        if (showAstro) {
          const dx = x - a.x, dy = y - a.y, d = Math.sqrt(dx * dx + dy * dy);
          if (d < 95) v += p.glow * 1.5 * (1 - d / 95) * (1 - d / 95);
          if (v > 3.45) v = 3.45;
        } else {
          const c = mist[my * STW + (x + mo) % STW];
          v += (c - 0.5) * 3.4 * p.overcast;
        }
        /* Detrás del rótulo el cielo se queda oscuro, para que se lea */
        const away = Math.max(x - textR, textL - x, y - textB, 0);
        if (away < 40) v = Math.min(v, 1.15 + away * 0.07);
        buf[y * W + x] = v;
      }
    }
    if (p.stars) {
      for (let k = 0; k < stars.length * p.stars; k++) {
        const s = stars[k], tw = Math.sin(sec * 1.4 + s.ph);
        if (tw < -0.55 && !reduced.matches) continue;
        const i = s.y * W + s.x;
        if (buf[i] > 3.4) continue;
        buf[i] = s.big ? 4 : 3.2 + tw * 0.6;
        if (s.big && tw > 0.2) [i - 1, i + 1, i - W, i + W].forEach(j => { if (j >= 0 && j < W * HY) buf[j] = 2.9; });
      }
    }
    if (p.clouds) {
      const seen = Math.round(clouds.length * p.clouds), wide = W + 90;
      const lo = p.stars ? 1.6 : 2.7;
      for (let k = 0; k < seen; k++) {
        const c = clouds[k];
        const ox = Math.floor(mod(c.x * wide + sec * c.v, wide)) - 80, oy = Math.round(c.y - c.h / 2);
        for (let y = 0; y < c.h; y++) for (let x = Math.max(0, -ox); x < c.w && x + ox < W; x++) {
          const q = c.px[y * c.w + x];
          if (q >= 0 && y + oy >= 0) buf[(y + oy) * W + x + ox] = lerp(lo, 4.1, q) - (1 - p.clouds) * 0.7;
        }
      }
    }
    /* El disco va delante de las nubes: es el protagonista */
    if (showAstro) {
      for (let y = Math.max(0, Math.floor(a.y - a.r)); y <= a.y + a.r && y < HY; y++) {
        for (let x = Math.max(0, Math.floor(a.x - a.r)); x <= a.x + a.r && x < W; x++) {
          const dx = x - a.x, dy = y - a.y;
          if (dx * dx + dy * dy >= a.r * a.r) continue;
          const crater = !a.day && ((dx + 3) ** 2 + (dy + 2) ** 2 < 7 || (dx - 3) ** 2 + (dy - 3) ** 2 < 4 || (dx - 4) ** 2 + (dy + 4) ** 2 < 2);
          buf[y * W + x] = crater ? 3 : 4;
        }
      }
    }
    if (p.birds) {
      for (let k = 0; k < 6; k++) {
        const bx = Math.round(CX + 4 * SC + k * 8 + Math.sin(sec * 0.13 + k) * 12 + (k % 2) * 4);
        const by = Math.round(HY * (narrow() ? 0.5 : 0.36) + (k % 3) * 5 + Math.sin(sec * 0.4 + k * 2) * 3);
        const up = Math.sin(sec * 6 + k * 1.7) > 0 ? 1 : 0;
        [[0, 0], [-1, -up], [1, -up], [-2, -up], [2, -up], [-3, 1 - up], [3, 1 - up]].forEach(d => {
          const x = bx + d[0], y = by + d[1];
          if (x >= 0 && x < W && y >= 0) buf[y * W + x] = 0;
        });
      }
    }

    /* Tierra */
    const glass = p.windows ? 4 : 0.6;
    for (let i = 0, n = W * HY; i < n; i++) {
      const k = kind[i];
      if (k === SKY) continue;
      const y = (i / W) | 0, low = y / HY;
      let v;
      if (k === PEAK) v = p.peak + (side[i] === sunSide ? p.lit : -0.35) + relief[i] * (0.45 + p.lit * 0.5) + (low - 0.5) * 0.7;
      else if (k === HILL) v = p.hill + (side[i] === sunSide ? 0.35 : -0.2) + relief[i] * 0.45 + (low - 0.6) * 0.8;
      else if (k === TREE) v = relief[i] * (0.35 + p.hill * 0.55);
      else if (k === WALL) v = p.wall;
      else if (k === SHADE) v = p.wall - 0.75;
      else if (k === ROOF) v = p.hill * 0.75 + relief[i];
      else if (k === GLASS) v = glass;
      else v = 0;
      buf[i] = v;
    }
    /* Niebla baja, pegada al agua */
    if (p.fog) {
      const mo = Math.floor(sec * 3);
      for (let y = Math.floor(HY * 0.62); y < HY - 1; y++) {
        const band = Math.sin((y / HY - 0.62) / 0.38 * Math.PI);
        for (let x = 0; x < W; x++) {
          const i = y * W + x, k = kind[i];
          if (k >= WALL) continue;
          const q = clamp((mist[(y % 128) * STW + (x + mo) % STW] - 0.36) * 3, 0, 1) * band * p.fog;
          buf[i] = lerp(buf[i], 3.15, q * (k === TREE ? 0.55 : 0.85));
        }
      }
    }
    /* Humo de la chimenea */
    if (!p.rain) {
      for (let k = 0; k < 9; k++) {
        const life = mod(sec * 0.22 + k / 9, 1);
        const x = Math.round(house.x + 26 + life * 9 + Math.sin(sec + k * 2) * 1.5 * life), y = Math.round(house.y - 1 - life * 20);
        const r = life * 2;
        for (let j = -r; j <= r; j++) for (let q = -r; q <= r; q++) {
          const xx = Math.round(x + q), yy = Math.round(y + j);
          if (xx >= 0 && xx < W && yy >= 0) { const i = yy * W + xx; buf[i] = lerp(buf[i], 3.1, 0.7 * (1 - life)); }
        }
      }
    }

    /* Agua: reflejo desplazado por filas, vetas y brillo del astro */
    const rows = H - HY;
    for (let y = HY; y < H; y++) {
      const d = y - HY, depth = d / rows;
      const src = clamp(Math.round(HY - 2 - d * 1.45), 0, HY - 1) * W;
      const wob = Math.round(Math.sin(d * 1.25 - sec * 1.7) * (0.6 + depth * 2.6) + Math.sin(d * 0.5 + sec * 0.9) * depth * 2);
      const sr = (d % STH) * STW, s1 = Math.floor(sec * (1.5 + depth * 4)) + d * 37, s2 = STW * 64 - Math.floor(sec * (1 + depth * 3)) + d * 91;
      const body = lerp(p.hor - 0.55, p.top + 0.45, depth);
      const half = a.r * (0.5 + depth * 2.3);
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const n1 = streak[sr + (x + s1) % STW], n2 = streak[sr + (x + s2) % STW];
        const ref = buf[src + clamp(x + wob, 0, W - 1)];
        let v = lerp(Math.min(ref, 3.3), body, 0.3 + depth * 0.35) + (n1 + n2 - 1) * (1.1 + depth * 1.3);
        if (v > 3.4) v = 3.4;
        if (showAstro) {
          const g = Math.abs(x - a.x + wob * 0.7) / half;
          if (g < 1.25 && n1 * 0.55 + n2 * 0.45 > 0.3 + g * 0.33) v = 4;
        }
        buf[i] = v;
      }
    }
    for (let x = 0; x < W; x++) buf[HY * W + x] = Math.min(buf[HY * W + x], 0.7);

    /* Embarcadero */
    for (let x = house.x - 24; x < house.x + 8; x++) {
      if (x < 0 || x >= W) continue;
      buf[(HY + 1) * W + x] = 0;
      if ((x - house.x) % 8 === 0) for (let j = 2; j < 6; j++) buf[(HY + j) * W + x] = 0;
    }

    /* Barca con reflejo */
    const bx = Math.round(boat.x), by = HY + Math.round(rows * 0.36) + (Math.sin(sec * 1.6) > 0.3 ? 1 : 0);
    ['#.................#', '.##WWWWWWWWWWWWW##', '..##WWWWWWWWWWW##.', '....###########...', '....+..+.++++..+..', '......++...++.....'].forEach((row, j) => {
      for (let q = 0; q < row.length; q++) {
        const ch = row[boat.dir > 0 ? q : row.length - 1 - q], x = bx + q - 9;
        if (ch !== '.' && x >= 0 && x < W) buf[(by + j) * W + x] = ch === '#' ? 0 : ch === 'W' ? p.wall : 0.6;
      }
    });

    /* Ondas: las del visitante y las de la lluvia */
    const ring = (cx, cy, r, v) => {
      for (let q = 0; q < 40; q++) {
        const x = Math.round(cx + Math.cos(q * 0.157) * r), y = Math.round(cy + Math.sin(q * 0.157) * r * 0.32);
        if (x >= 0 && x < W && y > HY && y < H) buf[y * W + x] = v;
      }
    };
    ripples.forEach(r => {
      const age = (t - r.t) / 1000;
      ring(r.x, r.y, age * 12, 4 - age * 0.6);
      if (age > 0.35) ring(r.x, r.y, (age - 0.35) * 12, 3.6 - age * 0.6);
    });
    if (p.rain) {
      const f = Math.floor(sec * 12);
      for (let k = 0; k < W * 0.09; k++) {
        const born = Math.floor((f + k * 5) / 9), age = (f + k * 5) % 9;
        if (age < 6) ring(hash(k, born) * W, HY + 5 + hash(born, k) * (rows - 14), age * 0.9, 3.5);
      }
      for (let k = 0; k < W * 0.55; k++) {
        const len = 4 + (k % 5), sp = 7 + (k % 4) * 1.5;
        const y0 = mod(hash(k, 61) * H + f * sp, H + 12) - 12;
        const x0 = mod(hash(k, 62) * W - Math.floor((hash(k, 61) * H + f * sp) / (H + 12)) * 37 - y0 * 0.35, W);
        for (let j = 0; j < len; j++) {
          const x = Math.round(x0 - j * 0.35), y = Math.round(y0 + j);
          if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = k % 3 ? 3 : 3.9;
        }
      }
      if (flash) flash.path.forEach(q => { if (q[0] >= 0 && q[0] < W) buf[q[1] * W + q[0]] = 4; });
    }

    /* Juncos y orilla */
    for (let i = HY * W, n = W * H; i < n; i++) if (fore[i]) buf[i] = 0;
    reeds.forEach(r => {
      const sway = Math.sin(sec * (p.rain ? 2.4 : 0.9) + r.ph) * (p.rain ? 3 : 1.4);
      for (let j = 0; j < r.h; j++) {
        const f = j / r.h, x = Math.round(r.x + sway * f * f), y = H - 1 - j;
        if (x < 0 || x >= W) continue;
        buf[y * W + x] = 0;
        if (r.head && f > 0.72 && f < 0.93 && x + 1 < W) buf[y * W + x + 1] = 0;
        if (f < 0.5 && f > 0.3 && x + 2 < W) buf[y * W + x + (j % 3 ? 1 : 2)] = 0;
      }
    });
  }

  /* ── Reloj de píxeles ──────────────────────────────────────────── */
  /* Cada cifra es una lista de trazos en una celda de 10×20 */
  const GLYPHS = {
    0: [[0, 2, 0, 18], [10, 2, 10, 18], [2, 0, 8, 0], [2, 20, 8, 20]],
    1: [[5, 0, 5, 20], [1, 3, 5, 0], [1, 20, 9, 20]],
    2: [[0, 2, 2, 0], [2, 0, 8, 0], [10, 2, 10, 7], [10, 7, 0, 18], [0, 20, 10, 20]],
    3: [[0, 0, 10, 0], [10, 0, 5, 8], [5, 8, 8, 9], [10, 11, 10, 18], [8, 20, 2, 20], [2, 20, 0, 18]],
    4: [[7, 0, 0, 13], [0, 13, 10, 13], [8, 7, 8, 20]],
    5: [[10, 0, 1, 0], [1, 0, 0, 8], [0, 8, 8, 8], [10, 10, 10, 18], [8, 20, 0, 20]],
    6: [[8, 0, 3, 0], [3, 0, 0, 4], [0, 4, 0, 18], [2, 20, 8, 20], [10, 18, 10, 11], [8, 9, 1, 9]],
    7: [[0, 0, 10, 0], [10, 0, 9, 5], [9, 5, 4, 20]],
    8: [[2, 0, 8, 0], [0, 2, 0, 7], [10, 2, 10, 7], [2, 9.5, 8, 9.5], [0, 12, 0, 18], [10, 12, 10, 18], [2, 20, 8, 20]],
    9: [[2, 0, 8, 0], [0, 2, 0, 8], [2, 10.5, 10, 10.5], [10, 2, 10, 16], [10, 16, 7, 20], [7, 20, 2, 20]],
    ':': [[2, 6, 2, 6], [2, 15, 2, 15]]
  };
  const GW = 15, GH = 25;
  const masks = {};
  Object.keys(GLYPHS).forEach(c => {
    const m = [];
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const px = x - 2, py = y - 2;
      const hit = GLYPHS[c].some(s => {
        const dx = s[2] - s[0], dy = s[3] - s[1], l = dx * dx + dy * dy;
        const u = l ? clamp(((px - s[0]) * dx + (py - s[1]) * dy) / l, 0, 1) : 0;
        return (px - s[0] - u * dx) ** 2 + (py - s[1] - u * dy) ** 2 < 4.6;
      });
      if (hit) m.push([x, y]);
    }
    masks[c] = m;
  });
  const slots = [0, 1, 2, 3, 4].map(() => ({ cur: null, prev: null, t: 0 }));
  const ROLL = 320;

  function clockText() {
    const m = Math.floor(minute);
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }

  function drawClock(t, pal) {
    const text = clockText(), adv = GW + 2, colon = 9;
    let x0 = colR - (adv * 4 + colon) + 2;
    const y0 = clockTop;
    for (let k = 0; k < 5; k++) {
      const s = slots[k], c = text[k];
      if (s.cur !== c) { s.prev = s.cur; s.cur = c; s.t = t; }
      const q = reduced.matches || s.prev === null ? 1 : clamp((t - s.t) / ROLL, 0, 1);
      const stamp = (ch, dy, keep) => {
        [[2, 2, pal[0]], [0, 0, pal[4]]].forEach(l => masks[ch].forEach(p => {
          const x = x0 + p[0] + l[0], y = y0 + p[1] + dy + l[1];
          if (x < 0 || x >= W || y < 0 || y >= H) return;
          if (keep < 1 && BAYER[(y & 7) * 8 + (x & 7)] > keep) return;
          out[y * W + x] = l[2];
        }));
      };
      if (q < 1) stamp(s.prev, -Math.round(smooth(q) * 14), 1 - q);
      stamp(s.cur, Math.round((1 - smooth(q)) * 14), q);
      x0 += c === ':' ? colon : adv;
    }
  }

  /* ── Composición del fotograma ─────────────────────────────────── */
  const EDGE = 12;               // filas en las que la página se deshace en cielo
  let clockTop = 20;

  function render(t) {
    const q = prevPhase ? clamp((t - fadeStart) / FADE, 0, 1) : 1;
    paint(tone, phase, t);
    if (q < 1) paint(toneB, prevPhase, t); else prevPhase = null;
    /* El relámpago invierte cielo y agua un instante; la orilla no, para que
       no se separe de la barra inferior */
    const inverted = flash && t - flash.t < 110;

    for (let y = 0; y < H; y++) {
      const edge = y < EDGE ? (y + 1) / (EDGE + 1) : 1;
      for (let x = 0; x < W; x++) {
        const i = y * W + x, b = BAYER[(y & 7) * 8 + (x & 7)];
        if (edge < 1 && b > edge) { out[i] = 0; continue; }
        const old = q < 1 && BAYER[(y + 3 & 7) * 8 + (x + 5 & 7)] > q;
        const p = old ? prevPhase : phase;
        let k = Math.floor((old ? toneB : tone)[i] + b);
        k = k < 0 ? 0 : k > 4 ? 4 : k;
        if (inverted && !fore[i]) k = 4 - k;
        out[i] = p.rgba[k];
      }
    }
    drawClock(t, inverted ? phase.rgba.slice().reverse() : phase.rgba);
    scene.classList.toggle('flash', Boolean(inverted));
    ctx.putImageData(image, 0, 0);
  }

  /* ── Línea de tiempo ───────────────────────────────────────────── */
  const ICONS = {
    sun: ['...#####...', '..#######..', '.#########.', '###########', '###########', '###########', '###########', '###########', '.#########.', '..#######..', '...#####...'],
    moon: ['...####....', '..####.....', '.####......', '####.......', '####.......', '####.......', '#####.....#', '.#####..###', '.#########.', '..#######..', '....###....'],
    cloud: ['...........', '....###....', '...#####...', '..#######..', '..########.', '.##########', '###########', '###########', '.#########.', '...........', '...........'],
    drop: ['.....#.....', '.....#.....', '....###....', '...#####...', '..#######..', '.#########.', '.#########.', '.#########.', '.#########.', '..#######..', '...#####...']
  };
  const THUMB = 28;              // ancho del tirador nativo, igual que en el CSS

  function drawHours() {
    const box = timeline.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const c = Math.max(1, Math.round((box.width < 560 ? 2 : 3) * dpr)) / dpr;
    const w = Math.floor(box.width / c), h = 24;
    if (!w) return;
    hoursCanvas.width = w; hoursCanvas.height = h;
    hoursCanvas.style.width = w * c + 'px'; hoursCanvas.style.height = h * c + 'px';
    const half = THUMB / 2 / c, at = m => half + m / 1440 * (w - half * 2);
    const tx = at(minute), top = Math.max(sunHeight(day, day.noon), 0.1);
    const bw = Math.max(2, Math.floor((w - half * 2) / 24 * 0.6));
    for (let k = 0; k < 24; k++) {
      const m = k * 60 + 30, x = Math.round(at(m) - bw / 2);
      const near = clamp((Math.abs(at(m) - tx) - 5) / 9, 0, 1);
      const bar = Math.round((3 + Math.max(0, sunHeight(day, m)) / top * (h - 5)) * near);
      hctx.fillStyle = phase.pal[m <= minute ? 3 : 2];
      hctx.fillRect(x, h - Math.max(1, bar), bw, Math.max(1, bar));
    }
    hctx.fillStyle = phase.pal[4];
    ICONS[phase.icon].forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === '#') hctx.fillRect(Math.round(tx) - 5 + x, h - 15 + y, 1, 1);
    });
  }

  /* ── Texto y colores del DOM ───────────────────────────────────── */
  const NAMES = ['ink', 'deep', 'mid', 'light', 'cream'];

  function word(key) {
    const all = window.I18N || {}, d = all[document.documentElement.lang] || all.es || {};
    return d[key] || '';
  }

  function syncDom() {
    NAMES.forEach((n, i) => footer.style.setProperty('--lake-' + n, phase.pal[i]));
    let label = word('lake.' + phase.key);
    if (phase.key === 'sunset' || phase.key === 'dawn') {
      const m = Math.round(phase.key === 'dawn' ? day.rise : day.set);
      label += ' · ' + String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    }
    statusEl.textContent = label;
    range.value = String(minute);
    range.setAttribute('aria-valuetext', clockText() + ', ' + label);
    nowBtn.hidden = live;
    drawHours();
  }

  function setMinute(m, t) {
    minute = m;
    const next = phaseAt(day, minute);
    if (next !== phase) {
      if (!reduced.matches) { prevPhase = phase; fadeStart = t; }
      phase = next;
      flash = null;
      nextBolt = t + 1400;
    }
    syncDom();
  }

  /* ── Bucle: 12 fps en reposo, fluido en las transiciones ───────── */
  let visible = false, raf = 0, last = 0, lastSim = 0;

  function busy(t) {
    return prevPhase || flash || slots.some(s => t - s.t < ROLL + 40);
  }

  function strike(t, x) {
    if (reduced.matches || !phase.rain || (flash && t - flash.t < 1500)) return;
    const path = [];
    let px = x === undefined ? Math.round(W * (0.15 + Math.random() * 0.7)) : x;
    const end = Math.round(HY * (0.6 + Math.random() * 0.25));
    for (let y = EDGE; y < end; y++) {
      if (Math.random() < 0.55) px += Math.random() < 0.5 ? -1 : 1;
      if (Math.random() < 0.09) { const d = Math.random() < 0.5 ? -1 : 1; for (let j = 0; j < 5; j++) path.push([px += d, y]); }
      path.push([px, y], [px + 1, y]);
    }
    flash = { t: t, path: path };
    nextBolt = t + 4500 + Math.random() * 5000;
  }

  function step(t) {
    const dt = Math.min(100, t - lastSim) / 1000;
    lastSim = t;
    const gap = boat.target - boat.x;
    if (Math.abs(gap) > 0.5) { boat.dir = gap > 0 ? 1 : -1; boat.x += clamp(gap, -1, 1) * dt * 9; }
    while (ripples.length && t - ripples[0].t > 2600) ripples.shift();
    if (flash && t - flash.t > 1600) flash = null;
    else if (flash && t - flash.t > 380) flash.path = [];
    if (phase.rain && t > nextBolt) strike(t);
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (t - last < (busy(t) ? 30 : 82)) return;
    last = t;
    step(t);
    render(t);
  }

  function wake() {
    const run = visible && !document.hidden && !reduced.matches;
    if (run && !raf) { lastSim = performance.now(); raf = requestAnimationFrame(frame); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  /* Sin bucle (reducir movimiento), cada cambio pinta un fotograma */
  function still() { if (!raf && W) render(reduced.matches ? 0 : performance.now()); }

  /* ── Tamaño ────────────────────────────────────────────────────── */
  function resize() {
    const cssW = scene.clientWidth, cssH = scene.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!cssW || !cssH) return;
    /* La celda mide un número entero de píxeles físicos: si no, el tramado
       hace aguas en pantallas con escala fraccionaria */
    const want = cssW < 760 ? 2 : cssW < 2800 ? 3 : 4;
    const c = Math.max(1, Math.round(want * dpr)) / dpr;
    const w = Math.ceil(cssW / c), h = Math.ceil(cssH / c);
    if (w !== W || h !== H || c !== cell) {
      const at = W ? boat.x / W : 0.36;
      cell = c; W = w; H = h; HY = Math.round(H * 0.64); CX = Math.round(W / 2);
      SC = clamp(W / 330, 0.58, 1.15);
      canvas.width = W; canvas.height = H;
      canvas.style.width = W * c + 'px'; canvas.style.height = H * c + 'px';
      image = ctx.createImageData(W, H);
      out = new Uint32Array(image.data.buffer);
      tone = new Float32Array(W * H); toneB = new Float32Array(W * H);
      const text = statusEl.parentNode, style = getComputedStyle(text);
      const pad = parseFloat(style.paddingLeft), r = text.getBoundingClientRect(), s = scene.getBoundingClientRect();
      colR = Math.round((r.right - s.left - pad) / c);
      textL = Math.round((r.left - s.left + pad) / c) - 4; textR = textL + Math.round(210 / c);
      textB = Math.round((statusEl.getBoundingClientRect().bottom - s.top) / c);
      clockTop = Math.round((r.top - s.top) / c) + 1;
      boat.x = boat.target = at * W;
      buildTerrain();
    }
    drawHours();
    still();
  }

  /* ── Eventos ───────────────────────────────────────────────────── */
  range.addEventListener('input', function () {
    live = false;
    setMinute(Number(range.value), performance.now());
    still();
  });
  range.addEventListener('change', function () { if (window.Sfx) window.Sfx.play('nav'); });

  nowBtn.addEventListener('click', function () {
    live = true;
    day = solarDay();
    setMinute(day.minute, performance.now());
    still();
    range.focus({ preventScroll: true });       // el botón se oculta: no perder el foco
    if (window.Sfx) window.Sfx.play('back');
  });

  scene.addEventListener('click', function (e) {
    const r = scene.getBoundingClientRect(), t = performance.now();
    const x = Math.round((e.clientX - r.left) / cell), y = Math.round((e.clientY - r.top) / cell);
    if (reduced.matches) return;
    if (y > HY) {
      ripples.push({ x: x, y: y, t: t });
      if (ripples.length > 8) ripples.shift();
      boat.target = clamp(x, 14, W - 14);
      if (window.Sfx) window.Sfx.play('select');
    } else if (phase.rain) {
      strike(t, x);
      if (window.Sfx) window.Sfx.play('over');
    }
  });

  setInterval(function () {
    if (!live || document.hidden) return;
    const next = solarDay();
    if (next.minute === minute) return;
    day = next;
    setMinute(day.minute, performance.now());
    still();
  }, 5000);

  document.addEventListener('visibilitychange', wake);
  reduced.addEventListener('change', function () { prevPhase = flash = null; wake(); still(); });
  new MutationObserver(syncDom).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  new ResizeObserver(resize).observe(scene);
  new IntersectionObserver(function (es) { visible = es[es.length - 1].isIntersecting; wake(); }).observe(scene);

  footer.classList.add('ready');
  syncDom();
  resize();
})();
