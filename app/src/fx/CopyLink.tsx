import { useEffect, useState } from 'react';
import { readRef } from '../site';

/* A link opened from X on a phone opens inside X, where there is no wallet, and nothing done there moves along. This hands
   over the address, so the person can paste it in the browser of their wallet app before they start. */
let announced = false;   // a wallet can say it is here in two ways: an object on the page, or an answer to this question
addEventListener('eip6963:announceProvider', () => { announced = true; });
const missing = () => matchMedia('(pointer: coarse)').matches && !announced && !(window as { ethereum?: unknown }).ethereum;
export const onPhone = () => matchMedia('(pointer: coarse)').matches;
/** True on a phone whose browser has no wallet. Some wallets arrive a moment after the page, so it looks again. */
export function useNoWallet() {
  const [no, setNo] = useState(false);
  useEffect(() => {
    dispatchEvent(new Event('eip6963:requestProvider'));
    const look = () => setNo(missing()), a = setTimeout(look, 250), b = setInterval(look, 1000);
    return () => { clearTimeout(a); clearInterval(b); };
  }, []);
  return no;
}

function CopyLink({ to }: { to: string }) {
  const [said, setSaid] = useState<'' | 'yes' | 'no'>(''), url = `https://sluicevault.com/${to}`;
  return (
    <>
      <button type="button" onClick={() => { navigator.clipboard?.writeText(url).then(() => setSaid('yes'), () => setSaid('no')) ?? setSaid('no'); }}>{said === 'yes' ? 'Copied. Open your wallet app' : 'Copy the link'}</button>
      {said === 'no' && <code className="copy-url">{url}</code>}
    </>
  );
}

/* One press opens this same page in the browser of a wallet app. OKX Wallet has its own link for that, and so does MetaMask.
   The OKX one is the app's own address and not their web page, which some countries block. A partner's link goes along. */
const there = (to: string) => { const r = readRef(); return `sluicevault.com/${to}${r ? `${to.includes('?') ? '&' : '?'}ref=${r}` : ''}`; };
export const walletLinks = (to: string) => ({ okx: `okx://wallet/dapp/url?dappUrl=${encodeURIComponent(`https://${there(to)}`)}`, metamask: `https://link.metamask.io/dapp/${there(to)}` });
/** `to` is a page without the #, such as "bounty" or "app?guide=1". */
export function OpenInWallet({ to }: { to: string }) {
  const at = walletLinks(to);
  return (
    <div className="open-in">
      <button type="button" className="primary" data-to={at.okx} onClick={() => { location.href = at.okx; }}>Open in OKX Wallet</button>
      <button type="button" data-to={at.metamask} onClick={() => { location.href = at.metamask; }}>Open in MetaMask</button>
      <CopyLink to={to} />
      <small>Another wallet, or nothing opened? Copy the link and paste it in the browser inside your wallet app.</small>
    </div>
  );
}
