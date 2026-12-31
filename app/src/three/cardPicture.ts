import {
  CanvasTexture, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NeutralToneMapping, NoColorSpace, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, PointLight, Scene, Shape, SRGBColorSpace, WebGLRenderer,
} from 'three';
import { key, logo } from './models';
import { room, type Kit } from './stage';

/* The Recovery Card as a studio picture, to keep or to post.
   Nothing secret goes in: no seed, no QR code, and nothing that says whose vault
   it is. The function takes no input at all, so it cannot leak one. The foil and
   the barcode are random, so every picture is a different print. */

const W = 4.4, H = 2, PX = 640, OUT = [2400, 1350] as const, TEAR = 3.5;   // card units, pixels for each unit, picture size
const INK = '#07160a', LIME = '#9bf24a', DISPLAY = 'Rajdhani, system-ui, sans-serif', MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

/* the ticket outline: bitten corners, and a notch at each end of the tear line */
function outline() {
  const s = new Shape(), x = W / 2, y = H / 2, r = 0.085, n = 0.1, t = TEAR - x, q = Math.PI / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(t - n, -y); s.absarc(t, -y, n, Math.PI, 0, true); s.lineTo(x - r, -y); s.absarc(x, -y, r, Math.PI, q, true);
  s.lineTo(x, y - r); s.absarc(x, y, r, -q, -Math.PI, true); s.lineTo(t + n, y); s.absarc(t, y, n, 0, -Math.PI, true);
  s.lineTo(-x + r, y); s.absarc(-x, y, r, 0, -q, true); s.lineTo(-x, -y + r); s.absarc(-x, -y, r, q, 0, true);
  return s;
}

