// Small flags for the language lists and chat badges. They are drawn here, because
// Windows has no flag emoji and pictures would have to be readable by web pages.
// A flag stands for the country a language is named after.
const FLAG_SHAPES = (() => {
  const rect = (x, y, width, height, fill) => ['rect', { x, y, width, height, fill }];
  const circle = (cx, cy, r, fill) => ['circle', { cx, cy, r, fill }];
  const area = (d, fill) => ['path', { d, fill }];
  const line = (d, stroke, width, dash) => ['path', { d, stroke, 'stroke-width': width, fill: 'none', ...(dash && { 'stroke-dasharray': dash }) }];
  const all = (fill) => rect(0, 0, 24, 16, fill);
  // Each stripe runs to the edge, so no gap shows between two of them.
  const rows = (...fills) => fills.map((fill, i) => rect(0, 16 / fills.length * i, 24, 16 - 16 / fills.length * i, fill));
  const columns = (...fills) => fills.map((fill, i) => rect(24 / fills.length * i, 0, 24 - 24 / fills.length * i, 16, fill));
  const nordic = (back, wide, narrow) => [all(back), line('M0 8H24M8.5 0V16', wide, narrow ? 4.4 : 2.8), ...(narrow ? [line('M0 8H24M8.5 0V16', narrow, 2.2)] : [])];
  const star = (cx, cy, r, fill) => area('M' + Array.from({ length: 10 }, (_, i) => {
    const size = i % 2 ? r * 0.4 : r;
    const turn = Math.PI * (i / 5 - 0.5);
    return `${(cx + size * Math.cos(turn)).toFixed(2)} ${(cy + size * Math.sin(turn)).toFixed(2)}`;
  }).join('L') + 'Z', fill);
  const tile = (text, size) => [all('#5a5068'), ['text', { x: 12, y: 8 + size * 0.36, fill: '#fff', 'font-size': size, 'font-weight': 700, 'text-anchor': 'middle' }, text]];

  return {
    // Arabic is shared by more than twenty countries, so it gets its own letter.
    ar: tile('ع', 12),
    hbs: tile('BCS', 8.5),
    // More than one place writes Chinese this way, so it gets a character too.
    'zh-Hant': tile('繁', 11),
    sq: [all('#e41e20'), area('M12 2.4l1.1 1.3 2-1-.6 1.6 3.7.7-2.1 1 2.7 1.4-2.8.4 1.6 2-2.4-.6.5 2-1.9-1L12 13.7l-1.8-3.5-1.9 1 .5-2-2.4.6 1.6-2-2.8-.4L7.9 6l-2.1-1 3.7-.7L8.9 2.7l2 1z', '#111')],
    az: [...rows('#0092bc', '#e4002b', '#00ae65'), circle(11.2, 8, 2, '#fff'), circle(11.9, 8, 1.6, '#e4002b'), star(13.8, 8, 1.2, '#fff')],
    eu: [all('#d52b1e'), line('M0 0L24 16M24 0L0 16', '#009b48', 2.6), line('M12 0V16M0 8H24', '#fff', 2.4)],
    be: [all('#ce1720'), rect(0, 10.7, 24, 5.3, '#007c30'), rect(0, 0, 3, 16, '#fff'), line('M1.5 .4V16', '#ce1720', 1.6, '1.4 .9')],
    bs: [all('#002395'), area('M8 0H21V16z', '#fecb00'), ...[1, 4.5, 8, 11.5, 15].map((y) => star(5.6 + y * 0.8, y, 1.1, '#fff'))],
    bg: rows('#fff', '#00966e', '#d62612'),
    ca: [all('#fcdd09'), ...[1, 3, 5, 7].map((i) => rect(0, 16 / 9 * i, 24, 16 / 9, '#da121a'))],
    zh: [all('#de2910'), star(4.8, 5, 2.9, '#ffde00'), star(9.4, 2, 1, '#ffde00'), star(11, 4, 1, '#ffde00'), star(11, 6.6, 1, '#ffde00'), star(9.4, 8.6, 1, '#ffde00')],
    hr: [...rows('#f00', '#fff', '#171796'), rect(9.5, 4, 5, 6.4, '#fff'), ...Array.from({ length: 8 }, (_, i) => rect(9.5 + (i * 2 % 4 + (i >> 1) % 2) * 1.25, 4 + (i >> 1) * 1.6, 1.25, 1.6, '#f00'))],
    cs: [...rows('#fff', '#d7141a'), area('M0 0L12 8L0 16z', '#11457e')],
    da: nordic('#c8102e', '#fff'),
    nl: rows('#ae1c28', '#fff', '#21468b'),
    en: [all('#012169'), line('M0 0L24 16M24 0L0 16', '#fff', 3.2), line('M0 0L24 16M24 0L0 16', '#c8102e', 1.2), line('M12 0V16M0 8H24', '#fff', 5.2), line('M12 0V16M0 8H24', '#c8102e', 3)],
    et: rows('#0072ce', '#111', '#fff'),
    fi: nordic('#fff', '#003580'),
    fr: columns('#0055a4', '#fff', '#ef4135'),
    gl: [all('#fff'), line('M-1 -.7L25 16.7', '#09c', 3.8)],
    de: rows('#111', '#d00', '#ffce00'),
    el: [all('#0d5eaf'), ...[1, 3, 5, 7].map((i) => rect(0, 16 / 9 * i, 24, 16 / 9, '#fff')), rect(0, 0, 8.9, 8.9, '#0d5eaf'), line('M4.45 0V8.9M0 4.45H8.9', '#fff', 1.8)],
    he: [all('#fff'), rect(0, 1.7, 24, 2.3, '#0038b8'), rect(0, 12, 24, 2.3, '#0038b8'), line('M12 5.2L14.4 9.4H9.6zM12 10.8L9.6 6.6H14.4z', '#0038b8', 0.7)],
    hi: [...rows('#f93', '#fff', '#138808'), circle(12, 8, 2.1, '#000080'), circle(12, 8, 1.5, '#fff'), circle(12, 8, 0.6, '#000080')],
    hu: rows('#ce2939', '#fff', '#477050'),
    is: nordic('#02529c', '#fff', '#dc1e35'),
    id: rows('#ce1126', '#fff'),
    it: columns('#009246', '#fff', '#ce2b37'),
    ja: [all('#fff'), circle(12, 8, 4.8, '#bc002d')],
    ko: [all('#fff'), circle(12, 8, 4, '#cd2e3a'), area('M8.67 5.78A4 4 0 0 0 15.33 10.22A2 2 0 0 0 12 8A2 2 0 0 1 8.67 5.78z', '#0047a0'),
      line('M3.4 5L5.6 1.8M4.6 5.8L6.8 2.6M20.6 5L18.4 1.8M19.4 5.8L17.2 2.6M3.4 11L5.6 14.2M4.6 10.2L6.8 13.4M20.6 11L18.4 14.2M19.4 10.2L17.2 13.4', '#111', 0.8)],
    lv: [all('#9e3039'), rect(0, 6.4, 24, 3.2, '#fff')],
    lt: rows('#fdb913', '#006a44', '#c1272d'),
    no: nordic('#ba0c2f', '#fff', '#00205b'),
    nn: nordic('#ba0c2f', '#fff', '#00205b'),
    pl: rows('#fff', '#dc143c'),
    pt: [all('#f00'), rect(0, 0, 9.6, 16, '#060'), circle(9.6, 8, 3.2, '#fc0'), rect(8.2, 6, 2.8, 3.8, '#f00'), rect(8.9, 6.8, 1.4, 2.2, '#fff')],
    ro: columns('#002b7f', '#fcd116', '#ce1126'),
    ru: rows('#fff', '#0039a6', '#d52b1e'),
    sr: [...rows('#c6363c', '#0c4076', '#fff'), rect(6.2, 4.2, 4, 6, '#fff'), rect(6.8, 4.8, 2.8, 4.8, '#c6363c'), circle(8.2, 7.2, 0.9, '#fff')],
    sk: [...rows('#fff', '#0b4ea2', '#ee1c25'), area('M4 3.6H11V8.6Q11 11.6 7.5 13Q4 11.6 4 8.6z', '#fff'), area('M4.7 4.3H10.3V8.6Q10.3 11 7.5 12.2Q4.7 11 4.7 8.6z', '#ee1c25'), line('M7.5 5V10.6M6 6.3H9M5.7 8H9.3', '#fff', 0.8)],
    sl: [...rows('#fff', '#005da4', '#ed1c24'), area('M4.4 2.6H9V6.4Q9 8 6.7 9Q4.4 8 4.4 6.4z', '#005da4'), area('M4.8 7L6.7 4.4L8.6 7z', '#fff')],
    es: [all('#aa151b'), rect(0, 4, 24, 8, '#f1bf00'), rect(5, 5.8, 3.4, 4.4, '#aa151b'), rect(6, 6.8, 1.4, 1.4, '#f1bf00')],
    sv: nordic('#006aa7', '#fecc02'),
    th: [all('#a51931'), rect(0, 2.7, 24, 10.6, '#fff'), rect(0, 5.3, 24, 5.4, '#2d2a4a')],
    tr: [all('#e30a17'), circle(9, 8, 4, '#fff'), circle(10, 8, 3.2, '#e30a17'), star(14.2, 8, 2, '#fff')],
    uk: rows('#0057b7', '#ffd700'),
    vi: [all('#da251d'), star(12, 8.3, 4.8, '#ff0')]
  };
})();

const languageCode = (code) => code === 'hbs' ? 'BCS' : baseLanguage(code).toUpperCase();

// Without a language it draws a speech bubble, for "the channel's language".
function flagIcon(code) {
  const make = (tag, attributes, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text) node.textContent = text;
    return node;
  };
  const known = Object.hasOwn(FLAG_SHAPES, code);
  const svg = make('svg', { viewBox: '0 0 24 16', class: known ? 'gg-flag' : 'gg-flag gg-no-flag', 'aria-hidden': 'true' });
  const shapes = known ? FLAG_SHAPES[code] :
    [['path', { d: 'M7 2.5H17A2 2 0 0 1 19 4.5V9A2 2 0 0 1 17 11H11L7.5 14V11H7A2 2 0 0 1 5 9V4.5A2 2 0 0 1 7 2.5z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }]];
  svg.append(...shapes.map((shape) => make(...shape)));
  return svg;
}
