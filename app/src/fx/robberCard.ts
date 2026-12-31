/* The robber's card, drawn on a canvas so the page, the saved picture and the post all show the same thing.
   A mugshot: height lines, a striped shirt, a mask, and a board with the name on it. Everything is drawn here. */
import { RANKS, clock } from '../robber';

export type CardData = { name: string; face: number; rank: number; tries: number; locks: number; took: number; block: string; tx: string; sample?: boolean;
  /** Before the first try, the picture says what is in the vault. The rank is -1 then. */
  stake?: string };
export const CARD = { w: 900, h: 1260 };
const INK = '#0b0c0c', LIME = '#9bf24a', DISPLAY = 'Rajdhani, system-ui, sans-serif', MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';
type G = CanvasRenderingContext2D;
export const cardFonts = () => Promise.all([document.fonts.load('700 100px Rajdhani'), document.fonts.load('700 30px "JetBrains Mono Variable"')]).catch(() => {});

const say = (g: G, text: string, x: number, y: number, size: number, o: { mono?: boolean; fill?: string; align?: CanvasTextAlign; gap?: number; fit?: number } = {}) => {
  g.fillStyle = o.fill ?? INK; g.textAlign = o.align ?? 'left'; g.letterSpacing = `${size * (o.gap ?? 0)}px`;
  let s = size; const font = () => { g.font = `700 ${s}px ${o.mono ? MONO : DISPLAY}`; };
  font(); while (o.fit && g.measureText(text).width > o.fit && s > 12) { s -= 2; font(); }
  g.fillText(text, x, y); g.letterSpacing = '0px';
};
const stops = (f: CanvasGradient, list: [number, string][]) => { list.forEach(([a, c]) => f.addColorStop(a, c)); return f; };
const box = (g: G, x: number, y: number, w: number, h: number, r: number | number[], fill: string | CanvasGradient) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
export const mark = (g: G, x: number, y: number, size: number, top: string, low: string) => {
  g.save(); g.translate(x, y); g.scale(size / 64, size / 64);
  g.fillStyle = top; g.fill(new Path2D('M20 8H53a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H36a6 6 0 0 0-6 6a2 2 0 0 1-2 2H20a11 11 0 0 1 0-22z'));
  g.fillStyle = low; g.fill(new Path2D('M44 56H11a2 2 0 0 1-2-2V44a2 2 0 0 1 2-2H28a6 6 0 0 0 6-6a2 2 0 0 1 2-2H44a11 11 0 0 1 0 22z')); g.restore();
};

