import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { routeDir, routeTransition } from './fx/route';
import { loadPage } from './pages/load';
import { explorerAddr } from './links';
import type { Address, WalletClient } from 'viem';

/* Shared constants, the hash router and the console's shared types. */

export const FACTORY = '0xE263ab4aC43841A957795bdd2053646B41d22f4D';
export const POLICY = '0xd79178855b9e2600662FE52C8C379a40230e4533';
export const BIG_POLICY = '0x06e5Bc834dC0D743a8Ae310cB3ae4Eefce208AE4';
export const CANARY = '0x44245f9815B9a6D238e09e21837f352E7A4d6C36';
export const scan = explorerAddr;
export const FACTORY_SCAN = scan(FACTORY);
/* The public vault. Its bot key is printed here on purpose: anyone may use it, and it still cannot reach the
   cold chamber. With null here, the arena uses the visitor's own vault instead. */
export const ARENA: { vault: Address; key: `0x${string}` } | null = {
  vault: '0x3479DC1fA96AF60fa74B043edF17E8598ec587ED',
  key: '0xc056261a1ea3608c8f6f70c5fdaf925290e54870dad6f7d4e2c45c654745dadf',
};
/* What the savings are worth in round numbers, read from the vault itself, so the page never says more than is there. */
export const prizeWorth = (okb: number) => (okb > 0.54 ? '$50' : okb > 0.27 ? '$25' : '');
/* The robbery with real money in the savings runs for 24 hours, from Dec 31 2026, 20:00 UTC. After that the owner may take the money back. */
export const ROUND_ENDS = Date.UTC(2027, 0, 1, 20, 0);
/* How that round ended. Filled in by hand once it is settled, with the transaction that took the money back. */
export const ROUND_RESULT: { tx: string } | null = { tx: '0x374f6208348605756ffcdd13cb8a0b0cf9611a1c2037179a92bf539db3acf490' };
export const ML_DSA = '0x786C617965720000000000000000000000000100';
export const SLH_DSA = '0x786C617965720000000000000000000000000101';

/* The tester bounty. The contract holds the prize money. VITE_BOUNTY points a test build at another one. */
export const BOUNTY = {
  contract: ((import.meta.env.VITE_BOUNTY as string | undefined) ?? '0x273D70b71332b4Ea41DF305F97a95eE5482fdb8A') as Address | null,
  // Closed to visitors until then: no link leads there, and the address itself goes to the home page.
  opens: Date.UTC(2027, 0, 1, 11, 0),
  winners: 5, prize: 5, results: 'Jan 5', claimBy: 'Jan 20',
  reportsEnd: Date.UTC(2027, 0, 4, 22, 59), closes: 'Jan 4, 22:59 UTC',
  // Day 2 opens 20 hours after the first sale. A first sale later than this leaves no time for it.
  lastSale: Date.UTC(2027, 0, 4, 2, 0), startBy: 'Jan 3', saleBy: 'Jan 4, 02:00 UTC',
};
export const BOUNTY_SHOWN = import.meta.env.DEV || !!import.meta.env.VITE_BOUNTY || (!!BOUNTY.contract && Date.now() >= BOUNTY.opens);

