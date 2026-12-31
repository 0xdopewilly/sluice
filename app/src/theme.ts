import { useSyncExternalStore } from 'react';

/* Theme store. The theme lives on <html data-theme="dark|light"> (set before
   first paint by the inline script in index.html) and in localStorage. Dark is
   the default. Switching opens the new theme as a circle from the point given
   (View Transitions), and falls back to an instant swap. */

export type Theme = 'dark' | 'light';
const KEY = 'sluice.theme';
const EVENT = 'sluice:theme';

/* the browser's own bar takes the page colour */
const bar = (t: Theme) => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f4f5f2' : '#000000');

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  bar(t);
  try { localStorage.setItem(KEY, t); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: t }));
}

export function initTheme() {
  let t: Theme = 'dark';
  try { if (localStorage.getItem(KEY) === 'light') t = 'light'; } catch { /* ignore */ }
  document.documentElement.dataset.theme = t;
  bar(t);
}

type Origin = { x: number; y: number };
type VTDoc = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };

export function setTheme(t: Theme, origin?: Origin) {
  if (t === getTheme()) return;
  const doc = document as VTDoc;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce) { apply(t); return; }
  const html = document.documentElement;
  const x = origin?.x ?? innerWidth - 80;
  const y = origin?.y ?? 48;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  html.classList.add('vt-theme');
  const vt = doc.startViewTransition(() => apply(t));
  vt.ready.then(() => {
    html.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 640, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  }).catch(() => { /* transition skipped */ });
  vt.finished.finally(() => html.classList.remove('vt-theme'));
}

export function toggleTheme(origin?: Origin) {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark', origin);
}

/* Subscribe to theme changes outside React (canvas and WebGL code). */
export function onThemeChange(cb: (t: Theme) => void): () => void {
  const h = () => cb(getTheme());
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (cb) => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getTheme,
    () => 'dark' as Theme,
  );
}

/* Read a token as the browser currently resolves it (for canvas drawing). */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
