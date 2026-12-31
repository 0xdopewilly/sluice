import { type Address, getAddress, isAddress } from 'viem';

/* Pump.fun shows X Layer coins at pump.fun/coin/<address>. Links are all we use: Pump.fun has no public way for other apps
   to read these pages, so prices come from the pool on X Layer. */
export const pumpUrl = (coin: string) => `https://pump.fun/coin/${coin}`;

/** The coin in something a person pasted: a Pump.fun link, or a plain address. A string answer says what is wrong. */
export function readCoin(raw: string): { coin: Address } | string {
  const s = raw.trim(), link = /^(?:https?:\/\/)?(?:www\.)?pump\.fun\/(?:coin\/)?([^/?#\s]+)/i.exec(s);
  const at = link ? link[1] : s;
  if (isAddress(at, { strict: false })) return { coin: getAddress(at.toLowerCase()) };
  if (link && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(at)) return 'That coin is on Solana. Sluice trades coins on X Layer, whose address starts with 0x.';
  return link ? 'That Pump.fun link has no X Layer coin in it.' : 'That is not a Pump.fun link or a token address.';
}

/* A link can end in ?coin=0x… to suggest a coin. It only fills in the box: the person looks at the coin and adds it. */
export const linkedCoin = () => {
  const c = new URLSearchParams(location.hash.split('?')[1] ?? '').get('coin') ?? '';
  return isAddress(c, { strict: false }) ? getAddress(c.toLowerCase()) : null;
};
