import {
  BackSide, BufferAttribute, CanvasTexture, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  NeutralToneMapping, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, SphereGeometry, SRGBColorSpace, WebGLRenderer, type BufferGeometry, type Texture,
} from 'three';
import { getTheme, onThemeChange } from '../theme';

/* ============================================================================
   The stage: ONE WebGL renderer for every 3D model on the site. Each model has
   its own small 2D canvas on the page; the stage draws the model and copies
   the picture across. So ten models cost one GPU context, not ten.

   The room is the hero's room: a dark studio with white strip lights, or a
   daylight one on the light theme. Metal means sealed, green means live.
   A model is only drawn while it is on screen, and holds one still frame
   under reduced motion.
   ========================================================================== */

export type Frame = {
  t: number;        // seconds this model has been on screen
  dt: number;
  hover: number;    // 0..1, eased
  px: number; py: number;   // pointer over the model, -1..1, eased
  scroll: number;   // -1 as the model comes in at the bottom, 1 as it leaves at the top
  still: boolean;   // reduced motion: draw the resting pose
};
export type Model = {
  root: Group;
  /** Radius the camera must keep in frame. Ignored when `camera` is given. */
  radius?: number;
  update: (f: Frame) => void;
  /** A model that owns its framing (the ratchet track). */
  camera?: (cam: PerspectiveCamera, w: number, h: number) => void;
  shadow?: { y: number; w: number; d: number } | null;
  theme?: (light: boolean) => void;
};
export type Kit = { chrome: MeshStandardMaterial; steel: MeshStandardMaterial; live: MeshPhysicalMaterial };

let stage: ReturnType<typeof create> | null = null;
export const getStage = () => (stage ??= create());

