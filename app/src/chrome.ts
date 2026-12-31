/* ============================================================================
   Sluice chrome: a raymarched liquid-metal blob (the signature object).
   Modelled on Agenciy's polished chrome hero form, tuned to X Layer's
   monochrome palette. One drawing, two materials:
     dark   a dark mercury blob on black, sharp white studio strip lights
     light  bright polished silver in daylight on paper, dark and mid-grey
            reflection bands, a soft shadow dropped on the page
   Both keep one restrained green glint (the X Layer x Pump.fun accent).
   WebGL2 single-pass SDF raymarch. The material eases across when the theme
   changes, the loop sleeps when the canvas is off screen or the tab is hidden,
   and a static pearl stands in when WebGL2 is missing, fails or is lost.
   ========================================================================== */

import { getTheme, onThemeChange, token } from './theme';

const VERT = `#version 300 es
precision highp float; in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 res;
uniform float t;
uniform vec2 mouse;
uniform float reduce;
uniform vec2 pos;      // blob centre as a fraction of the canvas, y from the bottom
uniform float zoom;    // blob size multiplier
uniform float lit;     // 0 = dark chrome on black, 1 = daylight silver on paper
uniform float drip;    // 1 = the green drop comes in, 0 = no drop
uniform float calm;    // strength of the quiet zone toward the upper left
uniform vec3 cGlint;   // --accent on the dark page
uniform vec3 cGlintL;  // --accent on the light page
uniform vec3 cHi;      // --chrome-hi (light page)
uniform vec3 cMid;     // --chrome-mid (light page)
uniform vec3 cLo;      // --chrome-lo (light page)
uniform vec3 cInk;     // --on-rgb (light page): the shadow dropped on the paper

float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b-a)/k, 0.0, 1.0); return mix(b, a, h) - k*h*(1.0-h); }

// The green drop: money on its way in. It comes from the lower right, touches
// the metal, sinks, and is gone. It never comes back out.
vec4 dropAt(){
  if(drip < 0.5) return vec4(0.0);
  float q = reduce > 0.5 ? 0.42 : fract(t / 10.0);
  float go = clamp((q - 0.06) / 0.60, 0.0, 1.0);
  vec3 at = mix(vec3(1.80, -1.18, 0.60), vec3(0.10, 0.0, 0.10), go*go*(3.0 - 2.0*go) );
  at.y += sin(q*16.0) * 0.05 * (1.0 - go);
  float r = 0.27 * smoothstep(0.0, 0.12, q) * (1.0 - smoothstep(0.62, 0.76, q));
  return vec4(at, r);
}

float body(vec3 p);
float map(vec3 p){
  vec4 g = dropAt();
  float d = body(p);
  return g.w < 0.01 ? d : smin(d, length(p - g.xyz) - g.w, 0.24);
}
// how green the surface is here: 1 on the drop, easing to metal where they meet
float greenAt(vec3 p){
  vec4 g = dropAt();
  if(g.w < 0.01) return 0.0;
  return smoothstep(-0.10, 0.16, body(p) - (length(p - g.xyz) - g.w)) * smoothstep(0.0, 0.08, g.w);
}

// a slowly morphing cluster of metaballs -> a liquid blob
float body(vec3 p){
  float s = reduce > 0.5 ? 0.0 : 1.0;
  float d = length(p - vec3(sin(t*0.45*s)*0.32, cos(t*0.38*s)*0.26, sin(t*0.3*s)*0.14)) - 0.66;
  d = smin(d, length(p - vec3(cos(t*0.33*s)*0.58, sin(t*0.42*s)*0.44, sin(t*0.28*s)*0.34)) - 0.46, 0.42);
  d = smin(d, length(p - vec3(sin(t*0.55*s+1.0)*0.54, cos(t*0.47*s+2.0)*0.50, cos(t*0.36*s)*0.26)) - 0.44, 0.42);
  d = smin(d, length(p - vec3(cos(t*0.26*s)*0.40, sin(t*0.6*s)*0.58, 0.22)) - 0.40, 0.38);
  d = smin(d, length(p - vec3(sin(t*0.5*s+3.0)*0.5, cos(t*0.3*s+1.5)*0.3, cos(t*0.5*s)*0.3)) - 0.36, 0.4);
  return d;
}

vec3 nrm(vec3 p){
  vec2 e = vec2(0.0016, 0.0);
  return normalize(vec3(
    map(p+e.xyy)-map(p-e.xyy),
    map(p+e.yxy)-map(p-e.yxy),
    map(p+e.yyx)-map(p-e.yyx)));
}

// 1 on the line x = 0, falling to 0 at |x| = w
float band(float w, float x){ return 1.0 - smoothstep(0.0, w, abs(x)); }

// DARK: a black studio. Dark body, sharp white strip lights, one faint green
// glint. The soft output is the same room with the strip lights switched off.
vec3 envDark(vec3 r, out vec3 soft){
  float y = r.y;
  vec3 c = vec3(0.025);
  c += vec3(0.22) * smoothstep(0.05, 0.95, y);                 // soft top light
  soft = c;
  c += vec3(1.0) * band(0.06, y - 0.46) * 0.95;                // key strip
  c += vec3(0.85) * band(0.035, y - 0.08);                     // lower strip
  c += vec3(0.6) * band(0.05, r.x - 0.52) * smoothstep(-0.4, 0.6, y); // side strip
  c += cGlint * 0.22 * band(0.045, y + 0.22) * band(0.05, r.x + 0.38); // green glint
  return c;
}

// the chrome ramp from the tokens: 0 = lo, 0.5 = mid, 1 = hi
vec3 ramp(float k){ return k < 0.5 ? mix(cLo, cMid, k*2.0) : mix(cMid, cHi, k*2.0 - 1.0); }

// LIGHT: a daylight studio. A white softbox overhead, silver walls, a dark
// horizon and a floor that lifts back to paper. The strip lights of the dark
// room keep their places, so the line work on the blob is the same drawing.
// The soft output is the dome alone.
vec3 envLight(vec3 r, out vec3 soft){
  float y = r.y;
  soft = ramp(mix(0.70, 0.94, smoothstep(-0.5, 0.9, y)));
  float lean = 0.07 * r.x;                                              // brighter toward the key light
  float wall = mix(0.42, 0.64, smoothstep(0.08, 0.46, y)) + lean;       // silver walls
  float gnd = mix(0.28, 0.76, smoothstep(0.12, 0.95, -y)) + lean;       // floor, lifting toward the paper
  float k = mix(gnd, wall, smoothstep(-0.02, 0.02, y));
  // the horizon: crisp on top, soft underneath
  k = mix(k, 0.03, 0.94 * (1.0 - smoothstep(-0.02, 0.02, y)) * smoothstep(-0.34, -0.02, y));
  k = mix(k, 0.97, 0.75 * band(0.02, y + 0.62));                          // a thin floor line
  k = mix(k, 1.0, band(0.035, y - 0.08));                                 // lower strip, white
  k = mix(k, 0.16, 0.8 * band(0.035, y - 0.435));                         // the softbox frame
  k = mix(k, mix(1.0, 0.70, smoothstep(0.50, 1.0, y)), smoothstep(0.455, 0.475, y)); // overhead softbox
  k = mix(k, 0.20, 0.85 * band(0.05, r.x - 0.52) * smoothstep(-0.4, 0.6, y)); // side band, a mullion
  vec3 c = ramp(clamp(k, 0.0, 1.0));
  c = mix(c, cGlintL, 0.85 * band(0.045, y + 0.22) * band(0.05, r.x + 0.38)); // green glint
  return c;
}

mat2 rot(float a){ return mat2(cos(a), -sin(a), sin(a), cos(a)); }

// closest pass of a ray to the blob, sampled around the point nearest its centre
float pass(vec3 ro, vec3 rd){
  float tc = -dot(ro, rd);
  float d = map(ro + rd*tc);
  d = min(d, map(ro + rd*(tc - 0.34)));
  d = min(d, map(ro + rd*(tc + 0.34)));
  d = min(d, map(ro + rd*(tc - 0.68)));
  d = min(d, map(ro + rd*(tc + 0.68)));
  return d;
}

void main(){
  // the blob is sized by the canvas height, or by its width on a portrait canvas
  float unit = min(res.y, res.x * 0.95) * zoom;
  vec2 uv = (gl_FragCoord.xy - pos * res) / unit;
  // gentle rotation toward the pointer + a slow idle sway
  float s = reduce > 0.5 ? 0.0 : 1.0;
  float ax = (mouse.y * 0.18 + sin(t*0.25*s)*0.05);
  float ay = (mouse.x * 0.28 + cos(t*0.2*s)*0.06);

  vec3 ro = vec3(0.0, 0.0, 4.1);
  vec3 rd = normalize(vec3(uv, -1.8));
  // rotate the ray space (camera orbit)
  mat2 rx = rot(ax);
  mat2 ry = rot(ay);
  ro.yz = rx * ro.yz; rd.yz = rx * rd.yz;
  ro.xz = ry * ro.xz; rd.xz = ry * rd.xz;

  // the blob and its drop never leave a sphere of radius 2.5: rays that miss it skip the march
  float reach = length(cross(ro, rd));
  float tt = 0.0; bool hit = false; vec3 p = ro;
  float md = 1e3; float mt = 0.0;
  if(reach < 2.5){
    for(int i = 0; i < 80; i++){
      p = ro + rd*tt;
      float dd = map(p);
      if(dd < md){ md = dd; mt = tt; }
      if(dd < 0.0015){ hit = true; break; }
      tt += dd * 0.85;
      if(tt > 8.0) break;
    }
  }

  // one pixel of feathering on the silhouette: a ray that just misses still
  // takes part of the surface it passed
  float px = max(mt, 1.0) / (1.8 * unit);
  float cov = hit ? 1.0 : clamp(1.0 - (md - 0.0015) / px, 0.0, 1.0);
  if(!hit) p = ro + rd*mt;

  vec3 col = vec3(0.0); float a = 0.0;
  if(cov > 0.0){
    vec3 n = nrm(p);
    vec3 r = reflect(rd, n);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    vec3 L = normalize(vec3(0.35, 0.85, 0.55));
    float spec = pow(max(dot(r, L), 0.0), 60.0);
    float weight = smoothstep(-1.0, -0.2, p.y);
    // the quiet zone: reflections ease off toward the upper left. A wide band
    // under the headline, and a narrower block further down for the lede.
    vec2 q = gl_FragCoord.xy / res;
    float z = calm * max(
      (1.0 - smoothstep(0.50, 0.82, q.x)) * smoothstep(0.44, 0.66, q.y),
      (1.0 - smoothstep(0.36, 0.52, q.x)) * smoothstep(0.30, 0.46, q.y));
    float live = 1.0 - z;

    vec3 dk = vec3(0.0); vec3 lt = vec3(0.0); vec3 soft;
    if(lit < 1.0){
      dk = envDark(r, soft);
      dk = mix(dk, soft, z);
      dk += vec3(1.0) * fres * 0.55 * live;             // bright fresnel rim
      dk += vec3(1.0) * spec * 0.9 * live;              // sharp key highlight
      dk *= mix(0.65, 1.0, weight);                     // soft darkening at the very bottom for weight
    }
    if(lit > 0.0){
      lt = envLight(r, soft);
      lt = mix(lt, soft, z * 0.7);                      // ink on silver needs less quiet than white on black
      lt = mix(lt, ramp(0.10), fres * 0.72 * mix(1.0, 0.6, z)); // graphite rim keeps the edge on paper
      lt += cHi * spec * 0.9 * live;                    // hot spot
      lt *= mix(0.88, 1.0, weight);
    }
    col = mix(dk, lt, lit);
    float gr = greenAt(p);
    if(gr > 0.0){
      vec3 base = mix(cGlint, cGlintL, lit);
      float wrap = 0.5 + 0.5 * dot(n, L);
      vec3 gl = base * mix(0.30, 1.06, wrap * wrap) + vec3(0.85, 1.0, 0.7) * fres * 0.45;
      gl += vec3(1.0) * pow(max(dot(r, L), 0.0), 90.0) + vec3(1.0) * band(0.05, r.y - 0.46) * 0.35;
      col = mix(col, gl, gr);
    }
    a = cov;
  }

  // LIGHT only: the soft shadow the blob drops on the page, down and to the left
  if(lit > 0.0 && a < 1.0 && reach < 2.6){
    vec3 r1 = normalize(vec3(uv + vec2(0.055, 0.130), -1.8));
    r1.yz = rx * r1.yz; r1.xz = ry * r1.xz;
    vec3 r0 = normalize(vec3(uv + vec2(0.012, 0.030), -1.8));
    r0.yz = rx * r0.yz; r0.xz = ry * r0.xz;
    float wide = 1.0 - smoothstep(-0.10, 0.50, pass(ro, r1));
    float core = 1.0 - smoothstep(-0.03, 0.12, pass(ro, r0));
    float sh = lit * (0.20 * wide * sqrt(wide) + 0.18 * core);
    float oa = a + sh * (1.0 - a);
    col = (col * a + cInk * sh * (1.0 - a)) / max(oa, 1e-4);
    a = oa;
  }
  o = vec4(col, a);
}`;

