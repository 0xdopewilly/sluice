import { CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, MathUtils, Mesh, MeshPhysicalMaterial, Path, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Frame, Kit, Model } from './stage';

/* The models. Each one is a working part of the vault, not an ornament:
   the green piece is the money that is still live, the metal is what holds it. */

const TAU = Math.PI * 2;
const add = (g: Group, geo: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => { const o = new Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
const slab = (s: Shape, depth: number, bevel = 0.05) => {
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 40 });
  g.translate(0, 0, -depth / 2); return toCreasedNormals(g, 0.7);
};
/* a turned part (washer, disc) facing the camera: smooth all the way round */
const turned = (outer: number, inner: number, depth: number, b = 0.07) => {
  const p: Vector2[] = [], z = depth / 2, arc = (cx: number, cy: number, from: number) => { for (let i = 0; i <= 8; i++) { const a = from + (i / 8) * (Math.PI / 2); p.push(new Vector2(cx + Math.cos(a) * b, cy + Math.sin(a) * b)); } };
  if (!inner) p.push(new Vector2(0, -z)); else { p.push(new Vector2(inner, 0)); arc(inner + b, -z + b, Math.PI); }
  arc(outer - b, -z + b, -Math.PI / 2); arc(outer - b, z - b, 0);
  if (!inner) p.push(new Vector2(0, z)); else { arc(inner + b, z - b, Math.PI / 2); p.push(new Vector2(inner, 0)); }
  const g = new LatheGeometry(p, 128); g.rotateX(Math.PI / 2); return toCreasedNormals(g, 0.7);
};
const roundRect = (w: number, h: number, r: number) => {
  const s = new Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
};
const hole = (r: number, x = 0, y = 0) => { const p = new Path(); p.absarc(x, y, r, 0, TAU, true); return p; };
const { clamp, lerp, smoothstep } = MathUtils;
const ease = (x: number) => { const k = clamp(x, 0, 1); return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; };
const out = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 4;
/* every model leans toward the hand and turns a little as the page scrolls */
const lean = (g: Group, f: Frame, rx: number, ry: number, turn = 0.35) => {
  g.rotation.set(rx + f.py * 0.16, ry + f.px * 0.32 + (f.still ? 0 : f.scroll * turn), 0);
};

/* 1. The firewall: a plate with one opening. Money goes through, blocks bounce. */
export function gate({ chrome, steel, live }: Kit): Model {
  const root = new Group();
  const plate = roundRect(2.3, 2.3, 0.42); plate.holes.push(hole(0.55));
  add(root, slab(plate, 0.3, 0.07), chrome);
  add(root, new TorusGeometry(0.57, 0.055, 20, 64), steel, 0, 0, 0.2);
  const ball = add(root, new SphereGeometry(0.33, 48, 32), live);
  const cube = new RoundedBoxGeometry(0.44, 0.44, 0.44, 5, 0.09);
  const a = add(root, cube, steel, -0.72, 0.68, 1), b = add(root, cube, steel, 0.7, -0.7, 1);
  return {
    root, radius: 1.66, shadow: { y: -1.3, w: 3.4, d: 1.3 },
    update(f) {
      lean(root, f, 0.16, -0.72);
      const p = f.still ? 0.3 : (f.t * 0.26) % 1;
      const z = lerp(1.9, -1.9, p), size = smoothstep(1.9 - Math.abs(z), 0, 0.6);
      ball.position.z = z; ball.visible = size > 0.16; ball.scale.setScalar(size);
      const hop = (o: Mesh, at: number) => {
        const q = f.still ? 0.5 : (f.t * 0.42 + at) % 1, k = Math.abs(q - 0.5) * 2;     // in, knock, out
        o.position.z = 0.47 + k * k * 0.95; const s = 1 - smoothstep(k, 0.7, 1); o.visible = s > 0.16; o.scale.setScalar(s);
        o.rotation.set(k * 0.9, k * 1.3, 0);
      };
      hop(a, 0); hop(b, 0.5);
    },
  };
}

