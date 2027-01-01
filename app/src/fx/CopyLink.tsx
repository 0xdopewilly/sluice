import { useEffect, useState } from 'react';

/* A link opened from X on a phone opens inside X, where there is no wallet, and nothing done there moves along. This hands
   over the address, so the person can paste it in the browser of their wallet app before they start. */
let announced = false;   // a wallet can say it is here in two ways: an object on the page, or an answer to this question
addEventListener('eip6963:announceProvider', () => { announced = true; });
const missing = () => matchMedia('(pointer: coarse)').matches && !announced && !(window as { ethereum?: unknown }).ethereum;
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

export function CopyLink({ to, main }: { to: string; main?: boolean }) {
  const [said, setSaid] = useState<'' | 'yes' | 'no'>(''), url = `https://sluicevault.com/${to}`;
  return (
    <>
      <button type="button" className={main ? 'primary' : undefined} onClick={() => { navigator.clipboard?.writeText(url).then(() => setSaid('yes'), () => setSaid('no')) ?? setSaid('no'); }}>{said === 'yes' ? 'Copied. Open your wallet app' : 'Copy the link'}</button>
      {said === 'no' && <code className="copy-url">{url}</code>}
    </>
  );
}