export type ChromeOptions = {
  /** Blob centre across the canvas: 0 is the left edge, 1 the right. Default 0.60. */
  cx?: number;
  /** Blob centre up the canvas, measured from the BOTTOM: 0 is the bottom edge, 1 the top. Default 0.40. */
  cy?: number;
  /** Size multiplier. At 1 the blob is about as tall as the canvas. Default 1. */
  scale?: number;
  /** Quiet zone: how far the reflections ease off toward the upper left of the
      canvas, where a headline sits. 0 to 1, or true for the default strength
      and false for none. Default true. */
  mask?: number | boolean;
  /** Let the green drop come in and sink. Fixed at the start. Default false. */
  drop?: boolean;
  /** Hold one still frame instead of animating (for a pause-motion control). Default false. */
  paused?: boolean;
};

export type ChromeHandle = {
  /** Move, resize, re-mask or pause the blob. It eases there (jumps under reduced motion). */
  set: (next: ChromeOptions) => void;
  /** Stop everything and let the GPU go. */
  destroy: () => void;
};

type RGB = [number, number, number];

const DPR_CAP = 1.5;         // render at a capped resolution for speed; CSS scales it up
const MASK_DEFAULT = 0.8;
const QUALITY_FLOOR = 0.5;   // lowest share of that resolution the slow-frame guard will go to
const NEUTRAL = { white: [1, 1, 1] as RGB, mid: [0.62, 0.62, 0.62] as RGB, low: [0.12, 0.12, 0.12] as RGB, black: [0, 0, 0] as RGB };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: number | undefined, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const millis = (v: string, fallback: number) => {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return fallback;
  return /[\d.]s\s*$/.test(v) ? n * 1000 : n;   // "0.42s" or "420ms"
};
const maskOf = (m: number | boolean | undefined) => (m === undefined || m === true ? MASK_DEFAULT : m === false ? 0 : clamp(finite(m, MASK_DEFAULT), 0, 1));
// --ease-move, cubic-bezier(0.65, 0, 0.35, 1)
const easeMove = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/* True when the context is drawn by the CPU (SwiftShader, llvmpipe): headless
   screenshot tools and machines with no usable GPU. */
