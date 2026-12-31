/* The bright edge on every main button sits where the hand is.
   After the Kites clip "Liquid metal buttons that reflect the cursor" by
   @Jakubantalik. One listener for the page; it only writes a CSS angle. */
export function startMetal() {
  if (matchMedia('(prefers-reduced-motion: reduce), (hover: none)').matches) return;
  const last = new WeakMap<HTMLElement, number>();
  let x = 0, y = 0, raf = 0;
  const paint = () => {
    raf = 0;
    document.querySelectorAll<HTMLElement>('.btn-k').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const to = Math.atan2(y - r.top - r.height / 2, x - r.left - r.width / 2) * 57.2958 + 90;
      const from = last.get(el) ?? to;
      const next = from + ((((to - from) % 360) + 540) % 360) - 180;   // never the long way round
      last.set(el, next);
      el.style.setProperty('--ma', `${next}deg`);
    });
  };
  addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; raf ||= requestAnimationFrame(paint); }, { passive: true });
}