export type Route = '/' | '/rob' | '/bounty' | '/guide' | '/app' | '/partners' | '/docs' | '/proof' | '/lost';
export const ROUTES: Route[] = ['/', '/rob', '/guide', '/app', '/bounty', '/partners', '/docs', '/proof', '/lost'];
export function readRoute(): Route {
  const h = location.hash.replace(/^#/, '').split('?')[0];
  if (h.startsWith('/rob')) return '/rob';
  if (h.startsWith('/app')) return '/app';
  if (h.startsWith('/guide') || h.startsWith('/how')) return '/guide';
  if (h.startsWith('/partners')) return '/partners';
  if (h.startsWith('/bounty') || h.startsWith('/test')) {
    if (!BOUNTY_SHOWN && Date.now() >= BOUNTY.opens) location.reload();   // this tab was open before the bounty was
    return BOUNTY_SHOWN ? '/bounty' : '/';
  }
  if (h.startsWith('/docs')) return '/docs';
  if (h.startsWith('/proof') || h.startsWith('/verify')) return '/proof';
  if (h.startsWith('/about')) location.replace('/about');   // a page of its own, without the app
  return h === '' || h === '/' || h.startsWith('/about') ? '/' : '/lost';
}
/* A partner's link ends in ?ref=<their address>. The last one opened counts, and it is only used when this browser
   makes a vault. The person sees it before they deploy and can take it off. */
const REF = 'sluice.ref', ADDRESS = /^0x[0-9a-f]{40}$/i;
export function keepRef() {
  const ref = new URLSearchParams(location.hash.split('?')[1] ?? '').get('ref');
  if (ref && ADDRESS.test(ref)) localStorage.setItem(REF, ref);
}
/* A short link (/app?ref=…) arrives with its query in front of the #. Put it behind, where every screen reads it. */
export function tidyLink() {
  const q = new URLSearchParams(location.search);
  if (!['ref', 'coin', 'guide'].some((k) => q.has(k))) return;
  const [path, had] = location.hash.split('?');
  new URLSearchParams(had ?? '').forEach((v, k) => q.set(k, v));
  history.replaceState(history.state, '', `${location.pathname}${path || '#/app'}?${q}`);
}
export const readRef = () => { const r = localStorage.getItem(REF); return r && ADDRESS.test(r) ? (r as Address) : null; };
export const dropRef = () => localStorage.removeItem(REF);
export const refLink = (who: string, coin?: string) => `${location.origin}${location.pathname}#/app?ref=${who}${coin ? `&coin=${coin}` : ''}`;
export const go = (path: string) => { location.hash = path; };
export function useRoute(): Route {
  const [r, setR] = useState<Route>(readRoute);
  const cur = useRef<Route>(r);
  useEffect(() => {
    keepRef();
    const on = () => {
      keepRef();
      const from = cur.current, to = readRoute();
      if (from === to) return;
      loadPage(to).then(() => {
        const from = cur.current;
        if (from === to || readRoute() !== to) return;   // they have moved on while it loaded
        cur.current = to;
        routeTransition(() => flushSync(() => setR(to)), routeDir(ROUTES, from, to), { scroll: { from, to } });
      }, () => location.reload());   // the files changed under an open tab: start fresh on the new page
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export type Log = { t: string; href?: string };
export type LogFn = (t: string, href?: string) => void;
export type ConsoleTab = 'create' | 'session' | 'defense';

/* Everything a console screen can ask the app for. */
export type ConsoleProps = {
  wallet: WalletClient | null;
  account: Address | null;
  vault: Address | null;
  setVault: (v: Address) => void;
  connect: () => void;
  warmUnlocked: boolean;
  /** Says whose key is open. Without a vault it means the one on screen. */
  setWarmUnlocked: (b: boolean, vault?: Address) => void;
  log: LogFn;
};

/* Why the vault said no, by the name it gives in the contract. */
const WHY: Record<string, string> = {
  WouldTouchCold: 'The bot does not hold that much.',
  OverPerTxCap: 'That is over the limit per trade.',
  OverDailyCap: 'That is over what is left for today.',
  OverHotBalance: 'The bot does not hold that much.',
  TokenNotAllowed: 'The bot is not allowed to trade that coin.',
  PriceOutOfBand: 'The price is outside the range you signed. Start the bot again to set a new range.',
  SlippageExceeded: 'The price moved more than you allowed. Try again, or allow more.',
  SessionExpiredOrStale: 'The bot has stopped. Start it again.',
  UnknownSigner: 'This bot key has not been started yet.',
  SessionTooLong: 'A bot can run for 7 days at most.',
  BadMarkets: 'The token list is not valid.',
  OrderNonceUsed: 'That order was already used.',
  Killed_: 'You stopped this bot. Make a new key with your Recovery Card to start one again.',
  CanaryTripped: 'The quantum canary has tripped, so everyday keys are frozen.',
  BadToken: 'That token cannot be traded here.',
  NoPair: 'That token has no WOKB pool.',
  EmptyReserves: 'That pool is empty.',
  SigExpired: 'The signature ran out before it was sent. Sign again.',
  Expired: 'The order ran out before it was sent. Try again.',
  BadPqKey: 'That key does not belong to this vault.',
  PqVerifyFailed: 'The post-quantum signature did not verify.',
  CeilingExceeded: 'Those limits are over the most Fusebox allows for one session.',
  GrantRejectedByFuse: 'Fusebox refused those limits.',
  GrantExceedsCeiling: 'Those limits are over the most this vault was made for.',
};
const text = (e: any) => String(e?.shortMessage || '') + ' ' + String(e?.message || e);
/* The vault's own error name when there is one, else the start of the message. */
export function decodeErr(e: any): string {
  const s = text(e);
  return Object.keys(WHY).find((name) => new RegExp(`\\b${name}\\b`).test(s)) ?? (e?.shortMessage || s.trim()).slice(0, 120);
}
/* True only when the vault itself said no, and not a wallet or the network. */
export const vaultSaidNo = (e: any) => decodeErr(e) in WHY;
/* What wallets and networks say when they are stuck, in words a person can act on. */
const STUCK: [RegExp, string][] = [
  [/insufficient funds|insufficient balance for transfer|exceeds the balance of the account|gas required exceeds allowance/i, 'Your wallet does not have enough OKB on X Layer for this. Add a little and try again.'],
  [/already pending|-32002/i, 'Your wallet is still waiting for an answer from you. Open it, answer there, and try again.'],
  [/malicious|deceptive|suspicious/i, 'Your wallet stopped this because it sees a risk. Take that seriously. If this is a trade, the coin itself may be the problem. Wallets also warn about contracts they do not know yet, and every vault is new. Compare the address in your wallet with the one on this page, and go on only if they are the same.'],
  [/status: 4(03|29)|too many requests|rate limit|request could not be satisfied|access denied/i, 'X Layer is turning away questions right now.'],
  [/timed? ?out|took too long|failed to fetch|http request failed/i, 'X Layer did not answer in time.'],
  [/nonce (is )?too|invalid nonce/i, 'Your wallet and X Layer do not agree on what was sent before. Wait a minute and try again.'],
  [/execution reverted/i, 'X Layer refused it and did not say why. Nothing changed in your vault.'],
  [/internal (json-rpc )?error|unknown rpc error|-32603/i, 'Your wallet could not send it and did not say why. Close its other windows and try again.'],
];
const stuck = (e: any) => {
  const says = STUCK.find(([re]) => re.test(text(e)))?.[1];
  return says?.startsWith('X Layer') ? `${says} ${e?.asked ? 'If your wallet shows it as sent, do not press again. If not, try again in a minute.' : 'Try again in a minute.'}` : says;
};
/* They pressed Cancel in the wallet. A server that answers "access denied" is something else. */
const declined = (e: any) => [e, e?.cause, e?.cause?.cause].some((x) => x?.code === 4001) || /user (rejected|denied|cancel)|rejected the request|action_rejected/i.test(text(e));
/* The same thing as a sentence. `asked` is set by send() once the wallet was open: only then can something be on its way already. */
export const sayErr = (e: any) => {
  if (declined(e)) return 'You declined it in the wallet.';
  if (/does not match the target chain/i.test(text(e))) return 'Your wallet is on another network. Switch it to X Layer, then try again.';
  if (/UniswapV2: K\b/.test(text(e))) return 'This coin traded its own tax in the middle of the sale, so the pool refused it. Nothing was sold. Try again in a while, or take the coin out with your Recovery Card.';
  const name = decodeErr(e); return WHY[name] ?? stuck(e) ?? name;
};