/* The face is painted twice: once in colour, once as a surface map (red is height, green is roughness, blue is metal). */
function face(rand: number[]) {
  const make = (surface: boolean) => {
    const c = document.createElement('canvas'); c.width = W * PX; c.height = H * PX;
    const g = c.getContext('2d')!, ink = surface ? 'rgb(0,150,20)' : INK, rule = surface ? 'rgb(150,90,150)' : 'rgba(7,22,10,.34)';
    if (surface) { g.fillStyle = 'rgb(255,62,255)'; g.fillRect(0, 0, c.width, c.height); } else {
      g.fillStyle = '#d5d9db'; g.fillRect(0, 0, c.width, c.height);
      const tilt = 0.19 + rand[0] * 0.14, f = g.createLinearGradient(0, 0, c.width, c.width * tilt), tint = ['#f4f7f7', '#c9ced1', '#b7f07c', '#ffffff', '#d6dbdd', '#7fe08a', '#b9bfc2', '#ffffff', '#9fe9a4', '#eef1f1', '#c6f59a', '#cfd4d6', '#ffffff'], shift = rand[1] * 0.05;
      tint.forEach((t, i) => f.addColorStop(Math.min(1, Math.max(0, i / (tint.length - 1) + (i % 12 ? shift : 0))), t));
      g.fillStyle = f; g.fillRect(0, 0, c.width, c.height);
    }
    const say = (text: string, x: number, y: number, size: number, o: { font?: string; weight?: number; gap?: number; right?: boolean; fill?: string } = {}) => {
      g.font = `${o.weight ?? 700} ${size}px ${o.font ?? DISPLAY}`; g.letterSpacing = `${size * (o.gap ?? 0.02)}px`; g.textAlign = o.right ? 'right' : 'left'; g.fillStyle = o.fill ?? ink; g.fillText(text, x, y);
    };
    const small = (text: string, x: number, y: number, right = false) => say(text.toUpperCase(), x, y, 34, { font: MONO, weight: 700, gap: 0.1, right });

    // the stamp window: the logo stands in it, in metal
    const wx = 118, wy = 196, ws = 888, hole = 21, teeth = 14, gap = ws / teeth;
    g.fillStyle = surface ? 'rgb(120,96,30)' : '#080d09'; g.fillRect(wx, wy, ws, ws);
    g.fillStyle = surface ? 'rgb(255,62,255)' : '#dfe3e4';
    for (let i = 0; i <= teeth; i++) for (const [a, b] of [[wx + i * gap, wy], [wx + i * gap, wy + ws], [wx, wy + i * gap], [wx + ws, wy + i * gap]]) { g.beginPath(); g.arc(a, b, hole, 0, 7); g.fill(); }
    if (!surface) { g.fillStyle = 'rgba(155,242,74,.26)'; for (let i = 1; i < 18; i++) for (let j = 1; j < 18; j++) { g.beginPath(); g.arc(wx + (i / 18) * ws, wy + (j / 18) * ws, 3.2, 0, 7); g.fill(); } }
    small('Cold chamber', wx, 140); small('X Layer 196', wx + ws, 140, true); small('SLH-DSA-SHA2-128s', wx, 1178);

    // the spine
    g.save(); g.translate(1168, 1090); g.rotate(-Math.PI / 2); say('KEEP OFFLINE', 0, 0, 132, { gap: 0.055 }); g.restore();

    // the words
    small('Sluice', 1270, 140); small('Post-quantum', 2150, 140, true);
    say('QUANTUM', 1262, 338, 222, { gap: 0 }); say('RECOVERY', 1262, 530, 222, { gap: 0 }); say('CARD', 1262, 722, 222, { gap: 0 });
    g.strokeStyle = rule; g.lineWidth = 3; g.beginPath(); g.roundRect(1266, 812, 884, 282, 22); g.stroke();
    small('Cold seed', 1304, 876); small('Not shown', 2112, 876, true);
    g.fillStyle = ink; [[0, 300], [324, 180], [528, 280], [0, 200], [224, 330], [578, 230]].forEach(([x, w], i) => g.fillRect(1304 + x, 916 + Math.floor(i / 3) * 74, w, 46));
    small('One card. One key.', 1270, 1178);

    // the tear line and the stub
    g.fillStyle = ink; for (let y = 96; y < 1190; y += 26) { g.beginPath(); g.arc(TEAR * PX, y, 5, 0, 7); g.fill(); }
    say('SLUICE', 2316, 150, 78, { gap: 0.17 }); small('Key 3 of 3', 2318, 212); say('03', 2300, 520, 360, { gap: 0 });
    g.fillStyle = ink; let x = 2318; for (let i = 0; x < 2700; i++) { const w = 4 + Math.floor(rand[(i + 2) % rand.length] * 3) * 5; g.fillRect(x, 640, Math.min(w, 2700 - x), 236); x += w + 5 + Math.floor(rand[(i * 7 + 3) % rand.length] * 2) * 5; }
    g.save(); g.translate(2509, 1050); g.rotate(-0.1); g.fillStyle = surface ? 'rgb(255,70,0)' : LIME; g.beginPath(); g.roundRect(-190, -66, 380, 132, 22); g.fill();
    g.strokeStyle = ink; g.lineWidth = 6; g.stroke(); g.lineWidth = 3; g.beginPath(); g.roundRect(-176, -52, 352, 104, 14); g.stroke();
    g.font = `700 88px ${DISPLAY}`; g.letterSpacing = '12px'; g.textAlign = 'center'; g.fillStyle = ink; g.fillText('SEALED', 6, 29); g.restore();
    const t = new CanvasTexture(c); t.colorSpace = surface ? NoColorSpace : SRGBColorSpace; t.anisotropy = 16; return t;
  };
  return [make(false), make(true)] as const;
}

/* the wall behind it: black, with a little green light coming off the card */
function wall() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const g = c.getContext('2d')!;
  g.fillStyle = '#030403'; g.fillRect(0, 0, 1200, 675);
  const glow = (x: number, y: number, r: number, a: string) => { const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, a); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(0, 0, 1200, 675); };
  glow(600, 330, 620, 'rgba(120,132,126,.3)'); glow(330, 520, 420, 'rgba(120,226,60,.2)'); glow(980, 130, 360, 'rgba(98,222,86,.1)');
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