/* Faces: each number is one mix of mask, hat, eyes and mouth. */
export const FACES = 24;
function mug(g: G, cx: number, floor: number, face: number) {
  const mask = face % 3, hat = Math.floor(face / 3) % 2, look = Math.floor(face / 6) % 4, hy = floor - 372, rx = 138, ry = 164;
  const skin = stops(g.createRadialGradient(cx - 58, hy - 78, 12, cx, hy, 230), [[0, '#ffffff'], [.34, '#d3d8da'], [.7, '#8d969a'], [1, '#444c50']]);
  const dark = stops(g.createRadialGradient(cx - 60, hy - 90, 10, cx, hy, 240), [[0, '#5a6266'], [.4, '#262b2d'], [1, '#0c0e0f']]);
  // the shirt
  g.save(); g.beginPath(); g.moveTo(cx - 318, floor); g.bezierCurveTo(cx - 306, floor - 150, cx - 190, floor - 190, cx - 76, floor - 214); g.lineTo(cx + 76, floor - 214); g.bezierCurveTo(cx + 190, floor - 190, cx + 306, floor - 150, cx + 318, floor); g.closePath(); g.clip();
  g.fillStyle = '#e6eaeb'; g.fillRect(cx - 330, floor - 230, 660, 240);
  g.strokeStyle = '#121515'; g.lineWidth = 25; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(cx - 340, floor + 6 - i * 50); g.quadraticCurveTo(cx, floor - 50 - i * 50, cx + 340, floor + 6 - i * 50); g.stroke(); }
  g.fillStyle = stops(g.createLinearGradient(cx - 320, 0, cx + 320, 0), [[0, 'rgba(0,0,0,.62)'], [.36, 'rgba(0,0,0,0)'], [.62, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.7)']]); g.fillRect(cx - 330, floor - 230, 660, 240); g.restore();
  // the neck and ears
  box(g, cx - 58, hy + 116, 116, 74, [0, 0, 40, 40], mask === 1 ? '#151819' : '#7d868a');
  if (mask !== 1) for (const s of [-1, 1]) { g.fillStyle = s < 0 ? '#aab2b5' : '#5e676b'; g.beginPath(); g.ellipse(cx + s * (rx + 4), hy + 14, 24, 36, s * .16, 0, 7); g.fill(); }
  const head = new Path2D(); head.ellipse(cx, hy, rx, ry, 0, 0, 7);
  g.fillStyle = mask === 1 ? dark : skin; g.fill(head);
  g.save(); g.clip(head);
  if (mask === 0) { box(g, cx - 170, hy - 62, 340, 96, 40, '#101213'); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(cx - 170, hy - 56, 340, 7); }
  if (mask === 1) { box(g, cx - 112, hy - 60, 224, 90, 45, stops(g.createLinearGradient(cx - 112, 0, cx + 112, 0), [[0, '#eef1f2'], [1, '#8f989c']])); g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 5; for (let x = -130; x <= 130; x += 26) { g.beginPath(); g.moveTo(cx + x, hy + 62); g.lineTo(cx + x * .9, hy + 190); g.stroke(); } }
  if (mask === 2) { g.fillStyle = stops(g.createLinearGradient(cx - 150, 0, cx + 150, 0), [[0, '#c6ff86'], [.45, LIME], [1, '#4f9a1c']]); g.beginPath(); g.moveTo(cx - 170, hy + 22); g.quadraticCurveTo(cx, hy + 66, cx + 170, hy + 22); g.lineTo(cx + 170, hy + 200); g.lineTo(cx - 170, hy + 200); g.fill();
    g.fillStyle = 'rgba(11,12,12,.8)'; for (let y = 0; y < 4; y++) for (let x = -4; x <= 4; x++) { g.beginPath(); g.arc(cx + x * 36 + (y % 2) * 18, hy + 76 + y * 27, 5, 0, 7); g.fill(); } }
  g.restore();
  // eyes
  for (const s of [-1, 1]) {
    const ex = cx + s * 52, ey = hy - 14, wink = look === 3 && s > 0;
    if (wink) { g.strokeStyle = mask === 0 ? '#f4f4f6' : INK; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(ex - 24, ey); g.quadraticCurveTo(ex, ey + 16, ex + 24, ey); g.stroke(); continue; }
    g.save(); g.beginPath(); g.ellipse(ex, ey, 29, look === 1 ? 20 : 27, 0, 0, 7); g.clip(); g.fillStyle = '#fbfdfd'; g.fillRect(ex - 32, ey - 32, 64, 64);
    g.fillStyle = INK; g.beginPath(); g.arc(ex + [10, 0, -10, 8][look], ey + 3, 14, 0, 7); g.fill(); g.fillStyle = LIME; g.beginPath(); g.arc(ex + [10, 0, -10, 8][look] - 4, ey - 2, 4.5, 0, 7); g.fill();
    if (look === 1) { g.fillStyle = mask === 0 ? '#2a2f31' : '#99a2a6'; g.fillRect(ex - 32, ey - 32, 64, 26); } g.restore();
    if (look === 2) { g.strokeStyle = mask === 0 ? '#f4f4f6' : INK; g.lineWidth = 11; g.lineCap = 'round'; g.beginPath(); g.moveTo(ex - 28 * s * -1, ey - 42); g.lineTo(ex - 26 * s, ey - 28); g.stroke(); }
  }
  // mouth
  if (mask === 0) { g.strokeStyle = '#23292b'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); if (look === 2) { g.moveTo(cx - 40, hy + 92); g.lineTo(cx + 42, hy + 88); } else { g.moveTo(cx - 44, hy + 80); g.quadraticCurveTo(cx + 12, hy + 112, cx + 56, hy + 70); } g.stroke();
    g.fillStyle = 'rgba(20,24,26,.22)'; for (let i = 0; i < 46; i++) { const a = (i * 2.399) % 6.283, d = 24 + (i % 9) * 8; g.beginPath(); g.arc(cx + Math.cos(a) * d * 1.3, hy + 102 + Math.sin(a) * d * .5, 2.6, 0, 7); g.fill(); } }
  if (mask === 1) { g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx - 30, hy + 88); g.lineTo(cx + 30, hy + 88); g.stroke(); }
  // hat
  if (hat && mask !== 1) { g.fillStyle = dark; g.beginPath(); g.moveTo(cx - 146, hy - 74); g.bezierCurveTo(cx - 142, hy - 216, cx + 142, hy - 216, cx + 146, hy - 74); g.closePath(); g.fill(); box(g, cx - 156, hy - 104, 312, 50, 22, stops(g.createLinearGradient(cx - 156, 0, cx + 156, 0), [[0, '#4b5356'], [.4, '#2b3032'], [1, '#101314']]));
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 4; for (let x = -136; x <= 136; x += 17) { g.beginPath(); g.moveTo(cx + x, hy - 98); g.lineTo(cx + x, hy - 60); g.stroke(); } mark(g, cx - 21, hy - 100, 42, LIME, '#f4f4f6'); }
  if (hat && mask === 1) { g.fillStyle = LIME; g.beginPath(); g.arc(cx, hy - 172, 25, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(cx - 8, hy - 180, 7, 0, 7); g.fill(); }
}

