import './route.css';

/* RouteTransition. Runs a route change inside a View Transition.

   Rebuilt from the Kites clip "Browser window that moves with you" by
   @oleksiibe, with the Kites page-transitions skill as the rule book:
   - the frame (the nav) holds still, only the content that changed moves
   - the old page leaves the way you push it and the new one comes in from the
     side you are heading to, 16px at most, and back is the exact mirror
   - the old page leaves 20 percent faster than the new one arrives, 420ms in all
   - a second route change mid-flight changes course without a jump

   Markup contract (the CSS lives in route.css, nothing else to write):
     class VT.page on the element whose content the router swaps
     class VT.nav  on the nav
   With no VT.page element on the page, the whole viewport is treated as the page.

   `update` must put the new page in the DOM before it returns. With React that
   means flushSync(() => setRoute(next)). If the DOM has not changed when it
   returns, the first DOM change is awaited instead (150ms at most), so an
   update that only sets location.hash still lands inside the transition. */

export type RouteDir = 'forward' | 'back';

export type RouteOptions = {
  /** Force the reduced-motion dissolve. Left out, the system setting decides. */
  reduced?: boolean;
  /** Keys of the page being left and the page being entered. When given, the
      window scroll is remembered for each key: a forward move lands at the top,
      a move back returns to where that page was left. Leave it out to keep
      scrolling in your own hands (do it inside `update`). */
  scroll?: { from: string; to: string };
};

/** The view-transition-name values in use. Each is also the marker class that
    carries the name: put VT.page on the swapped element and VT.nav on the nav. */
export const VT: { nav: string; page: string } = { nav: 'fx-route-nav', page: 'fx-route-page' };

/** Direction from the order of the pages: later in the list is forward. */
export function routeDir<T>(order: readonly T[], from: T, to: T): RouteDir {
  return order.indexOf(to) < order.indexOf(from) ? 'back' : 'forward';
}

type Transition = { ready: Promise<void>; finished: Promise<void> };
type VTDoc = Document & { startViewTransition?: (cb: () => void | Promise<void>) => Transition };
type Job = { update: () => void; dir: RouteDir; scroll?: { from: string; to: string } };
type Flight = {
  queue: Job[] | null;      // updates waiting for the picture of the old page; null once they ran
  placed: boolean;          // the nav's part is decided (it cannot change after capture)
  whole: boolean;           // no page marker: the root is the page
  page: DOMRect | null;     // where the old page sat
  nav: DOMRect | null;      // where the old nav sat, null when it was off screen
  navEl: Element | null;
  sx: number;
  sy: number;
};

const FLAGS = ['vt-route', 'vt-route-back', 'vt-route-calm', 'vt-route-free', 'vt-route-mix', 'vt-route-whole'];
const PROPS = ['--fx-route-ox', '--fx-route-oy', '--fx-route-glass', '--fx-route-radius'];
const LATE_MS = 150;        // longest wait for an update that commits late
const RETARGET_BELOW = 0.8; // an arriving page fainter than this is swapped in flight

let flight: Flight | null = null;
const scrollAt = new Map<string, number>();

const find = (name: string) => document.querySelector(`.${name}`);

function clear(root: HTMLElement) {
  root.classList.remove(...FLAGS);
  for (const p of PROPS) root.style.removeProperty(p);
  if (root.getAttribute('style') === '') root.removeAttribute('style');
}

/* Run one update and say when the DOM has changed: undefined when it changed
   at once, a promise when the change comes a moment later. */
function commit(update: () => void): Promise<void> | undefined {
  if (typeof MutationObserver !== 'function') { update(); return undefined; }
  let wake: (() => void) | null = null;
  const seen = new MutationObserver(() => wake?.());
  seen.observe(document.body, { childList: true, subtree: true });
  try { update(); } catch (e) { seen.disconnect(); throw e; }
  if (seen.takeRecords().length > 0) { seen.disconnect(); return undefined; }
  return new Promise<void>((resolve) => {
    const done = () => { clearTimeout(timer); seen.disconnect(); resolve(); };
    const timer = setTimeout(done, LATE_MS);
    wake = done;
  });
}

function run(job: Job): Promise<void> | undefined {
  const s = job.scroll;
  if (s) scrollAt.set(s.from, window.scrollY);
  const place = () => {
    if (s) window.scrollTo({ left: 0, top: job.dir === 'back' ? scrollAt.get(s.to) ?? 0 : 0, behavior: 'instant' });
  };
  const late = commit(job.update);
  if (late) return late.then(place);
  place();
  return undefined;
}

