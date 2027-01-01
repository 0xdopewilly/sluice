import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react';
import type { Address, WalletClient } from 'viem';
import type { WalletOption } from './chain';
import { PageHead, SiteNav, SiteFooter, WalletModal } from './shell';
import { HomePage } from './pages/Home';
import { NotFoundPage } from './pages/NotFound';
import { island, reasonOf } from './console/tx';
import { loadPage, pages } from './pages/load';
import { ARENA, go, useRoute, type ConsoleTab, type Log } from './site';
import { VT } from './fx/route';
import { txIsland } from './fx/txStore';
import { onPhone } from './fx/CopyLink';

const now = () => new Date().toLocaleTimeString();

/* A page whose files are still on the way. Its title is already up. */
function Waiting({ failed }: { failed: boolean }) {
  return <div className="page-wait" role="status">{failed ? <><p>This page did not load.</p><button onClick={() => location.reload()}>Try again</button></> : <p>Loading</p>}</div>;
}

/* The transaction pill, fetched the first time it has something to say. */
function Island() {
  const busy = useSyncExternalStore(txIsland.subscribe, txIsland.get) !== null;
  const [Pill, setPill] = useState<ComponentType | null>(null);
  useEffect(() => { if (busy && !Pill) import('./fx/TxIsland').then((m) => setPill(() => m.TxIsland as ComponentType), () => {}); }, [busy, Pill]);
  return Pill && <Pill />;
}