/* 2. The ratchet: saw teeth and a pawl that really rides them. */
const TEETH = 14, PITCH = TAU / TEETH, R0 = 1.06, R1 = 1.34;
const toothAt = (a: number) => { const q = (((a % PITCH) + PITCH) % PITCH) / PITCH; return q < 0.92 ? lerp(R0, R1, q / 0.92) : lerp(R1, R0, (q - 0.92) / 0.08); };
export function ratchet({ chrome, steel, live }: Kit): Model {
  const root = new Group(), wheel = new Group(), pawl = new Group();
  const s = new Shape();
  for (let i = 0; i < TEETH; i++) {
    const a = i * PITCH, b = a + PITCH * 0.92;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R0, Math.sin(a) * R0); s.lineTo(Math.cos(b) * R1, Math.sin(b) * R1);
  }
  s.closePath();
  s.holes.push(hole(0.2)); for (let i = 0; i < 6; i++) s.holes.push(hole(0.17, Math.cos((i / 6) * TAU) * 0.66, Math.sin((i / 6) * TAU) * 0.66));
  add(wheel, slab(s, 0.3, 0.035), chrome);
  const hub = add(wheel, new CylinderGeometry(0.3, 0.3, 0.62, 48), steel); hub.rotation.x = Math.PI / 2;
  root.add(wheel);
  // the pawl hangs from a pin up and to the right, its nose on the wheel at 58 degrees
  const at = MathUtils.degToRad(58), pin = { x: 1.56, y: 0.62 };
  const nose = Math.hypot(Math.cos(at) * R0 - pin.x, Math.sin(at) * R0 - pin.y);
  const p = new Shape(); p.moveTo(0.2, -0.17); p.absarc(0, 0, 0.22, -0.9, Math.PI / 2, false); p.lineTo(-nose, 0.1); p.lineTo(-nose + 0.03, -0.09); p.closePath();
  add(pawl, slab(p, 0.26, 0.04), live); const cap = add(pawl, new CylinderGeometry(0.1, 0.1, 0.5, 32), steel); cap.rotation.x = Math.PI / 2;
  pawl.position.set(pin.x, pin.y, 0); root.add(pawl);
  const shift = new Group(); shift.add(root); root.position.set(-0.12, -0.1, 0);
  return {
    root: shift, radius: 1.58, shadow: { y: -1.46, w: 3.2, d: 1 },
    update(f) {
      lean(shift, f, 0.2, 0.52);
      const beat = f.t * 0.95, n = Math.floor(beat);
      const turn = f.still ? 0 : (n + ease((beat - n) / 0.62)) * PITCH;
      wheel.rotation.z = -turn;
      const r = toothAt(at + turn), x = Math.cos(at) * r - pin.x, y = Math.sin(at) * r - pin.y;
      pawl.rotation.z = Math.atan2(y, x) - Math.PI;
    },
  };
}