function create() {
  const gl = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  gl.toneMapping = NeutralToneMapping;
  gl.setPixelRatio(1);
  gl.setScissorTest(true);
  gl.setClearColor(0x000000, 0);
  const pmrem = new PMREMGenerator(gl);
  const rooms: Record<string, Texture> = { dark: room(pmrem, false), light: room(pmrem, true) };

  const kit: Kit = {
    chrome: new MeshStandardMaterial({ metalness: 1, roughness: 0.14 }),
    steel: new MeshStandardMaterial({ metalness: 1, roughness: 0.34 }),
    live: new MeshPhysicalMaterial({ metalness: 0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }),
  };
  const dress = (light: boolean) => {
    kit.chrome.color.set(light ? 0xe4e8ea : 0xf4f6f7);
    kit.steel.color.set(light ? 0x6d7477 : 0x70767a);
    kit.live.color.set(light ? 0x8bec34 : 0x9bf24a);
    kit.live.emissive.set(light ? 0x4aa80c : 0x63b81e);
    kit.live.emissiveIntensity = light ? 0.34 : 0.62;
    gl.toneMappingExposure = light ? 1 : 1.12;
  };

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const items = new Set<Item>();
  let bw = 0, bh = 0, raf = 0, last = 0;
  let q = 2, slow = 0, seen = 0;   // drawn at twice the size for smooth edges; a device that cannot keep up steps down
  let light = getTheme() === 'light';
  dress(light);

  type Item = {
    canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; scene: Scene; cam: PerspectiveCamera; model: Model;
    w: number; h: number; on: boolean; f: Frame; want: { hover: number; px: number; py: number }; blob: Mesh | null; ready: () => void; first: boolean;
  };

  const draw = (it: Item) => {
    const dpr = q;
    const w = Math.round(it.w * dpr), h = Math.round(it.h * dpr);
    if (!w || !h) return;
    if (w > bw || h > bh) { bw = Math.max(bw, w); bh = Math.max(bh, h); gl.setSize(bw, bh, false); }
    if (it.canvas.width !== w || it.canvas.height !== h) { it.canvas.width = w; it.canvas.height = h; }
    gl.setViewport(0, 0, w, h); gl.setScissor(0, 0, w, h);
    gl.clear();
    gl.render(it.scene, it.cam);
    it.ctx.clearRect(0, 0, w, h);
    it.ctx.drawImage(gl.domElement, 0, bh - h, w, h, 0, 0, w, h);
    if (it.first) { it.first = false; it.ready(); }
  };

  const frameUp = (it: Item) => {
    it.cam.aspect = it.w / Math.max(1, it.h);
    if (it.model.camera) it.model.camera(it.cam, it.w, it.h);
    else {
      const r = it.model.radius ?? 1.6, half = MathUtils.degToRad(it.cam.fov / 2);
      const d = Math.max(r / Math.sin(half), r / Math.sin(Math.atan(Math.tan(half) * it.cam.aspect)));
      it.cam.position.set(0, d * 0.16, d); it.cam.lookAt(0, -0.1, 0);
    }
    it.cam.updateProjectionMatrix();
  };

  const step = (it: Item, dt: number) => {
    const f = it.f, k = 1 - Math.exp(-dt * 7);
    f.still = calm.matches;
    f.dt = dt; f.t += dt;
    f.hover += (it.want.hover - f.hover) * k;
    f.px += (it.want.px - f.px) * k; f.py += (it.want.py - f.py) * k;
    const r = it.canvas.getBoundingClientRect();
    f.scroll = MathUtils.clamp(1 - 2 * (r.top + r.height / 2) / innerHeight, -1, 1);
    it.model.update(f);
  };

  const loop = (now: number) => {
    raf = 0;
    const gap = last ? now - last : 0, dt = Math.min(0.05, last ? gap / 1000 : 1 / 60);
    if (gap && gap < 400 && q > 1) { slow += gap; if (++seen === 50) { if (slow / seen > 24) q = Math.max(1, q - 0.5); slow = seen = 0; } }
    last = now;
    for (const it of items) if (it.on) { step(it, dt); draw(it); }
    wake();
  };
  const wake = () => {
    const busy = !document.hidden && !calm.matches && [...items].some((i) => i.on);
    if (busy && !raf) raf = requestAnimationFrame(loop);
    if (!busy) last = 0;
  };
  const poke = (it: Item) => { step(it, 0); draw(it); };

  document.addEventListener('visibilitychange', wake);
  calm.addEventListener('change', () => { items.forEach(poke); wake(); });
  onThemeChange((t) => {
    light = t === 'light'; dress(light);
    for (const it of items) { it.scene.environment = rooms[t]; it.scene.environmentIntensity = light ? 1.12 : 1.3; if (it.blob) it.blob.visible = light; it.model.theme?.(light); poke(it); }
  });

  return {
    kit,
    /** Put a model on a page canvas. Returns the handle that drives and removes it. */
    mount(canvas: HTMLCanvasElement, build: (kit: Kit) => Model, ready: () => void) {
      const ctx = canvas.getContext('2d')!;
      const scene = new Scene(), cam = new PerspectiveCamera(26, 1, 0.1, 100), model = build(kit);
      scene.environment = rooms[light ? 'light' : 'dark']; scene.environmentIntensity = light ? 1.12 : 1.3;
      scene.add(model.root);
      let blob: Mesh | null = null;
      if (model.shadow) {
        blob = new Mesh(new PlaneGeometry(model.shadow.w, model.shadow.d), new MeshBasicMaterial({ map: softSpot(), transparent: true, depthWrite: false, toneMapped: false }));
        blob.rotation.x = -Math.PI / 2; blob.position.y = model.shadow.y; blob.visible = light; blob.renderOrder = -1;
        scene.add(blob);
      }
      model.theme?.(light);
      const it: Item = { canvas, ctx, scene, cam, model, w: canvas.clientWidth, h: canvas.clientHeight, on: false, blob, ready, first: true, want: { hover: 0, px: 0, py: 0 }, f: { t: 0, dt: 0, hover: 0, px: 0, py: 0, scroll: 0, still: calm.matches } };
      frameUp(it); items.add(it);
      const ro = new ResizeObserver(() => { it.w = canvas.clientWidth; it.h = canvas.clientHeight; frameUp(it); poke(it); });
      ro.observe(canvas);
      const io = new IntersectionObserver(([e]) => { it.on = e.isIntersecting; if (it.on) poke(it); wake(); }, { rootMargin: '80px' });
      io.observe(canvas);
      return {
        model,
        cam,
        point(hover: boolean, px = 0, py = 0) { it.want = { hover: hover ? 1 : 0, px, py }; },
        redraw: () => { if (!raf) poke(it); },
        destroy() {
          ro.disconnect(); io.disconnect(); items.delete(it);
          scene.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
        },
      };
    },
  };
}