export default function App() {
  const route = useRoute();
  const [account, setAccount] = useState<Address | null>(null);
  const [wallet, setWallet] = useState<WalletClient | null>(null);
  const [provider, setProvider] = useState<unknown>(null);
  const [tab, setTab] = useState<ConsoleTab>(() => (localStorage.getItem('sluice.vault') ? 'session' : 'create'));   // somebody with a vault comes back to use it
  const [vault, setVault] = useState<Address | null>(() => (localStorage.getItem('sluice.vault') as Address) || null);
  const shown = useRef(vault), who = useRef(account); shown.current = vault; who.current = account;
  // The key that is open belongs to one vault, so remember which. For any other vault it counts as locked.
  const [openFor, setOpenFor] = useState<Address | null>(null);
  const warmUnlocked = !!vault && openFor?.toLowerCase() === vault.toLowerCase();
  const setWarmUnlocked = (b: boolean, v: Address | null = vault) => setOpenFor(b ? v : null);
  const [logs, setLogs] = useState<Log[]>([]);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [pickWallet, setPickWallet] = useState(false);
  const log = (t: string, href?: string) => setLogs((l) => [{ t: `${now()}  ${t}`, href }, ...l].slice(0, 40));

  useEffect(() => { if (vault) localStorage.setItem('sluice.vault', vault); }, [vault]);
  // The chain code loads after the first paint. Pressing Connect sooner waits for it.
  const find = async () => { const list = await (await import('./chain')).discoverWallets(); setWallets(list); return list; };
  useEffect(() => { const t = setTimeout(() => { find().catch(() => {}); }, 1200); return () => clearTimeout(t); }, []);

  async function doConnect(provider?: unknown) {
    setPickWallet(false);
    island.pending('Look at your wallet', 'Approve the connection there');
    try { const { account, wallet, provider: used } = await (await import('./chain')).connectWallet(provider); setAccount(account); setWallet(wallet); setProvider(used); log(`Wallet connected: ${account}`); island.mined('Wallet connected', undefined, 'On X Layer, chain 196'); }
    catch (e) { const why = reasonOf(e); log('Connecting failed: ' + why); island.failed('Wallet not connected', why); }
  }
  async function onConnectClick() {
    const list = wallets.length ? wallets : await find().catch(() => []);
    if (!list.length && onPhone()) return setPickWallet(true);   // nothing to connect here: offer to open the page in a wallet app
    if (list.length <= 1) doConnect(list[0]?.provider);
    else setPickWallet(true);
  }

  // Picking another account in the wallet moves the app to it, so nothing is ever sent from an account that is not on screen.
  useEffect(() => {
    if (!provider) return;
    let on = true, stop = () => {};
    import('./chain').then((c) => {
      if (!on) return;
      stop = c.followWallet(provider, (next) => {
        if (next?.toLowerCase() === who.current?.toLowerCase()) return;   // some wallets say it again without a change
        setOpenFor(null); import('./keystore').then((k) => k.keystore.lock()).catch(() => {});   // another person may be at the screen
        if (!next) { setAccount(null); setWallet(null); setProvider(null); log('The wallet disconnected.'); return; }
        setAccount(next); setWallet(c.walletFor(provider, next)); log(`Wallet changed: ${next}`);
      });
    });
    return () => { on = false; stop(); };
  }, [provider]);

  // This browser remembers the last vault it used. When a wallet connects, ask the chain which vaults are its own: if the
  // remembered one is not among them, open its newest. A wallet with no vault keeps the one on screen, which may be there by card.
  useEffect(() => {
    if (!account) return;
    let on = true;
    import('./actions').then((m) => m.vaultsMadeBy(account)).then((v) => {
      if (!on || !v.length) return;
      if (v.some((x) => x.toLowerCase() === shown.current?.toLowerCase())) return;
      setVault(v[v.length - 1]); log(`Found your vault: ${v[v.length - 1]}`);
    }, () => {});
    return () => { on = false; };
  }, [account]);

  const launch = () => go('/app');
  const Console = pages.console, Docs = pages.docs, Partners = pages.partners, Guide = pages.guide, Proof = pages.proof, Bounty = pages.bounty, Rob = pages.rob;
  const [load, setLoad] = useState<'wait' | 'done' | 'failed'>('wait');
  useEffect(() => { let on = true; loadPage(route).then(() => on && setLoad('done'), () => on && setLoad('failed')); return () => { on = false; }; }, [route]);
  const hack = () => go('/rob');

  return (
    <>
      {pickWallet && <WalletModal wallets={wallets} here={route === '/lost' ? '' : route.slice(1)} onPick={doConnect} onClose={() => setPickWallet(false)} />}

      <SiteNav account={account} onConnect={onConnectClick} route={route} />
      <Island />

      <div className={VT.page}>
        {route === '/' && <HomePage onLaunch={launch} onHack={hack} />}
        {route === '/rob' && <PageHead title={ARENA ? 'Rob our vault.' : 'Rob your vault.'} sub={ARENA ? 'You can open the three locks. The vault behind them is built not to open.' : 'Pretend its bot key leaked, and try to get the savings out.'} />}
        {route === '/app' && <PageHead title="Run the vault." sub="Everything you send from here is a real transaction on X Layer mainnet." />}
        {route === '/guide' && <PageHead title="How to use it." sub="Start with the robbery. It is free, and it shows you what the vault does." />}
        {route === '/partners' && <PageHead title="Keep half the fee." sub="For trading apps and bots. Your users trade from a vault you hold no keys to, and you earn on every sale they make." />}
        {route === '/proof' && <PageHead title="Check it yourself." sub="No wallet and no trust needed. This page asks X Layer, not us." />}
        {route === '/bounty' && <PageHead title="Test it. Get paid." sub="Use Sluice on two days, then tell us the truth about it. The five most useful reports get $5 each." />}
        {route === '/docs' && <PageHead title="Read the manual." sub="How to make a vault, connect a bot, and what each key can and cannot do." />}
        {((route === '/app' && !Console) || (route === '/rob' && !Rob) || (route === '/docs' && !Docs) || (route === '/partners' && !Partners) || (route === '/guide' && !Guide) || (route === '/proof' && !Proof) || (route === '/bounty' && !Bounty)) && <Waiting failed={load === 'failed'} />}
        {route === '/app' && Console && (
          <Console tab={tab} setTab={setTab} wallet={wallet} account={account}
            vault={vault} setVault={setVault} warmUnlocked={warmUnlocked} setWarmUnlocked={setWarmUnlocked}
            logs={logs} log={log} connect={onConnectClick} />
        )}
        {route === '/rob' && Rob && <Rob wallet={wallet} account={account} vault={vault} log={log} logs={logs} connect={onConnectClick} toCreate={() => { setTab('create'); go('/app'); }} />}
        {route === '/partners' && Partners && <Partners wallet={wallet} account={account} />}
        {route === '/guide' && Guide && <Guide />}
        {route === '/docs' && Docs && <Docs />}
        {route === '/bounty' && Bounty && <Bounty wallet={wallet} account={account} connect={onConnectClick} open={(t) => { setTab(t); go('/app'); }} />}
        {route === '/proof' && Proof && <Proof />}
        {route === '/lost' && <NotFoundPage />}
        <SiteFooter route={route} onHack={hack} />
      </div>
    </>
  );
}