/* 3. The chamber: a vault door. It shuts on the money, the wheel turns, it holds. */
export function chamber({ chrome, steel, live }: Kit, hold = false): Model {
  const root = new Group(), door = new Group(), hand = new Group();
  add(root, turned(1.5, 1.13, 0.56, 0.09), chrome);
  const well = add(root, new CylinderGeometry(1.2, 1.2, 1.1, 96, 1, true), steel, 0, 0, -0.66); well.rotation.x = Math.PI / 2; steel.side = 2;
  const back = add(root, new CylinderGeometry(1.24, 1.24, 0.08, 96), steel, 0, 0, -1.2); back.rotation.x = Math.PI / 2;
  for (let i = 0; i < 3; i++) { const c = add(root, new CylinderGeometry(0.44, 0.44, 0.17, 72), live, [0.1, 0.24, 0.14][i], -0.72 + i * 0.21, -0.62 + i * 0.02); c.rotation.x = 0.1; }
  add(door, turned(1.1, 0, 0.36, 0.08), chrome, 1.12, 0, 0);
  const seam = add(door, new TorusGeometry(0.78, 0.03, 16, 80), steel, 1.12, 0, 0.18); seam.scale.z = 0.7;
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, b = add(door, new CylinderGeometry(0.062, 0.062, 0.1, 24), steel, 1.12 + Math.cos(a) * 0.94, Math.sin(a) * 0.94, 0.19); b.rotation.x = Math.PI / 2; }
  add(hand, new TorusGeometry(0.44, 0.052, 20, 64), chrome);
  for (let i = 0; i < 3; i++) { const sp = add(hand, new CylinderGeometry(0.036, 0.036, 1.16, 20), chrome); sp.rotation.z = (i / 3) * Math.PI; }
  add(hand, new SphereGeometry(0.13, 32, 24), steel, 0, 0, 0.03);
  hand.position.set(1.12, 0, 0.42); door.add(hand);
  const stem = add(door, new CylinderGeometry(0.07, 0.07, 0.3, 24), steel, 1.12, 0, 0.28); stem.rotation.x = Math.PI / 2;
  door.position.set(-1.12, 0, 0.16); root.add(door);
  const hinge = add(root, new CylinderGeometry(0.085, 0.085, 0.8, 24), steel, -1.28, 0, 0.33); hinge.scale.y = 1;
  return {
    root, radius: hold ? 1.62 : 1.72, shadow: { y: -1.54, w: 3.6, d: 1.1 },
    update(f) {
      lean(root, f, 0.1, hold ? -0.42 : -0.3, hold ? 0.25 : 0.35);
      if (hold) {   // the robbery: it is shut, and pulling at it does nothing
        const shake = f.hover * Math.sin(f.t * 34) * 0.012;
        door.rotation.y = -Math.abs(shake) * 1.6; hand.rotation.z = f.still ? 0 : Math.sin(f.t * 0.5) * 0.12 + shake * 9; return;
      }
      const q = f.still ? 0.02 : (f.t / 6.5) % 1;
      const shut = q < 0.3 ? 0 : q < 0.46 ? ease((q - 0.3) / 0.16) : q < 0.88 ? 1 : 1 - ease((q - 0.88) / 0.12);
      door.rotation.y = lerp(-1.22, 0, shut);
      hand.rotation.z = -ease((q - 0.47) / 0.2) * Math.PI * 1.34 + ease((q - 0.76) / 0.12) * Math.PI * 1.34;
    },
  };
}

/* 4. The lattice: the shape these signatures are built on. One point moves. */
export function lattice({ chrome, steel, live }: Kit): Model {
  const root = new Group(), G = 0.86, ball = new SphereGeometry(0.155, 32, 24), rod = new CylinderGeometry(0.026, 0.026, G * 2, 12);
  const span = [-1, 0, 1];
  for (const x of span) for (const y of span) {
    for (const z of span) add(root, ball, chrome, x * G, y * G, z * G);
    add(root, rod, steel, x * G, 0, y * G);
    add(root, rod, steel, 0, x * G, y * G).rotation.z = Math.PI / 2;
    add(root, rod, steel, x * G, y * G, 0).rotation.x = Math.PI / 2;
  }
  const go = add(root, new SphereGeometry(0.27, 48, 32), live);
  const path = [[1, 1, 1], [0, 1, 1], [0, 0, 1], [-1, 0, 1], [-1, -1, 1], [-1, -1, 0], [0, -1, 0], [0, -1, 1], [1, -1, 1], [1, 0, 1]];
  return {
    root, radius: 1.62, shadow: { y: -1.44, w: 3.2, d: 1.2 },
    update(f) {
      lean(root, f, 0.42, 0.5, 0.5); if (!f.still) root.rotation.y += Math.sin(f.t * 0.3) * 0.35;
      const b = f.t * 1.05, n = Math.floor(b), k = f.still ? 0 : ease((b - n) / 0.55);
      const p = path[n % path.length], q = path[(n + 1) % path.length];
      go.position.set(lerp(p[0], q[0], k) * G, lerp(p[1], q[1], k) * G, lerp(p[2], q[2], k) * G);
    },
  };
}

