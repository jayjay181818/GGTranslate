// What every scene on the home page shares. Pictures are drawn small and scaled up, so each pixel is
// a real square. The page's words, chat and language list work without any of these files.
const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const make = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const INK = '#17131a';
const PINK = '#ff75b8';
const CONFETTI = [PINK, '#fff', '#f7d154', '#5cd6a9'];

// Runs a scene sixty steps a second, and only while it can be seen.
function run(target, step, draw) {
  let seen = false;
  let last = 0;
  let owed = 0;
  let request = 0;
  const frame = (now) => {
    request = 0;
    if (!seen) return;
    owed = Math.min(owed + Math.max(0, now - last), 60);
    last = now;
    for (; owed >= 16.6; owed -= 16.6) step();
    draw();
    request = requestAnimationFrame(frame);
  };
  new IntersectionObserver((entries) => {
    seen = entries.at(-1).isIntersecting;
    if (!seen || request) return;
    last = performance.now();
    request = requestAnimationFrame(frame);
  }).observe(target);
}

// Calls back with a new size, and once at the start.
function onSize(target, change) {
  let size = '';
  new ResizeObserver(() => {
    const now = `${target.clientWidth} ${target.clientHeight}`;
    if (now !== size) change();
    size = now;
  }).observe(target);
}

// A canvas with one pixel for every `scale` pixels of the screen.
function fit(canvas, scale) {
  canvas.width = Math.ceil(canvas.clientWidth / scale);
  canvas.height = Math.ceil(canvas.clientHeight / scale);
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  return { g, scale, w: canvas.width, h: canvas.height };
}
const sceneScale = (width) => (width < 700 ? 2 : width < 1200 ? 3 : 4);

