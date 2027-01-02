import { useEffect, useRef, useState } from 'react';
import type { Address } from 'viem';
import type { WalletOption } from './chain';
import { explorerAddr } from './links';
import { ChromeObject } from './hero';
import { RollBtn } from './motion';
import { ARENA, BOUNTY_SHOWN, FACTORY_SCAN, ML_DSA, POLICY, SLH_DSA, type Route } from './site';
import { LensList } from './fx/LensList';
import { OpenInWallet } from './fx/CopyLink';
import { Mark } from './logo';
import { Model } from './three/Model';
import { toggleTheme, useTheme } from './theme';
import { VT } from './fx/route';
import './styles/shell.css';

/* The parts every page shares: top nav, footer, the inner-page header and the
   wallet picker. */

export function SiteNav({ account, onConnect, route }: { account: Address | null; onConnect: () => void; route: Route }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hl, setHl] = useState({ x: 0, w: 0, on: false });
  const [menu, setMenu] = useState(false);
  const [bar, setBar] = useState<'top' | 'glass' | 'away'>('top');
  useEffect(() => {
    let was = scrollY;
    const on = () => {
      const y = scrollY, by = y - was;
      if (y < 40) setBar('top');
      else if (by > 6) setBar('away');
      else if (by < -6) setBar('glass');
      if (Math.abs(by) > 6 || y < 40) was = y;
    };
    on(); addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, [route]);
  useEffect(() => {
    if (!menu) return;
    const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.nav')) setMenu(false); };
    addEventListener('keydown', off); addEventListener('pointerdown', off);
    return () => { removeEventListener('keydown', off); removeEventListener('pointerdown', off); };
  }, [menu]);
  useEffect(() => setMenu(false), [route]);   // the back button closes it too
  const moveTo = (el: HTMLElement | null) => {
    const wrap = wrapRef.current;
    if (!el || !wrap) return;
    const p = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setHl({ x: r.left - p.left, w: r.width, on: true });
  };
  const toActive = () => moveTo(wrapRef.current?.querySelector<HTMLElement>('.cur') ?? null);
  useEffect(() => {
    const t = setTimeout(toActive, 30);
    document.fonts?.ready.then(toActive);
    window.addEventListener('resize', toActive);
    return () => { clearTimeout(t); window.removeEventListener('resize', toActive); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  const item = (to: Route, label: string) => (
    <a className={route === to ? 'cur' : ''} href={`#${to}`} aria-current={route === to ? 'page' : undefined}
       onMouseEnter={(e) => moveTo(e.currentTarget)}>{label}</a>
  );
  return (
    <nav className={`nav is-${menu && bar === 'away' ? 'glass' : bar} ${VT.nav}`} aria-label="Site">
      <a className="brand" href="#/" aria-label="Sluice, home"><Mark /><span className="mark">SLUICE</span></a>
      <div className="navlinks" ref={wrapRef} onMouseLeave={toActive}>
        <span className="navhl" style={{ transform: `translateX(${hl.x}px)`, width: hl.w, opacity: hl.on ? 1 : 0 }} aria-hidden="true" />
        {item('/', 'Home')}
        {item('/rob', 'Rob')}
        {item('/guide', 'How to use')}
        {item('/app', 'Launch')}
        {BOUNTY_SHOWN && item('/bounty', 'Bounty')}
        {item('/partners', 'Partners')}
        {item('/docs', 'Docs')}
        {item('/proof', 'Proof')}
      </div>
      <div className="navright">
        <ThemeSwitch />
        <button type="button" className="navmenu" aria-expanded={menu} aria-controls="nav-sheet" aria-label={menu ? 'Close the menu' : 'Open the menu'} onClick={() => setMenu(!menu)}><i /><i /></button>
        {account
          ? <a className="pill" href={explorerAddr(account)} target="_blank" rel="noreferrer"><span>0x<span className="wide">{account.slice(2, 6)}</span>…{account.slice(-4)}</span></a>
          : <RollBtn variant="primary" className="pill connect" onClick={onConnect}>Connect<span className="wide">&nbsp;wallet</span></RollBtn>}
      </div>
      <div className={`navsheet ${menu ? 'is-open' : ''}`} id="nav-sheet" inert={!menu}>
        {([['/', 'Home'], ['/rob', 'Rob'], ['/guide', 'How to use'], ['/app', 'Launch'], ...(BOUNTY_SHOWN ? [['/bounty', 'Bounty']] as const : []), ['/partners', 'Partners'], ['/docs', 'Docs'], ['/proof', 'Proof']] as const).map(([to, label]) => (
          <a key={to} href={`#${to}`} aria-current={route === to ? 'page' : undefined} onClick={() => setMenu(false)}>{label}</a>
        ))}
      </div>
    </nav>
  );
}

/* The way out: the mark in metal, and every place worth going to. */
export function SiteFooter({ route, onHack }: { route: Route; onHack: () => void }) {
  return (
    <footer className="foot">
      <div className="foot-top">
        <a className="foot-brand" href="#/" aria-label="Sluice, home">
          <Model kind="logo" within=".foot-brand" />
          <span><b>SLUICE</b><small>A vault for people who let bots trade.</small></span>
        </a>
        <div className="foot-cols">
          <LensList title="Site" links={[
            { label: 'Home', href: '#/', current: route === '/' },
            { label: 'How to use', href: '#/guide', current: route === '/guide' },
            { label: 'Launch', href: '#/app', current: route === '/app' },
            ...(BOUNTY_SHOWN ? [{ label: 'Tester bounty', href: '#/bounty', current: route === '/bounty' }] : []),
            { label: 'Partners', href: '#/partners', current: route === '/partners' },
            { label: 'Docs', href: '#/docs', current: route === '/docs' },
            { label: 'Proof', href: '#/proof', current: route === '/proof' },
            { label: ARENA ? 'Rob our vault' : 'Rob your vault', href: '#/rob', current: route === '/rob', onClick: onHack },
          ]} />
          <LensList title="Contracts" links={[
            { label: 'Vault factory', href: FACTORY_SCAN, out: true },
            { label: 'Session policy', href: explorerAddr(POLICY), out: true },
            ...(ARENA ? [{ label: 'Public vault', href: explorerAddr(ARENA.vault), out: true }] : []),
          ]} />
          <LensList title="Signature checks" links={[
            { label: 'ML-DSA-65', href: explorerAddr(ML_DSA), out: true },
            { label: 'SLH-DSA', href: explorerAddr(SLH_DSA), out: true },
          ]} />
          <LensList title="Talk to us" links={[
            { label: '@sluicevault', href: 'https://x.com/sluicevault', out: true },
            { label: 'GitHub', href: 'https://github.com/0xdopewilly/sluice', out: true },
            { label: 'Email', href: 'mailto:hello@sluicevault.com' },
          ]} />
        </div>
      </div>
      <p className="foot-note"><span>Live on X Layer mainnet, chain 196.</span><span>© 2026 Sluice</span></p>
    </footer>
  );
}

export function PageHead({ title, sub }: { title: string; sub: string }) {
  return (
    <header className="pagehead">
      <div className="pagehead-art"><ChromeObject cx={0.5} cy={0.5} scale={0.8} mask={false} /></div>
      <div className="pagehead-body">
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
    </header>
  );
}

/* The picker grows out of the button that opened it and goes back into it,
   faster than it came. After the Kites clip "Inline dialog that opens in
   place" by @guerriero_se. */
export function WalletModal({ wallets, here, onPick, onClose }: { wallets: WalletOption[]; here: string; onPick: (provider: unknown) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const d = ref.current!, from = document.querySelector('.connect')?.getBoundingClientRect();
    if (!d.open) d.showModal();
    if (from) {
      const to = d.getBoundingClientRect();
      d.style.setProperty('--dx', `${from.left + from.width / 2 - to.left - to.width / 2}px`);
      d.style.setProperty('--dy', `${from.top + from.height / 2 - to.top - to.height / 2}px`);
    }
  }, []);
  const leave = () => { setLeaving(true); setTimeout(onClose, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 170); };
  return (
    <dialog ref={ref} className={`wallets ${leaving ? 'is-leaving' : ''}`} aria-labelledby="wallets-title"
      onCancel={(e) => { e.preventDefault(); leave(); }} onClick={(e) => { if (e.target === e.currentTarget) leave(); }}>
      <div className="wallets-in">
        <h2 id="wallets-title">{wallets.length ? 'Choose a wallet' : 'Open your wallet app'}</h2>
        {!wallets.length && <><p>This browser has no wallet in it. Pick yours and this page opens inside it. Make your vault there, because what you do here does not move with you.</p><OpenInWallet to={here} /></>}
        {wallets.length > 0 && <><ul>
          {wallets.map((w) => (
            <li key={w.kind}><button type="button" onClick={() => onPick(w.provider)}>
              {w.icon ? <img src={w.icon} alt="" width={32} height={32} /> : <i aria-hidden="true">{w.label.slice(0, 1)}</i>}
              <span>{w.label}</span>
            </button></li>
          ))}
        </ul>
        <p>If a transaction hangs in OKX Wallet, try MetaMask or Rabby. They send straight to X Layer, and OKX goes through okx.com, which some countries block.</p></>}
        <button type="button" className="wallets-x" onClick={leave}>Close</button>
      </div>
    </dialog>
  );
}

/* Light and dark. The moon is the sun with a bite out of it: switching slides the
   bite away and lets the rays out, and the new theme opens as a circle from here. */
export function ThemeSwitch() {
  const theme = useTheme();
  return (
    <button type="button" className="themesw" role="switch" aria-checked={theme === 'light'} aria-label="Light theme"
      title={theme === 'light' ? 'Switch to dark' : 'Switch to light'}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); toggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <mask id="themesw-mask">
          <rect width="24" height="24" fill="white" />
          <circle className="themesw-bite" cx="16.5" cy="8.5" r="5.6" fill="black" />
        </mask>
        <circle className="themesw-orb" cx="12" cy="12" r="5.4" fill="currentColor" mask="url(#themesw-mask)" />
        <g className="themesw-rays" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7" />
        </g>
      </svg>
    </button>
  );
}