export function drawCard(c: HTMLCanvasElement, d: CardData) {
  const { w, h } = CARD, g = c.getContext('2d')!; if (c.width !== w) { c.width = w; c.height = h; }
  g.clearRect(0, 0, w, h); g.save(); g.beginPath(); g.roundRect(0, 0, w, h, 46); g.clip();
  const real = d.rank === 3, f = g.createLinearGradient(0, 0, w, h * .9);
  (real ? ['#eaffd2', '#9bf24a', '#5fbf2a', '#d8ffae', '#9bf24a', '#3f9a2c', '#c5ff8d', '#7fe08a', '#efffe0'] : ['#f6f8f8', '#c3c9cc', '#ffffff', '#aeb6ba', '#e9edee', '#bcc4c7', '#fdfefe', '#c9cfd2', '#f1f4f4']).forEach((t, i, a) => f.addColorStop(i / (a.length - 1), t));
  g.fillStyle = f; g.fillRect(0, 0, w, h);
  mark(g, 52, 44, 62, INK, INK); say(g, 'SLUICE', 126, 94, 50, { gap: .1 }); say(g, 'X LAYER', w - 58, 88, 30, { mono: true, align: 'right', gap: .06 });
  // the photo
  const X = 54, Y = 130, W = w - 108, H = 690, floor = Y + H; g.save(); g.beginPath(); g.roundRect(X, Y, W, H, 26); g.clip(); g.fillStyle = '#090b0b'; g.fillRect(X, Y, W, H);
  const lamp = g.createRadialGradient(w / 2, Y + 250, 20, w / 2, Y + 250, 460); stops(lamp, [[0, real ? 'rgba(155,242,74,.42)' : 'rgba(214,222,226,.34)'], [1, 'rgba(0,0,0,0)']]); g.fillStyle = lamp; g.fillRect(X, Y, W, H);
  for (let i = 0; i < 9; i++) { const y = Y + 62 + i * 70; g.fillStyle = i % 2 ? 'rgba(244,244,246,.13)' : 'rgba(155,242,74,.5)'; g.fillRect(X, y, W, i % 2 ? 2 : 3); if (!(i % 2)) { say(g, String(200 - i * 10), X + 20, y - 10, 25, { mono: true, fill: 'rgba(155,242,74,.85)' }); say(g, String(200 - i * 10), X + W - 20, y - 10, 25, { mono: true, fill: 'rgba(155,242,74,.85)', align: 'right' }); } }
  mug(g, w / 2, floor - 44, d.face);
  // the board, and the hands that hold it
  const bw = 560, bx = (w - bw) / 2, by = floor - 176; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 26; g.shadowOffsetY = 10; box(g, bx, by, bw, 146, 14, '#f4f6f6'); g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.roundRect(bx + 10, by + 10, bw - 20, 126, 8); g.stroke();
  say(g, (d.name || 'Name unknown').toUpperCase(), w / 2, by + 78, 74, { align: 'center', fit: bw - 96 }); say(g, d.block ? `BLOCK ${Number(d.block).toLocaleString('en')}` : 'X LAYER MAINNET', w / 2, by + 118, 25, { mono: true, align: 'center', gap: .04 });
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) box(g, w / 2 + s * (bw / 2) - (s > 0 ? 34 : 14), by + 22 + i * 27, 48, 24, 12, i % 2 ? '#c2c9cc' : '#dfe4e6');
  g.restore();
  // the rank and the record
  const rank = d.rank < 0 ? 'NEW ROBBER' : RANKS[d.rank].name.toUpperCase(); say(g, rank, w / 2, 962, 168, { align: 'center', fit: W });
  const cell = (label: string, value: string, i: number) => { const cw = (W - 28) / 3, x = X + i * (cw + 14); box(g, x, 996, cw, 122, 16, INK); say(g, label, x + cw / 2, 1034, 23, { mono: true, align: 'center', fill: '#b9c0c3' }); say(g, value, x + cw / 2, 1098, 64, { align: 'center', fill: i === 2 ? LIME : '#f4f4f6', fit: cw - 24 }); };
  cell('LOCKS', `${d.locks} OF 3`, 0); cell('TRIES', String(d.tries), 1); cell('GOT OUT', '0 OKB', 2);
  say(g, real ? (d.sample ? 'ROBBED ON CHAIN' : `ON CHAIN ${d.tx.slice(0, 8)}…${d.tx.slice(-6)}`) : d.took ? `ALL 3 LOCKS IN ${clock(d.took)}` : d.rank < 0 ? 'GOING IN' : 'STILL ON THE JOB', X, 1194, 27, { mono: true, gap: .02 });
  g.fillStyle = INK; let x = 604; const seed = d.tx || d.block || '79965814'; for (let i = 0; x < X + W; i++) { const n = seed.charCodeAt(i % seed.length); const bar = 3 + (n % 3) * 4; g.fillRect(x, 1148, Math.min(bar, X + W - x), 60); x += bar + 4 + (n % 2) * 4; }
  g.restore(); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 4; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 44); g.stroke();
}