function box(g, colour, x, y, w, h) {
  g.fillStyle = colour;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

function sky(g, w, h, ground, far) {
  ['#8fdcff', '#a1e2ff', '#b5e9ff', '#c9f0ff', '#ddf6ff'].forEach((colour, i) => box(g, colour, 0, ground * i / 5, w, h));
  for (let i = 0; i < 6; i++) {
    const loop = w + 90;
    const x = ((i * 97 + 30 - far * .12) % loop + loop) % loop - 60;
    const y = 16 + i * 41 % Math.max(1, Math.round(ground * .5));
    box(g, '#fff', x + 6, y, 22, 5);
    box(g, '#fff', x, y + 4, 40, 6);
    box(g, '#fff', x + 14, y - 4, 12, 5);
  }
  for (const [colour, up, height, length, speed] of [['#a9e2c8', 22, 11, 47, .18], ['#76cda3', 10, 8, 31, .4]]) {
    for (let x = 0; x < w; x += 2) {
      const p = (x + far * speed) / length;
      const y = Math.round((Math.sin(p) + Math.sin(p * 2.3 + 1) * .4) * height / 2) * 2;
      box(g, colour, x, ground - up - y, 2, h);
    }
  }
}

function soil(g, w, h, ground, far) {
  box(g, '#3c9466', 0, ground, w, 5);
  box(g, '#2d7550', 0, ground + 5, w, 1);
  box(g, '#8b5b40', 0, ground + 6, w, h);
  for (let i = 0; i < w / 14 + 2; i++) box(g, '#76492f', i * 14 - far % 14, ground + 10 + (Math.floor(far / 14) + i) * 7 % 11, 5, 2);
}

function bricks(g, x, y, w, h) {
  box(g, '#f3b18f', x, y, w, h);
  for (let row = 0; row * 4 < h; row++) {
    for (let left = row % 2 * 3 - 6; left < w; left += 6) {
      const from = Math.max(0, left);
      const width = Math.min(w, left + 5) - from;
      if (width > 0) box(g, row % 3 ? '#d9532c' : '#c4471f', x + from, y + row * 4, width, Math.min(3, h - row * 4));
    }
  }
}

function letterG(g, x, y) {
  ['01110', '10001', '10000', '10111', '10001', '10001', '01110'].forEach((row, j) => {
    [...row].forEach((on, i) => { if (on === '1') box(g, INK, x + i, y + j, 1, 1); });
  });
}

// The outline of the logo's speech bubble, 26 by 21.
function bubble(g, x, y) {
  box(g, INK, x + 1, y, 24, 18);
  box(g, INK, x, y + 1, 26, 16);
  box(g, INK, x + 1, y + 17, 6, 3);
  box(g, INK, x + 1, y + 19, 4, 2);
  box(g, INK, x + 1, y + 20, 2, 2);
}

// The logo, with legs. `foot` is 0 standing still, and 1 or 2 while running.
function hero(g, x, y, foot, inAir) {
  const legs = inAir ? [3, 4] : [foot === 2 ? 3 : 5, foot === 1 ? 3 : 5];
  box(g, INK, x + 7, y + 17, 3, legs[0]);
  box(g, INK, x + 15, y + 17, 3, legs[1]);
  bubble(g, x, y);
  box(g, PINK, x + 1, y + 1, 24, 16);
  box(g, '#ffa8d3', x + 2, y + 1, 22, 2);
  box(g, PINK, x + 2, y + 16, 4, 3);
  box(g, PINK, x + 2, y + 18, 2, 2);
  letterG(g, x + 6, y + 5);
  letterG(g, x + 14, y + 5);
}

// The extension's own flags, from flags.js, with one pixel for each of their units.
const drawnFlags = {};
function flagPicture(code) {
  if (drawnFlags[code]) return drawnFlags[code];
  const canvas = Object.assign(make('canvas'), { width: 24, height: 16 });
  const g = canvas.getContext('2d');
  for (const [tag, shape, text] of FLAG_SHAPES[code]) {
    g.fillStyle = shape.fill || '#000';
    if (tag === 'rect') g.fillRect(shape.x, shape.y, shape.width, shape.height);
    else if (tag === 'circle') {
      g.beginPath();
      g.arc(shape.cx, shape.cy, shape.r, 0, 7);
      g.fill();
    } else if (tag === 'text') {
      g.font = `700 ${shape['font-size']}px "Segoe UI", sans-serif`;
      g.textAlign = 'center';
      g.fillText(text, shape.x, shape.y);
    } else if (shape.stroke) {
      g.strokeStyle = shape.stroke;
      g.lineWidth = shape['stroke-width'];
      g.stroke(new Path2D(shape.d));
    } else g.fill(new Path2D(shape.d));
  }
  drawnFlags[code] = canvas;
  return canvas;
}
const flagColours = (code) => FLAG_SHAPES[code].map(([, shape]) => shape.fill).filter((colour) => colour && colour !== 'none');

function wavingFlag(g, picture, x, y, tick) {
  box(g, INK, x - 2, y - 2, 2, 23);
  for (let i = 0; i < 24; i += 2) {
    const lift = Math.round(Math.sin(tick / 7 - i / 4) * i / 14);
    box(g, INK, x + i, y + lift - 1, 2, 18);
    g.drawImage(picture, i, 0, 2, 16, x + i, y + lift, 2, 16);
  }
}

// Bits that fly off flags and walls.
function sparks() {
  let bits = [];
  return {
    add(x, y, colours, count) {
      for (let i = 0; i < count; i++) bits.push({ x, y, vx: (Math.random() - .3) * 3.4, vy: Math.random() * 3 + .6, colour: pick(colours), life: 40 + Math.random() * 25 });
    },
    step(ground, drift = 0) {
      for (const bit of bits) {
        bit.x += bit.vx - drift;
        bit.y -= bit.vy;
        bit.vy -= .16;
        bit.life--;
        if (bit.y > ground - 1) {
          bit.y = ground - 1;
          bit.vy *= -.4;
        }
      }
      bits = bits.filter((bit) => bit.life > 0);
    },
    draw(g) { for (const bit of bits) box(g, bit.colour, bit.x, bit.y, 2, 2); }
  };
}

// Small sounds made on the spot. Silent until someone turns them on.
let audio;
function tone(from, to, seconds, wait = 0) {
  if (!audio) return;
  const start = audio.currentTime + wait;
  const wave = audio.createOscillator();
  const volume = audio.createGain();
  wave.type = 'square';
  wave.frequency.setValueAtTime(from, start);
  wave.frequency.exponentialRampToValueAtTime(to, start + seconds);
  volume.gain.setValueAtTime(.045, start);
  volume.gain.exponentialRampToValueAtTime(.001, start + seconds);
  wave.connect(volume).connect(audio.destination);
  wave.start(start);
  wave.stop(start + seconds);
}