/* The logo: two gate plates, the same shape turned half way round (see logo.tsx).
   They slide together as it arrives. Point at it and each half folds over. */
export function logo({ chrome, live }: Kit): Model {
  const root = new Group(), top = new Group(), low = new Group(), s = new Shape(), u = (v: number) => (v - 32) / 16;
  const arc = (x: number, y: number, r: number, from: number, to: number, cw = true) => s.absarc(u(x), -u(y), r / 16, from, to, cw), Q = Math.PI / 2;
  s.moveTo(u(20), -u(8)); s.lineTo(u(53), -u(8)); arc(53, 10, 2, Q, 0); s.lineTo(u(55), -u(20)); arc(53, 20, 2, 0, -Q);
  s.lineTo(u(36), -u(22)); arc(36, 28, 6, Q, 2 * Q, false); arc(28, 28, 2, 0, -Q); s.lineTo(u(20), -u(30)); arc(20, 19, 11, 3 * Q, Q);
  const plate = slab(s, 0.5, 0.1), n = plate.attributes.normal, at = plate.attributes.position;
  plate.computeBoundingBox(); const face = plate.boundingBox!.max.z - 1e-4;
  for (let i = 0; i < n.count; i++) if (Math.abs(at.getZ(i)) > face) n.setXYZ(i, 0, 0, Math.sign(at.getZ(i)));   // flat faces run smoothly into the rounded edge
  add(top, plate, live); add(low, plate, chrome).rotation.z = Math.PI; root.add(top, low); top.position.y = -0.03; low.position.y = 0.03;
  let was = 0, from = -9;
  return {
    root, radius: 1.86, shadow: null,
    update(f) {
      lean(root, f, -0.13, 0.33, 0.1); if (!f.still) root.rotation.y += Math.sin(f.t * 0.7) * 0.1;
      if (f.hover > 0.12 && was <= 0.12 && f.t - from > 1) from = f.t;
      was = f.hover;
      const fold = (wait: number) => { if (f.still) return 0; const k = clamp((f.t - from - wait) / 0.85, 0, 1); return k >= 1 ? 0 : -TAU * (1 + 1.9 * (k - 1) ** 3 + 0.9 * (k - 1) ** 2); };
      top.rotation.x = fold(0); low.rotation.x = fold(0.08);
      const apart = f.still ? 0 : (1 - out((f.t - 0.1) / 1.1)) * 1.1;
      top.position.x = apart; low.position.x = -apart;
    },
  };
}