/* Where the old page and the old nav sit, read as late as possible before the capture. */
function measure(f: Flight, root: HTMLElement) {
  const page = find(VT.page);
  const nav = find(VT.nav);
  f.whole = !page;
  f.page = page ? page.getBoundingClientRect() : null;
  f.sx = window.scrollX;
  f.sy = window.scrollY;
  f.navEl = nav;
  const r = nav ? nav.getBoundingClientRect() : null;
  f.nav = r && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth ? r : null;
  root.classList.toggle('vt-route-whole', f.whole);
  if (nav && f.nav) {
    const cs = getComputedStyle(nav);
    root.style.setProperty('--fx-route-glass', cs.backdropFilter || cs.getPropertyValue('-webkit-backdrop-filter') || 'none');
    root.style.setProperty('--fx-route-radius', cs.borderRadius || '0px');
  }
}

/* After the update: pin the picture of the old page to where it was (the new
   page may sit elsewhere, for example after a scroll to the top), and decide
   what the nav does. */
function settle(f: Flight) {
  if (flight !== f) return;
  const root = document.documentElement;
  if (!f.whole) {
    const page = find(VT.page);
    const p = page ? page.getBoundingClientRect() : null;
    const ox = f.page && p ? f.page.left - p.left : window.scrollX - f.sx;
    const oy = f.page && p ? f.page.top - p.top : window.scrollY - f.sy;
    root.style.setProperty('--fx-route-ox', `${ox}px`);
    root.style.setProperty('--fx-route-oy', `${oy}px`);
  }
  if (f.placed) return;
  f.placed = true;
  const nav = find(VT.nav);
  const n = nav ? nav.getBoundingClientRect() : null;
  const o = f.nav;
  const pinned = !!o && !!n
    && Math.abs(o.left - n.left) < 1 && Math.abs(o.top - n.top) < 1
    && Math.abs(o.width - n.width) < 1 && Math.abs(o.height - n.height) < 1;
  root.classList.toggle('vt-route-free', !pinned);
  root.classList.toggle('vt-route-mix', pinned && nav !== f.navEl);
}

/* How visible the arriving page is right now, 0 to 1. */
function arriving(root: HTMLElement): number {
  try {
    const name = root.classList.contains('vt-route-whole') ? 'root' : VT.page;
    const o = parseFloat(getComputedStyle(root, `::view-transition-new(${name})`).opacity);
    return Number.isFinite(o) ? o : 1;
  } catch {
    return 1;
  }
}

export function routeTransition(update: () => void, dir: RouteDir = 'forward', opts: RouteOptions = {}): void {
  const root = document.documentElement;
  const doc = document as VTDoc;
  const job: Job = { update, dir, scroll: opts.scroll };

  // No API, a hidden tab, or the theme reveal owns the root transition: a plain swap.
  if (typeof doc.startViewTransition !== 'function' || document.hidden || root.classList.contains('vt-theme')) {
    run(job);
    return;
  }

  const now = flight;
  if (now) {
    // The old page has not been captured yet: join that move, so a burst of
    // clicks makes one transition, straight to the last page asked for.
    if (now.queue) {
      now.queue.push(job);
      root.classList.toggle('vt-route-back', dir === 'back');
      return;
    }
    // The new page is still faint: swap what is arriving and let the motion
    // carry on. Nothing restarts and nothing flashes.
    if (arriving(root) < RETARGET_BELOW) {
      const late = run(job);
      if (late) late.then(() => settle(now));
      else settle(now);
      return;
    }
    // Otherwise the page has as good as landed: start again from it below.
  }

  const calm = opts.reduced ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  clear(root);
  root.classList.add('vt-route');
  if (dir === 'back') root.classList.add('vt-route-back');
  if (calm) root.classList.add('vt-route-calm');

  const me: Flight = { queue: [job], placed: false, whole: false, page: null, nav: null, navEl: null, sx: 0, sy: 0 };
  flight = me;
  measure(me, root);
  requestAnimationFrame(() => { if (flight === me && me.queue) measure(me, root); });

  const land = () => { if (flight === me) { flight = null; clear(root); } };
  let vt: Transition;
  try {
    vt = doc.startViewTransition(() => {
      const jobs = me.queue ?? [];
      me.queue = null;
      let step: Promise<void> | undefined;
      for (const j of jobs) step = step ? step.then(() => run(j)) : run(j);
      if (step) return step.then(() => settle(me));
      settle(me);
    });
  } catch {
    // The document refused a transition: a plain swap.
    const jobs = me.queue ?? [];
    me.queue = null;
    land();
    for (const j of jobs) run(j);
    return;
  }
  vt.ready.catch(() => { /* skipped or replaced: the update still ran */ });
  vt.finished.then(land, land);
}
