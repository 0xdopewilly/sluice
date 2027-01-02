import type { ComponentType } from 'react';
import type { ConsoleProps, ConsoleTab, Log, Route } from '../site';
import type { RobPage } from './Rob';

/* Launch and Docs are fetched on their own, so Home never pays for the wallet
   and chain code. Moving between pages waits for the files, so nothing blank
   ever slides in. Opening one directly shows its title while they arrive. */
type ConsolePage = ComponentType<ConsoleProps & { tab: ConsoleTab; setTab: (t: ConsoleTab) => void; logs: Log[] }>;
export type PartnerProps = Pick<ConsoleProps, 'wallet' | 'account'>;
export type BountyProps = Pick<ConsoleProps, 'wallet' | 'account' | 'connect'> & { open: (tab: ConsoleTab) => void };
export const pages: { rob?: typeof RobPage; bounty?: ComponentType<BountyProps>; console?: ConsolePage; docs?: ComponentType; guide?: ComponentType; proof?: ComponentType; partners?: ComponentType<PartnerProps> } = {};

export async function loadPage(r: Route): Promise<void> {
  if (r === '/app') { import('../fx/TxIsland').catch(() => {}); pages.console ??= (await import('./Console')).ConsolePage; }
  if (r === '/rob') { import('../fx/TxIsland').catch(() => {}); pages.rob ??= (await import('./Rob')).RobPage; }
  if (r === '/partners') pages.partners ??= (await import('./Partners')).PartnersPage;
  if (r === '/guide') pages.guide ??= (await import('./Guide')).GuidePage;
  if (r === '/proof') pages.proof ??= (await import('./Proof')).ProofPage;
  if (r === '/bounty') { import('../fx/TxIsland').catch(() => {}); pages.bounty ??= (await import('./Bounty')).BountyPage; }
  if (r === '/docs') pages.docs ??= (await import('./Docs')).DocsPage;
}

/* Once the page is quiet, fetch the others so the next click is instant.
   Pointing at a link fetches it sooner. Skipped for people saving data. */
export function warmPages() {
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  const quiet = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1500));
  const get = (r: Route) => { loadPage(r).catch(() => { /* the click will try again */ }); };
  const near = (e: Event) => {
    const to = (e.target as Element | null)?.closest?.('a[href^="#/"]')?.getAttribute('href')?.slice(1);
    if (to === '/rob' || to === '/app' || to === '/docs' || to === '/partners' || to === '/guide' || to === '/proof' || to === '/bounty') get(to);
  };
  addEventListener('pointerover', near, { passive: true });
  addEventListener('focusin', near);
  if (!saving) setTimeout(() => quiet(() => { get('/rob'); get('/app'); get('/guide'); quiet(() => { get('/docs'); quiet(() => { get('/bounty'); get('/proof'); quiet(() => get('/partners')); }); }); }), 2500);
}