/* Letters drawn as strokes, in a box one unit high. Only the ones the coin needs. */
const GLYPH: Record<string, number[][][]> = {
  U: [[[-0.3, 0.5], [-0.3, -0.1], [-0.21, -0.4], [0, -0.5], [0.21, -0.4], [0.3, -0.1], [0.3, 0.5]]],
  S: [[[0.28, 0.33], [0.12, 0.49], [-0.12, 0.49], [-0.28, 0.33], [-0.24, 0.12], [0, 0], [0.24, -0.12], [0.28, -0.33], [0.12, -0.49], [-0.12, -0.49], [-0.28, -0.33]]],
  D: [[[-0.28, 0.5], [-0.28, -0.5]], [[-0.28, 0.5], [0.02, 0.46], [0.25, 0.25], [0.31, 0], [0.25, -0.25], [0.02, -0.46], [-0.28, -0.5]]],
  T: [[[-0.32, 0.5], [0.32, 0.5]], [[0, 0.5], [0, -0.5]]],
  0: [[[0, 0.5], [-0.22, 0.38], [-0.3, 0], [-0.22, -0.38], [0, -0.5], [0.22, -0.38], [0.3, 0], [0.22, 0.38], [0, 0.5]]],
  X: [[[-0.3, 0.5], [0.3, -0.5]], [[0.3, 0.5], [-0.3, -0.5]]],
  L: [[[-0.24, 0.5], [-0.24, -0.5]], [[-0.24, -0.5], [0.28, -0.5]]],
  A: [[[-0.33, -0.5], [0, 0.5]], [[0, 0.5], [0.33, -0.5]], [[-0.21, -0.14], [0.21, -0.14]]],
  Y: [[[-0.32, 0.5], [0, 0.02]], [[0.32, 0.5], [0, 0.02]], [[0, 0.02], [0, -0.5]]],
  E: [[[-0.25, 0.5], [-0.25, -0.5]], [[-0.25, 0.5], [0.27, 0.5]], [[-0.25, 0], [0.2, 0]], [[-0.25, -0.5], [0.27, -0.5]]],
  R: [[[-0.27, 0.5], [-0.27, -0.5]], [[-0.27, 0.5], [0.08, 0.48], [0.27, 0.25], [0.08, 0.02], [-0.27, 0]], [[0.02, 0], [0.29, -0.5]]],
  5: [[[0.26, 0.5], [-0.2, 0.5]], [[-0.2, 0.5], [-0.25, 0.07]], [[-0.25, 0.07], [0, 0.16], [0.22, 0.07], [0.3, -0.15], [0.2, -0.39], [-0.03, -0.5], [-0.28, -0.38]]],
};
/** One letter: `h` high, `w` thick, moved and turned into place. */
const letter = (ch: string, h: number, w: number, x: number, y: number, turn: number) => (GLYPH[ch] ?? []).flatMap((pts) => {
  const at = pts.map(([a, b]) => new Vector3(a * h, b * h, 0)), straight = at.length === 2;
  const parts: BufferGeometry[] = [new TubeGeometry(new CatmullRomCurve3(at, false, 'centripetal'), straight ? 1 : Math.ceil(30 + h * 40), w, 12)];
  for (const p of [at[0], at[at.length - 1]]) parts.push(new SphereGeometry(w, 14, 10).translate(p.x, p.y, 0));
  return parts.map((g) => g.rotateZ(turn).translate(x, y, 0));
});
/** Words set round the edge of a coin, reading left to right along the top or along the bottom. */
const around = (text: string, r: number, h: number, w: number, step: number, bottom = false) => [...text].flatMap((ch, i) => {
  const gap = (n: number) => n - [...text.slice(0, n)].filter((c) => c === ' ').length * 0.62;   // a space is narrower than a letter
  const off = (gap(i) - gap(text.length - 1) / 2) * step, a = bottom ? -Math.PI / 2 + off : Math.PI / 2 - off;
  return letter(ch, h, w, Math.cos(a) * r, Math.sin(a) * r, bottom ? a + Math.PI / 2 : a - Math.PI / 2);
});

/* The prize: a USDT0 coin, minted on X Layer. The dollar sign of USDT on one face, how many you get on the other. It turns
   all the time and slows down whenever a face comes round, so it can be read. After the Kites clip "Cashback balance with a
   spinning coin" by @marten_maxxx. The drawing is ours; the sign belongs to Tether and says which coin you are paid in. */