/** The other side: ink, with the mark in the metal of the front. */
export function drawBack(c: HTMLCanvasElement, real: boolean) {
  const { w, h } = CARD, g = c.getContext('2d')!; g.clearRect(0, 0, w, h); g.save(); g.beginPath(); g.roundRect(0, 0, w, h, 46); g.clip();
  g.fillStyle = '#0b0c0c'; g.fillRect(0, 0, w, h); g.strokeStyle = real ? 'rgba(155,242,74,.3)' : 'rgba(244,244,246,.17)'; g.lineWidth = 3;
  for (let i = -20; i < 34; i++) { g.beginPath(); g.moveTo(i * 60, 0); g.lineTo(i * 60 + 500, h); g.stroke(); }
  const f = g.createLinearGradient(200, 380, 700, 880); (real ? ['#eaffd2', LIME, '#4f9a1c', '#d8ffae'] : ['#fff', '#aeb6ba', '#f6f8f8', '#8f989c']).forEach((t, i) => f.addColorStop(i / 3, t));
  g.fillStyle = '#0b0c0c'; g.beginPath(); g.arc(w / 2, h / 2, 330, 0, 7); g.fill(); g.strokeStyle = f; g.lineWidth = 10; g.stroke(); g.lineWidth = 22; g.beginPath(); g.roundRect(11, 11, w - 22, h - 22, 38); g.stroke();
  mark(g, w / 2 - 205, h / 2 - 205, 410, real ? LIME : '#f4f4f6', real ? '#eaffd2' : '#aeb6ba'); g.restore();
}

/** The picture for a post: the card, what happened, and where to try it. */
export async function robberPicture(d: CardData): Promise<Blob> {
  await cardFonts();
  const c = document.createElement('canvas'), k = document.createElement('canvas'), g = c.getContext('2d')!; c.width = 1600; c.height = 900; drawCard(k, d);
  g.fillStyle = '#050606'; g.fillRect(0, 0, 1600, 900);
  for (const [x, y, r, a] of [[420, 470, 620, 'rgba(155,242,74,.3)'], [1320, 120, 520, 'rgba(210,220,224,.14)']] as const) { const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, a); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(0, 0, 1600, 900); }
  g.save(); g.translate(395, 450); g.rotate(-.065); g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 60; g.shadowOffsetY = 26; g.drawImage(k, -277, -388, 554, 776); g.restore();
  const X = 790; mark(g, X - 8, 92, 62, LIME, '#f4f4f6'); say(g, 'SLUICE', X + 66, 142, 50, { gap: .14, fill: '#f4f4f6' });
  (d.stake ? ['I AM ABOUT TO', 'ROB A REAL', 'VAULT.'] : d.locks ? [`I OPENED ${d.locks}`, 'OF 3 LOCKS', d.took ? `IN ${clock(d.took)}.` : `IN ${d.tries} ${d.tries === 1 ? 'TRY' : 'TRIES'}.`] : ['I TRIED TO ROB', 'A VAULT WITH', 'ITS OWN KEY.']).forEach((t, i) => say(g, t, X, 316 + i * 118, 132, { fill: '#f4f4f6', fit: 750 }));
  say(g, d.stake ?? 'GOT OUT: 0 OKB.', X, 680, 96, { fill: LIME, fit: 750 });
  say(g, 'Your turn: sluicevault.com/rob', X, 790, 36, { mono: true, fill: '#c9cfd2' });
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('No picture.'))), 'image/png'));
}
