import { CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Shape, SRGBColorSpace, SphereGeometry, TorusGeometry, Vector3, type PerspectiveCamera } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Frame, Kit, Model } from './stage';

/* The ratchet you can pull: a rack of saw teeth, a block of money and a metal
   chamber at the end. The page owns the state; this only draws it, and tells
   the page where the block sits so the hand and the picture always agree. */
export type TrackState = { at: number; give: number; docking: boolean; no: number; label: string };
export type Place = { left: number; width: number; top: number; height: number; room: number };

const { clamp, lerp } = MathUtils;
const VIEW = 2.35, FOV = 9;

export function track(state: { current: TrackState }, onPlace: (p: Place) => void) {
  return ({ chrome, steel, live }: Kit): Model => {
    const root = new Group();
    let count = 24;   // teeth drawn; the page counts its own 24 steps
    let W = 0, xs = 0, xe = 0, cw = 1, chW = 1, chX = 0;
    const teeth: Mesh[] = [];
    let block: Group | null = null, wheel: Group | null = null, x = 0, drop = 1, sink = 0, seen = 0, shake = 0, cam: PerspectiveCamera | null = null, cv = { w: 1, h: 1 };
    const floor = -0.72, rise = 0.26, bh = 0.78, bd = 0.84;

    const face = document.createElement('canvas'); face.width = 512; face.height = 256;
    const tex = new CanvasTexture(face); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
    const print = () => {
      const g = face.getContext('2d')!; g.clearRect(0, 0, 512, 256);
      g.fillStyle = '#07160a'; g.font = "700 104px Rajdhani, system-ui, sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(state.current.label, 256, 136, 480); tex.needsUpdate = true;
    };
    print(); document.fonts?.load('700 104px Rajdhani').then(print).catch(() => {});

    const build = () => {
      root.clear(); teeth.length = 0;
      count = W < 6 ? 12 : 24;
      chW = clamp(W * 0.17, 0.95, 2.1); cw = clamp(W * 0.13, 0.78, 1.5);
      chX = W / 2 - chW - 0.06;
      const x0 = -W / 2 + 0.05, x1 = chX - 0.06, pitch = (x1 - x0) / count;
      xs = x0 + cw / 2; xe = x1 - cw / 2;
      const bed = new Mesh(new RoundedBoxGeometry(x1 - x0, 0.2, 1.06, 4, 0.05), steel); bed.position.set((x0 + x1) / 2, floor - 0.1, 0); root.add(bed);
      const s = new Shape(); s.moveTo(0.01, 0); s.lineTo(pitch * 0.94, rise); s.lineTo(pitch * 0.96, 0); s.closePath();
      const saw = new ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 }); saw.translate(0, 0, -0.45);
      for (let i = 0; i < count; i++) { const m = new Mesh(saw, chrome); m.position.set(x0 + i * pitch, floor, 0); root.add(m); teeth.push(m); }
      // the chamber: a metal sleeve with one open end, and a round lock on its face
      const h = 1.5, d = 1.36, ring = (w: number, hh: number, r: number) => { const q = new Shape(); q.moveTo(-w / 2 + r, -hh / 2); q.lineTo(w / 2 - r, -hh / 2); q.quadraticCurveTo(w / 2, -hh / 2, w / 2, -hh / 2 + r); q.lineTo(w / 2, hh / 2 - r); q.quadraticCurveTo(w / 2, hh / 2, w / 2 - r, hh / 2); q.lineTo(-w / 2 + r, hh / 2); q.quadraticCurveTo(-w / 2, hh / 2, -w / 2, hh / 2 - r); q.lineTo(-w / 2, -hh / 2 + r); q.quadraticCurveTo(-w / 2, -hh / 2, -w / 2 + r, -hh / 2); return q; };
      const sleeve = ring(d, h, 0.22); sleeve.holes.push(ring(d - 0.32, h - 0.34, 0.12));
      const sg = new ExtrudeGeometry(sleeve, { depth: chW, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelOffset: -0.05, bevelSegments: 5, curveSegments: 16 }); sg.rotateY(Math.PI / 2);
      const box = new Mesh(sg, chrome); box.position.set(chX, floor - 0.2 + h / 2, 0); root.add(box);
      const cap = new Mesh(new RoundedBoxGeometry(0.2, h - 0.1, d - 0.1, 4, 0.08), steel); cap.position.set(chX + chW - 0.06, box.position.y, 0); root.add(cap);
      const stud = new SphereGeometry(0.045, 20, 14);
      for (const [a, b] of [[0.14, 0.6], [0.14, -0.6], [chW - 0.14, 0.6], [chW - 0.14, -0.6]]) { const m = new Mesh(stud, steel); m.position.set(chX + a, box.position.y + b, d / 2 + 0.01); root.add(m); }
      // the lock on its face: a dial and a three-spoke wheel, which turns when it takes something in
      wheel = new Group(); wheel.position.set(chX + chW / 2, box.position.y, d / 2 + 0.03);
      const lr = Math.min(0.46, chW * 0.34), flat = (m: Mesh) => { m.rotation.x = Math.PI / 2; return m; };
      wheel.add(flat(new Mesh(new CylinderGeometry(lr, lr, 0.07, 72), steel)));
      const hoop = new Mesh(new TorusGeometry(lr * 0.8, 0.036, 18, 64), chrome); hoop.position.z = 0.13; wheel.add(hoop);
      for (let i = 0; i < 3; i++) { const sp = new Mesh(new CylinderGeometry(0.024, 0.024, lr * 2.05, 16), chrome); sp.rotation.z = (i / 3) * Math.PI; sp.position.z = 0.13; wheel.add(sp); }
      const knob = new Mesh(new SphereGeometry(0.085, 28, 20), chrome); knob.position.z = 0.15; wheel.add(knob);
      root.add(wheel);
      block = new Group();
      block.add(new Mesh(new RoundedBoxGeometry(cw, bh, bd, 6, 0.13), live));
      const lab = new Mesh(new PlaneGeometry(cw * 0.86, cw * 0.43), new MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })); lab.position.z = bd / 2 + 0.004; block.add(lab);
      root.add(block);
      x = lerp(xs, xe, state.current.at);
    };

    const v = new Vector3();
    const toPx = (wx: number, wy: number, wz: number) => { v.set(wx, wy, wz).project(cam!); return [(v.x * 0.5 + 0.5) * cv.w, (0.5 - v.y * 0.5) * cv.h]; };

    return {
      root,
      camera(c, w, h) {
        cam = c; cv = { w, h }; c.fov = FOV;
        const d = VIEW / 2 / Math.tan(MathUtils.degToRad(FOV / 2));
        c.position.set(0, d * 0.32, d * 0.947); c.lookAt(0, -0.12, 0); c.updateMatrixWorld();
        const next = VIEW * (w / Math.max(1, h)) * (1 - 0.9 / d);
        if (Math.abs(next - W) > 0.01) { W = next; build(); }
      },
      update(f: Frame) {
        if (!block || !cam) return;
        const s = state.current, unit = (toPx(1, 0, bd / 2)[0] - toPx(0, 0, bd / 2)[0]) || 1;
        const goal = lerp(xs, xe, s.at) + s.give / unit, k = f.still || !f.dt ? 1 : 1 - Math.exp(-f.dt * 24);
        if (s.no !== seen) { seen = s.no; shake = 1; }
        shake = Math.max(0, shake - f.dt * 3.2);
        if (s.docking) { sink = Math.min(1, sink + (f.still ? 1 : f.dt * 1.9)); }
        else if (sink > 0) { sink = 0; x = xs; drop = f.still ? 1 : 0; }
        drop = Math.min(1, drop + f.dt * 1.7);
        if (!s.docking) x += (goal - x) * k;
        const q = ((x - xs) / (xe - xs)) * count, ride = (q - Math.floor(q)) * 0.05;
        const fall = 1 - (1 - drop) ** 3, into = sink * sink * (3 - 2 * sink);
        block.position.set(
          (s.docking ? lerp(x, chX + chW * 0.5, into) : x) + Math.sin(shake * 26) * shake * 0.05,
          floor + rise + bh / 2 + ride + (1 - fall) * 1.5, 0);
        block.rotation.z = s.docking ? 0 : clamp((goal - x) * -0.12, -0.08, 0.08);
        block.visible = sink < 1;
        const lit = s.docking ? 0 : Math.ceil(q - 0.02) + Math.round((cw / (xe - xs + cw)) * count * 0.5);
        teeth.forEach((m, i) => { m.material = i < lit && s.at > 0 ? live : chrome; });
        if (wheel) wheel.rotation.z = -into * Math.PI * 0.66 + Math.sin(shake * 26) * shake * 0.12;
        const [l] = toPx(block.position.x - cw / 2, 0, bd / 2), [r] = toPx(block.position.x + cw / 2, 0, bd / 2);
        const [, t] = toPx(0, floor + rise + bh, bd / 2), [, b] = toPx(0, floor + rise, bd / 2);
        onPlace({ left: l, width: r - l, top: t, height: b - t, room: (xe - xs) * unit });
      },
    };
  };
}