export function coin({ chrome }: Kit): Model {
  const root = new Group(), c = new Group(), edge = new Shape(), N = 96;
  for (let i = 0; i < N * 2; i++) { const a = (i / (N * 2)) * TAU, r = i % 2 ? 1.36 : 1.33; edge[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  edge.closePath(); edge.holes.push(hole(1.17));
  const green = new MeshPhysicalMaterial({ color: 0x00a67a, metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0x00664b, emissiveIntensity: 0.35 });
  const bright = new MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0xdfeee9, emissiveIntensity: 0.16 });   // the raised parts stay readable on both themes
  add(c, slab(edge, 0.26, 0.05), chrome); add(c, turned(1.24, 0, 0.15, 0.03), green);
  const words = [...around('USDT0', 0.96, 0.21, 0.03, 0.235), ...around('X LAYER', 0.96, 0.21, 0.03, 0.212, true)];
  const flat = (parts: BufferGeometry[]) => { const g = mergeGeometries(parts); parts.forEach((p) => p.dispose()); g.scale(1, 1, 0.7); return g; };
  const bar = slab(roundRect(0.98, 0.2, 0.05), 0.09, 0.025), stem = slab(roundRect(0.22, 1.0, 0.05), 0.09, 0.025), loop = new TorusGeometry(0.56, 0.042, 14, 96).scale(1, 0.3, 0.8), rim = flat(words), five = flat(letter('5', 0.98, 0.085, 0, 0, 0));
  const face = (sign: boolean) => {
    const g = new Group(); add(g, rim, bright, 0, 0, 0.075);
    if (sign) { add(g, bar, bright, 0, 0.46, 0.1); add(g, stem, bright, 0, 0, 0.1); add(g, loop, bright, 0, 0.13, 0.13); } else add(g, five, bright, 0, 0, 0.09);
    return g;
  };
  const back = face(false); back.rotation.y = Math.PI; c.add(face(true), back); root.add(c);
  return {
    root, radius: 1.62, shadow: { y: -1.45, w: 2.6, d: 0.8 },
    update(f) {
      root.rotation.set(0.12 + f.py * 0.16, f.px * 0.3, -0.06);
      const a = f.t * 1.15 + f.scroll * 0.4; c.rotation.y = f.still ? -0.42 : a - Math.sin(a * 2) * 0.36;
      c.position.y = f.still ? 0 : Math.sin(f.t * 1.3) * 0.05;
    },
  };
}

/* The three keys. A tall green tooth is a power, a stub is one it lacks. */
export type Bow = 'ring' | 'hex' | 'plate';
export function key(bow: Bow, can: number[]) {
  return ({ chrome, live }: Kit): Model => {
    const root = new Group(), k = new Group(), thick = bow === 'plate' ? 0.34 : 0.24;
    let head: Shape | null = null;
    if (bow === 'hex') {
      head = new Shape(); const h = new Path();
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, b = -a; head[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 0.9, Math.sin(a) * 0.9); h[i ? 'lineTo' : 'moveTo'](Math.cos(b) * 0.47, Math.sin(b) * 0.47); }
      head.closePath(); h.closePath(); head.holes.push(h);
    } else if (bow === 'plate') { head = roundRect(1.6, 1.6, 0.3); head.holes.push(hole(0.36)); }
    add(k, head ? slab(head, thick, 0.07) : turned(0.8, 0.42, 0.34, 0.12), chrome, -1.35, 0, 0);
    const x0 = bow === 'plate' ? -0.58 : bow === 'hex' ? -0.56 : -0.62, len = 2.15 - x0;
    add(k, new RoundedBoxGeometry(len, 0.34, 0.22, 5, 0.09), chrome, x0 + len / 2, 0, 0);
    const collar = add(k, new CylinderGeometry(0.27, 0.27, 0.13, 48), chrome, x0 + 0.24, 0, 0); collar.rotation.z = Math.PI / 2;
    const cut = can.map((c, i) => add(k, new RoundedBoxGeometry(0.25, c ? 0.62 : 0.26, 0.2, 4, 0.05), c ? live : chrome, 0.2 + i * 0.42, c ? -0.36 : -0.18, 0));
    root.add(k); k.rotation.z = -0.5;
    return {
      root, radius: 1.84, shadow: { y: -1.6, w: 3.4, d: 0.9 },
      update(f) {
        const arrive = f.still ? 1 : out(f.t / 1.5);
        root.rotation.set(0.14 + f.py * 0.2, lerp(-3.4, -0.42, arrive) + f.px * 0.5 + (f.still ? 0 : Math.sin(f.t * 0.6) * 0.16 + f.scroll * 0.3), 0);
        cut.forEach((o, i) => { const g = f.still ? 1 : out((f.t - 0.5 - i * 0.09) / 0.6); o.scale.y = 0.2 + 0.8 * g; });
      },
    };
  };
}