export async function cardPicture(): Promise<Blob> {
  await Promise.all([document.fonts.load(`700 100px Rajdhani`), document.fonts.load(`600 30px "JetBrains Mono Variable"`)]);
  const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  try {
    const phone = matchMedia('(pointer: coarse)').matches, k = !phone && gl.capabilities.maxTextureSize >= 8192 ? 2 : 1;
    gl.setPixelRatio(1); gl.setSize(OUT[0] * k, OUT[1] * k, false); gl.toneMapping = NeutralToneMapping; gl.toneMappingExposure = 1.12;
    const kit: Kit = {
      chrome: new MeshStandardMaterial({ metalness: 1, roughness: 0.14, color: 0xf4f6f7 }), steel: new MeshStandardMaterial({ metalness: 1, roughness: 0.34, color: 0x70767a }),
      live: new MeshPhysicalMaterial({ roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, color: 0x9bf24a, emissive: 0x63b81e, emissiveIntensity: 0.5 }),
    };
    const scene = new Scene(); scene.environment = room(new PMREMGenerator(gl), false); scene.environmentIntensity = 1.5; scene.environmentRotation.set(0.1, -0.42, 0);
    const lamp = new PointLight(0xffffff, 16); lamp.position.set(-1.7, 3.9, 3.7); scene.add(lamp);   // its reflection lands on the stub
    const cam = new PerspectiveCamera(24, OUT[0] / OUT[1], 0.1, 100); cam.position.set(0, 0, 9.7);
    const back = new Mesh(new PlaneGeometry(19, 19 * OUT[1] / OUT[0]), new MeshBasicMaterial({ map: wall(), toneMapped: false })); back.position.z = -8; back.scale.setScalar(0.72); scene.add(back);

    const rand = Array.from(crypto.getRandomValues(new Uint8Array(48)), (n) => n / 256), [colour, surface] = face(rand);
    const geo = new ExtrudeGeometry(outline(), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelOffset: -0.018, bevelSegments: 4, curveSegments: 28 }), at = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / W + 0.5, at.getY(i) / H + 0.5);
    const foil = new MeshPhysicalMaterial({ map: colour, roughnessMap: surface, metalnessMap: surface, bumpMap: surface, bumpScale: 1.4, metalness: 1, roughness: 1, specularIntensity: 0.3 });   // the ink stays black, only the metal shines
    const card = new Group(); card.add(new Mesh(geo, [foil, kit.chrome]));

    const still = { t: 0, dt: 0, hover: 0, px: 0, py: 0, scroll: 0, still: true }, mark = logo(kit); mark.update(still); mark.root.rotation.set(0, 0, 0); mark.root.scale.setScalar(0.235); mark.root.position.set((118 + 444) / PX - W / 2, H / 2 - (196 + 444) / PX, 0.2); card.add(mark.root);
    card.rotation.set(-0.3, -0.42, 0.12); card.position.set(-0.16, 0.13, 0); scene.add(card);
    const cold = key('plate', [0, 0, 1, 1, 1])(kit); cold.update(still); cold.root.scale.setScalar(0.37); cold.root.position.set(1.5, -1.02, 1.7); cold.root.rotation.set(0.2, -0.5, 0.42); scene.add(cold.root);

    gl.render(scene, cam);
    const out = document.createElement('canvas'); out.width = OUT[0]; out.height = OUT[1]; const g = out.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(gl.domElement, 0, 0, OUT[0], OUT[1]);
    const d = g.getImageData(0, 0, OUT[0], OUT[1]), px = d.data; for (let i = 0; i < px.length; i += 4) { const n = (Math.random() - 0.5) * 6; px[i] += n; px[i + 1] += n; px[i + 2] += n; } g.putImageData(d, 0, 0);   // fine grain, so the dark never shows bands
    return await new Promise((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), 'image/png'));
  } finally { gl.dispose(); gl.forceContextLoss(); }
}
