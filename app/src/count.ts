/* How many people come, and how far they get. Vercel's own counter: no cookies. A step is counted as a page, for example
   /rob/lock-1. The name somebody types at the door is never sent. Only the real site counts. */
declare global { interface Window { va?: (...a: unknown[]) => void; vaq?: unknown[][] } }
const REAL = location.hostname === 'sluicevault.com';
export const seen = (path: string) => { if (REAL) window.va?.('pageview', { route: path, path }); };
export function startCount() {
  if (!REAL) return;
  window.va ??= (...a) => { (window.vaq ??= []).push(a); };
  const s = document.createElement('script'); s.defer = true; s.src = '/_vercel/insights/script.js'; s.dataset.disableAutoTrack = '1'; document.head.append(s);
  const page = () => seen(location.hash.replace(/^#/, '').split('?')[0] || '/');
  page(); addEventListener('hashchange', page);
}
