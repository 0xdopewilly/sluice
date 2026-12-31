/* Explorer links, kept apart from the chain code so the page frame does not have to load it.
   This is OKX's own X Layer explorer: it marks transactions that carry a post-quantum signature. */
export const explorerTx = (hash: string) => `https://web3.okx.com/explorer/x-layer/evm/tx/${hash}`;
export const explorerAddr = (a: string) => `https://web3.okx.com/explorer/x-layer/evm/address/${a}`;

/* Some networks block okx.com. The page asks once whether it answers. If it does not, a press on one of the links above
   opens the same transaction or address on OKLink instead. OKX's list of post-quantum work has no copy there. */
const OKX = /^https:\/\/web3\.okx\.com\/explorer\/x-layer\/evm\/(tx|address)\//;
/** The same page on OKLink. */
export const okLink = (href: string) => href.replace(OKX, 'https://www.oklink.com/x-layer/evm/$1/');
let blocked = false;
export function watchExplorer() {
  setTimeout(() => { fetch('https://web3.okx.com/favicon.ico', { mode: 'no-cors', signal: AbortSignal.timeout(6000) }).catch(() => { blocked = true; }); }, 1500);
  const swap = (e: Event) => {
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    // A link that says OKX goes to OKX. It has an OKLink one beside it.
    if (blocked && a && !a.hasAttribute('data-exact')) a.href = okLink(a.href);
  };
  for (const kind of ['pointerdown', 'click', 'auxclick', 'contextmenu']) addEventListener(kind, swap, true);
}