/* The studio, built out of light panels and baked once into a reflection map.
   Panels fade from one side to the other, so a flat metal face carries a slow
   gradient instead of one grey. */
export function room(pmrem: PMREMGenerator, light: boolean): Texture {
  const s = new Scene();
  const paint = (g: BufferGeometry, at: (i: number) => [number, number, number]) => {
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(at(i), i * 3);
    g.setAttribute('color', new BufferAttribute(c, 3)); return g;
  };
  const sky = new SphereGeometry(20, 48, 32), sp = sky.attributes.position;
  paint(sky, (i) => { const y = sp.getY(i) / 20; const v = light ? (y > 0 ? 0.42 + y * 0.6 : 0.16 + (-y) * 0.62) : y > 0 ? 0.05 + y * 0.12 : 0.05 + y * 0.035; return [v, v * 1.01, v * 1.01]; });
  s.add(new Mesh(sky, new MeshBasicMaterial({ side: BackSide, vertexColors: true })));
  /* fade: 0 even, 1 bright on its left edge and dark on its right, -1 the mirror */
  const panel = (x: number, y: number, z: number, w: number, h: number, v: number, fade = 0) => {
    const g = new PlaneGeometry(w, h, 12, 1), gp = g.attributes.position;
    paint(g, (i) => { const u = gp.getX(i) / w + 0.5, k = fade ? (fade > 0 ? 1 - u : u) ** 1.6 : 1; return [v * k, v * k, v * k]; });
    const m = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  if (light) {
    panel(0, 13, 3, 18, 10, 2.6);            // softbox overhead
    panel(-10, 3, 10, 9, 11, 1.9, 1);        // window, camera left, fading in
    panel(11, 2, 9, 8, 11, 1.7, -1);         // window, camera right
    panel(0, -2.6, 15, 34, 1.5, 0.015);      // dark horizon: the line that makes it metal
    panel(-6.5, 4, 13, 0.7, 12, 0.02);       // mullions
    panel(7.5, 4, 13, 0.7, 12, 0.02);
  } else {
    panel(0, 13, 4, 16, 5, 4.2);             // key softbox
    panel(-10, 2, 10, 9, 13, 1.5, 1);        // big soft light, left, fading in
    panel(11, 2, 9, 9, 13, 1.25, -1);        // and right
    panel(-13, 3, 5, 0.9, 15, 7);            // tall thin strips: the bright edges
    panel(13.5, 4, 4, 0.8, 14, 6);
    panel(0, 4.4, 15, 22, 0.55, 3.4);        // front strip, the line across a face
    panel(0, 3, -15, 26, 8, 0.8);            // back wall lift, for the rims
    panel(-9, -7, 10, 14, 6, 0.75, 1);       // low fill, so a face that looks down is never black
    panel(9, -7, 10, 14, 6, 0.6, -1);
  }
  const map = pmrem.fromScene(s, 0.012).texture;
  s.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose(); } });
  return map;
}

let spot: CanvasTexture | null = null;
function softSpot() {
  if (spot) return spot;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(14,22,16,0.42)'); r.addColorStop(0.45, 'rgba(14,22,16,0.17)'); r.addColorStop(1, 'rgba(14,22,16,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  spot = new CanvasTexture(c); spot.colorSpace = SRGBColorSpace;
  return spot;
}