function softwareDrawn(gl: WebGL2RenderingContext): boolean {
  let name = String(gl.getParameter(gl.RENDERER) || '');
  if (/^webkit webgl$/i.test(name)) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '');
  }
  return /swiftshader|llvmpipe|softpipe|software/i.test(name);
}

/* A token value (a hex colour, an "r, g, b" triple or an rgb() call) as 0..1 channels. */
function parseColor(value: string): RGB | null {
  const s = value.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) return [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16) / 255) as RGB;
    if (h.length === 6 || h.length === 8) return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
    return null;
  }
  const tri = /^(?:rgba?\(\s*)?([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (tri) return [Number(tri[1]) / 255, Number(tri[2]) / 255, Number(tri[3]) / 255].map((c) => clamp(c, 0, 1)) as RGB;
  return null;
}

export function startChrome(canvas: HTMLCanvasElement, options: ChromeOptions = {}): ChromeHandle {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let reduce = motion.matches;

  // where the blob sits: `to` is what the page asked for, `at` is what is drawn
  const to = {
    cx: finite(options.cx, 0.6),
    cy: finite(options.cy, 0.4),
    scale: Math.max(0.05, finite(options.scale, 1)),
    mask: maskOf(options.mask),
  };
  const at = { ...to };

  // the material: 0 dark chrome, 1 daylight silver, eased on a theme change
  let lit = getTheme() === 'light' ? 1 : 0;
  let litFrom = lit, litTo = lit, litStart = 0;
  const materialMs = millis(token('--dur-4'), 420);

  // page colours, each kept as its own theme resolves it so a cross-fade has both
  const paint = { glintDark: NEUTRAL.white, glintLight: NEUTRAL.white, hi: NEUTRAL.white, mid: NEUTRAL.mid, lo: NEUTRAL.low, ink: NEUTRAL.black };
  const readTokens = () => {
    const glint = parseColor(token('--accent'));
    if (getTheme() === 'light') {
      paint.glintLight = glint ?? paint.glintLight;
      paint.hi = parseColor(token('--chrome-hi')) ?? paint.hi;
      paint.mid = parseColor(token('--chrome-mid')) ?? paint.mid;
      paint.lo = parseColor(token('--chrome-lo')) ?? paint.lo;
      paint.ink = parseColor(token('--on-rgb')) ?? paint.ink;
    } else {
      paint.glintDark = glint ?? paint.glintDark;
    }
  };
  readTokens();

  let cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  let quality = 1;          // share of the capped resolution in use
  let visible = true;       // on screen (IntersectionObserver)
  let ready = false;        // program linked on a live context
  let lost = false;         // context lost, waiting for it to come back
  let frozen = false;       // too slow to animate here: hold one frame
  let software = false;     // drawn by the CPU: never trade sharpness, freeze instead
  let dead = false;
  let paused = options.paused === true;
  let raf = 0, last = 0, clock = 0;
  let warm = 0, slowRun = 0, paceSum = 0, paceN = 0;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0, px: 0, py: 0, moved: false };

  /* ---------------------------------------------------------------- fallback
     A still pearl in tokens, laid on the canvas box itself. It stands in when
     WebGL2 is missing, the shader fails, or the context is lost. A canvas that
     lost its context paints a white box with a broken-picture mark, so its own
     bitmap is pushed out of the box while the pearl shows. */
  let fallback = false;
  const pearl = (on: boolean) => {
    fallback = on;
    canvas.style.objectFit = on ? 'none' : '';
    canvas.style.objectPosition = on ? '-100000px 0' : '';
    if (!on) { canvas.style.background = ''; return; }
    const r = 0.47 * Math.min(cssH, cssW * 0.95) * to.scale;
    const x = to.cx * cssW, y = (1 - to.cy) * cssH;
    const px = (n: number) => `${n.toFixed(1)}px`;
    canvas.style.background = [
      `radial-gradient(circle ${px(r * 0.15)} at ${px(x + r * 0.2)} ${px(y - r * 0.46)}, var(--chrome-hi), transparent)`,
      `radial-gradient(circle ${px(r)} at ${px(x)} ${px(y)}, transparent 80%, rgba(var(--on-rgb), 0.22) 97%, transparent 100%)`,
      `radial-gradient(circle ${px(r)} at ${px(x)} ${px(y)}, var(--card) 0%, var(--card-2) 46%, var(--raise) 80%, var(--chrome-mid) 99.4%, transparent 100%)`,
    ].join(', ');
  };

  /* ---------------------------------------------------------------- WebGL */
  let gl: WebGL2RenderingContext | null = null;
  try { gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false }); } catch { gl = null; }

  let prog: WebGLProgram | null = null;
  let buf: WebGLBuffer | null = null;
  const u: Record<string, WebGLUniformLocation | null> = {};
  const UNIFORMS = ['res', 't', 'mouse', 'reduce', 'pos', 'zoom', 'drip', 'lit', 'calm', 'cGlint', 'cGlintL', 'cHi', 'cMid', 'cLo', 'cInk'];

  const build = (): boolean => {
    if (!gl || gl.isContextLost()) return false;
    const g = gl;
    const sh = (type: number, src: string) => {
      const s = g.createShader(type);
      if (!s) throw new Error('shader');
      g.shaderSource(s, src); g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) || 'shader');
      return s;
    };
    try {
      const pr = g.createProgram();
      if (!pr) throw new Error('program');
      const vs = sh(g.VERTEX_SHADER, VERT), fs = sh(g.FRAGMENT_SHADER, FRAG);
      g.attachShader(pr, vs); g.attachShader(pr, fs);
      g.bindAttribLocation(pr, 0, 'p');
      g.linkProgram(pr);
      g.deleteShader(vs); g.deleteShader(fs);
      if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(pr) || 'link');
      prog = pr;
    } catch { prog = null; return false; }
    buf = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, buf);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 3, 3, -1]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    for (const name of UNIFORMS) u[name] = g.getUniformLocation(prog, name);
    g.useProgram(prog);
    software = softwareDrawn(g);
    return true;
  };

  /* Match the drawing buffer to the box. Always followed by a draw, because
     changing the size clears it. */
  const fit = () => {
    const k = Math.min(window.devicePixelRatio || 1, DPR_CAP) * quality;
    const w = Math.max(1, Math.floor(cssW * k));
    const h = Math.max(1, Math.floor(cssH * k));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  };

  const draw = () => {
    if (!gl || !ready || lost) return;
    fit();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.res, canvas.width, canvas.height);
    gl.uniform1f(u.t, clock);
    gl.uniform2f(u.mouse, mouse.x, mouse.y);
    gl.uniform1f(u.reduce, reduce ? 1 : 0);
    gl.uniform2f(u.pos, at.cx, at.cy);
    gl.uniform1f(u.zoom, at.scale);
    gl.uniform1f(u.drip, options.drop ? 1 : 0);
    gl.uniform1f(u.lit, lit);
    gl.uniform1f(u.calm, at.mask);
    gl.uniform3fv(u.cGlint, paint.glintDark);
    gl.uniform3fv(u.cGlintL, paint.glintLight);
    gl.uniform3fv(u.cHi, paint.hi);
    gl.uniform3fv(u.cMid, paint.mid);
    gl.uniform3fv(u.cLo, paint.lo);
    gl.uniform3fv(u.cInk, paint.ink);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /* One still frame, everything at its target. Used whenever the loop is not
     running: reduced motion, off screen, a frozen slow device. */
  const still = () => {
    at.cx = to.cx; at.cy = to.cy; at.scale = to.scale; at.mask = to.mask;
    lit = litTo;
    draw();
  };

  /* Slow-frame guard. A 30 fps cap (battery saver) never trips it. A GPU that
     runs under about 25 frames a second for a sustained stretch trades
     resolution, one step at a time. Anything that still cannot hold about 12
     frames a second, and any CPU-drawn context, holds one sharp still frame
     instead, so the page stays responsive and a screenshot stays crisp. */
  const pace = (ms: number) => {
    if (warm++ < 6) return;
    slowRun = ms > 150 ? slowRun + 1 : 0;
    paceSum += ms; paceN++;
    const crawling = slowRun >= 6;
    if (!crawling && paceN < 40) return;
    const avg = paceSum / paceN;
    paceSum = 0; paceN = 0; slowRun = 0;
    const canTrade = !software && quality > QUALITY_FLOOR;
    if (crawling || avg > 80) {
      if (canTrade) { quality = QUALITY_FLOOR; warm = 0; }
      else { frozen = true; quality = 1; }
    } else if (avg > 40 && canTrade) {
      quality = Math.max(QUALITY_FLOOR, quality * 0.8); warm = 0;
    }
  };

  const wantsLoop = () => ready && !lost && !dead && !reduce && !paused && !frozen && visible && !document.hidden;

  const frame = (now: number) => {
    raf = 0;
    const ms = last ? now - last : 1000 / 60;
    last = now;
    const dt = Math.min(ms, 100) / 1000;
    pace(ms);
    clock += dt;

    if (mouse.moved) {
      mouse.moved = false;
      const r = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        mouse.tx = clamp(((mouse.px - r.left) / r.width) * 2 - 1, -1.25, 1.25);
        mouse.ty = clamp(((mouse.py - r.top) / r.height) * 2 - 1, -1.25, 1.25);
      }
    }
    const km = 1 - Math.pow(0.95, dt * 60);
    mouse.x += (mouse.tx - mouse.x) * km;
    mouse.y += (mouse.ty - mouse.y) * km;

    // placement eases toward what the page asked for; a new target retargets it
    const kp = 1 - Math.exp(-dt * 9);
    at.cx += (to.cx - at.cx) * kp;
    at.cy += (to.cy - at.cy) * kp;
    at.scale += (to.scale - at.scale) * kp;
    at.mask += (to.mask - at.mask) * kp;

    if (lit !== litTo) {
      const x = clamp((now - litStart) / materialMs, 0, 1);
      lit = x >= 1 ? litTo : litFrom + (litTo - litFrom) * easeMove(x);
    }

    if (frozen) { still(); return; }
    draw();
    if (wantsLoop()) raf = requestAnimationFrame(frame);
  };

  /* Start or stop the loop to match the current state. */
  const sync = () => {
    if (wantsLoop()) {
      if (!raf) { last = 0; warm = 0; slowRun = 0; paceSum = 0; paceN = 0; raf = requestAnimationFrame(frame); }
    } else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  };

  /* ---------------------------------------------------------------- events */
  const onMove = (e: MouseEvent) => { if (reduce) return; mouse.px = e.clientX; mouse.py = e.clientY; mouse.moved = true; };
  // a GPU that froze under load gets another go when the blob comes back into view
  const thaw = () => { if (frozen && !software) { frozen = false; quality = QUALITY_FLOOR; } };
  const onVisibility = () => { if (!document.hidden) thaw(); sync(); if (!document.hidden && !raf) still(); };
  const onWindowResize = () => { if (!raf) still(); };
  const onMotion = () => {
    reduce = motion.matches;
    if (reduce) { mouse.tx = mouse.ty = mouse.x = mouse.y = 0; }
    sync();
    if (!raf) still();
  };
  const onLost = (e: Event) => { e.preventDefault(); lost = true; sync(); pearl(true); };
  const onRestored = () => {
    lost = false;
    ready = build();
    if (ready) { pearl(false); still(); }
    sync();
  };

  const offTheme = onThemeChange((theme) => {
    readTokens();
    litFrom = lit; litTo = theme === 'light' ? 1 : 0; litStart = performance.now();
    if (!raf) still();
  });

  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
    const box = entries[entries.length - 1].contentRect;
    if (box.width === cssW && box.height === cssH) return;
    cssW = box.width; cssH = box.height;
    if (fallback) pearl(true);
    if (!raf) still();
  });
  ro?.observe(canvas);

  const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
    const now = entries[entries.length - 1].isIntersecting;
    if (now && !visible) thaw();
    visible = now;
    sync();
  }, { rootMargin: '120px' });
  io?.observe(canvas);

  window.addEventListener('mousemove', onMove, { passive: true });
  window.addEventListener('resize', onWindowResize);
  document.addEventListener('visibilitychange', onVisibility);
  motion.addEventListener?.('change', onMotion);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  /* ---------------------------------------------------------------- start */
  if (gl && gl.isContextLost()) {
    // an earlier owner let this context go: ask for it back and wait
    lost = true;
    pearl(true);
    gl.getExtension('WEBGL_lose_context')?.restoreContext();
  } else {
    ready = build();
    if (!ready) pearl(true);
    else if (wantsLoop()) sync();
    else still();
  }

  return {
    set(next) {
      if (dead) return;
      const was = [to.cx, to.cy, to.scale, to.mask, paused].join();
      if (next.cx !== undefined) to.cx = finite(next.cx, to.cx);
      if (next.cy !== undefined) to.cy = finite(next.cy, to.cy);
      if (next.scale !== undefined) to.scale = Math.max(0.05, finite(next.scale, to.scale));
      if ('mask' in next) to.mask = maskOf(next.mask);
      if (next.paused !== undefined) paused = next.paused;
      if (was === [to.cx, to.cy, to.scale, to.mask, paused].join()) return;
      if (fallback) pearl(true);
      sync();
      if (!raf) still();
    },
    destroy() {
      if (dead) return;
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      io?.disconnect();
      offTheme();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('resize', onWindowResize);
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener?.('change', onMotion);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      canvas.style.background = '';
      canvas.style.objectFit = '';
      canvas.style.objectPosition = '';
      const g = gl;
      if (g && !g.isContextLost()) { g.deleteProgram(prog); g.deleteBuffer(buf); }
      ready = false;
      // give the GPU back once the canvas has really left the page (a remount
      // on the same canvas, as React StrictMode does, keeps its context)
      setTimeout(() => { if (g && !canvas.isConnected) g.getExtension('WEBGL_lose_context')?.loseContext(); }, 0);
    },
  };
}
