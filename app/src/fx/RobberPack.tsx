import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { FACES, cardFonts, drawBack, drawCard, robberPicture, type CardData } from './robberCard';
import { RANKS, cleanName, clock, earned, rankOf, saveRobber, type Robber } from '../robber';
import '../styles/robber.css';

/* The reward for robbing our vault: a sealed foil pack with the visitor's own card in it.
   After two Kites clips. The pack you drag along its top edge until the strip tears off, and the burst behind it:
   "Holo card pack you can tear open" by @Yassshhu. The foil that shifts under the pointer: "Holographic card with
   material presets" by @sucodeee. Ours has one card, chrome or lime, and no rainbow. */
export const LINK = 'https://sluicevault.com/rob', TAGS = '@sentinel_dapper @sluicevault';
const PICTURE = 'sluice-robber-card.png', SPRING = { stiffness: 260, damping: 26 };
const BITS = Array.from({ length: 26 }, (_, i) => { const a = i * 2.399, far = 130 + (i % 5) * 38; return { x: Math.cos(a) * far, y: Math.sin(a) * far * .9 - 60, r: (i % 2 ? 1 : -1) * (140 + i * 13), c: i % 3 }; });

export function RobberPack({ me, setMe, held, onMake }: { me: Robber; setMe: (f: (r: Robber) => Robber) => void; held: boolean; onMake?: () => void }) {
  const still = useReducedMotion() ?? false, rank = rankOf(me), ready = rank >= 0;
  const data: CardData = { name: me.name, face: me.face, rank, tries: me.tries, locks: me.locks, took: me.took, block: me.block, tx: me.tx };
  const [burst, setBurst] = useState(false), [note, setNote] = useState('');
  useEffect(() => { if (me.tries || me.name) saveRobber(me); }, [me]);
  useEffect(() => { setNote(''); }, [me.name, me.face, me.tries]);

  // the tear: 0 is sealed, 1 is open
  const tear = useMotionValue(0), from = useRef<number | null>(null), pack = useRef<HTMLDivElement>(null), done = useRef(false);
  const stripTurn = useTransform(tear, [0, 1], [0, 17]), stripUp = useTransform(tear, [0, 1], [0, -20]), light = useTransform(tear, [0, .25, 1], [0, .55, 1]), peek = useTransform(tear, [0, 1], [0, -26]);
  const open = () => { if (!ready || done.current) return; done.current = true; setBurst(!still); setMe((r) => ({ ...r, opened: true })); };
  const press = () => { if (!ready) return; if (still) return open(); animate(tear, 1, { duration: .42, ease: [.65, 0, .35, 1] }).then(open); };
  const down = (e: PointerEvent) => { if (ready && !still) { from.current = e.clientX; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } };
  const move = (e: PointerEvent) => { if (from.current !== null) tear.set(Math.min(1, Math.max(0, Math.abs(e.clientX - from.current) / (pack.current!.offsetWidth * .75)))); };
  const up = () => { if (from.current === null) return; from.current = null; if (tear.get() > .5 || tear.get() < .02) press(); else animate(tear, 0, { type: 'spring', ...SPRING }); };

  async function save(kind: 'post' | 'file') {
    const tries = `${me.tries} ${me.tries === 1 ? 'try' : 'tries'}`;
    const text = me.locks ? `I opened ${me.locks} of 3 locks on a real vault${me.took ? ` in ${clock(me.took)}` : ''}. ${tries}.` : 'I tried to rob a trading bot\'s vault with its own private key.';
    const say = `${text}${me.tx ? ' Then I did it for real, on chain.' : ''}\n\n${held ? 'The money is still in there. Get it out and you keep it. ' : ''}Your turn: ${LINK}\n\n${TAGS}`;
    try {
      const make = robberPicture(data), name = PICTURE;
      if (kind === 'post') { const went = await postOnX(make, say); if (went.how === 'opened') setNote(went.copied ? 'Your card is copied. Paste it into the post.' : 'Save the picture, then add it to the post.'); return; }
      const url = URL.createObjectURL(await make), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); setNote('Saved.');
    } catch (e: any) { if (e?.name !== 'AbortError') setNote('This browser could not make the picture. A screenshot of the card works too.'); }
  }

  const got = earned(me);
  return (
    <section className="rp" id="card" aria-label="Your robber's card">
      <div className="rp-stage">
        <AnimatePresence initial={false}>
          {me.opened && ready
            ? <motion.div key="card" className="rp-in" initial={still ? { opacity: 0 } : { opacity: 0, y: 70, scale: .72, rotateY: -170 }} animate={{ opacity: 1, y: 0, scale: 1, rotateY: 0 }} transition={still ? { duration: .2 } : { type: 'spring', stiffness: 90, damping: 14 }}><Card data={data} still={still} /></motion.div>
            : <motion.div key="pack" ref={pack} className={`rp-pack ${ready ? 'is-ready' : ''}`} exit={still ? { opacity: 0 } : { opacity: 0, y: 90, scale: .94 }} transition={{ duration: .32, ease: [.7, 0, .84, 0] }}
                onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                <motion.i className="rp-light" style={{ opacity: light }} />
                <motion.i className="rp-peek" style={{ y: peek }} />
                <motion.div className="rp-strip rp-foil" style={{ rotate: stripTurn, y: stripUp }} exit={still ? {} : { x: 190, y: -170, rotate: 110, opacity: 0, transition: { duration: .55, ease: [.16, 1, .3, 1] } }} />
                <div className="rp-body rp-foil">
                  <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 8H53a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H36a6 6 0 0 0-6 6a2 2 0 0 1-2 2H20a11 11 0 0 1 0-22z" /><path d="M44 56H11a2 2 0 0 1-2-2V44a2 2 0 0 1 2-2H28a6 6 0 0 0 6-6a2 2 0 0 1 2-2H44a11 11 0 0 1 0 22z" /></svg>
                  <b>Robber's card</b><span>One inside</span><i className="rp-shine" />
                </div>
              </motion.div>}
        </AnimatePresence>
        {burst && <div className="rp-burst" aria-hidden="true">
          <motion.i className="rp-ring" initial={{ scale: .3, opacity: .9 }} animate={{ scale: 2.1, opacity: 0 }} transition={{ duration: .7, ease: [.16, 1, .3, 1] }} />
          {BITS.map((b, i) => <motion.i key={i} className={`rp-bit c${b.c}`} initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }} animate={{ x: b.x, y: [0, b.y, b.y + 240], opacity: [1, 1, 0], rotate: b.r }} transition={{ duration: 1.35, ease: [.16, 1, .3, 1], times: [0, .45, 1] }} onAnimationComplete={i ? undefined : () => setBurst(false)} />)}
        </div>}
      </div>
      <div className="rp-side">
        <h4>{!ready ? 'There is a card in here for you' : me.opened ? 'Your robber\'s card' : 'You earned it. Tear it open'}</h4>
        <p>{!ready ? 'Open the first lock and the pack is yours. It is free, and your X name goes on the card.' : me.opened ? rank === 3 ? 'That is the top rank. Put your X name on it and show people.' : 'Put your X name on it and show people. Every lock you open raises the rank.' : 'Drag along the top of the pack, or press the button.'}</p>
        {ready && !me.opened && <button className="primary" onClick={press}>Tear it open</button>}
        {ready && me.opened && <>
          <div className="rp-name">
            <XName me={me} setMe={setMe} />
            <button type="button" onClick={() => setMe((r) => ({ ...r, face: (r.face + 1) % FACES }))}>Change the face</button>
          </div>
          <div className="rp-do"><button className="primary" onClick={() => save('post')}>Post it on X</button><button onClick={() => save('file')}>Save the picture</button></div>
          <p className="rp-note" role="status">{note}</p>
          {onMake && <p className="rp-own">Want this vault behind your own bot? <button type="button" className="linkbtn" onClick={onMake}>Make one</button></p>}
        </>}
        <ol className="rp-ranks">{RANKS.map((r, i) => <li key={r.name} className={got[i] ? 'is-got' : ''}><i aria-hidden="true">{got[i] && <svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" pathLength={1} /></svg>}</i><div><b>{r.name}</b><span>{r.how}</span></div>{got[i] && <em className="vh">Done</em>}</li>)}</ol>
      </div>
    </section>
  );
}
/* Asked before the first lock too, so the card has a name by the time it is earned. It stays in this browser until they post it. */
export const XName = ({ me, setMe }: { me: Robber; setMe: (f: (r: Robber) => Robber) => void }) => (
  <label>Your X name<input value={me.name} placeholder="@you" spellCheck={false} autoComplete="off" autoCapitalize="none" onChange={(e) => { const name = cleanName(e.target.value); setMe((r) => ({ ...r, name })); }} /></label>
);
/* What a robber can earn, shown before the first try, with their own name on it as they type. */
export function CardTease({ name }: { name: string }) {
  const a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let on = true; const base = { name: name || '@you', tries: 19, locks: 3, took: 252_000, block: '', sample: true };
    cardFonts().then(() => { if (!on || !a.current || !b.current) return; drawCard(a.current, { ...base, face: 2, rank: 2, tx: '' }); drawCard(b.current, { ...base, face: 3, rank: 3, tx: '0x' }); });
    return () => { on = false; }; }, [name]);
  return <div className="rp-tease"><div aria-hidden="true"><canvas ref={a} width={900} height={1260} /><canvas ref={b} width={900} height={1260} /></div><p>Open a lock and this card is yours, to post on X. Rob it on chain and it turns green.</p></div>;
}
/** Hands the card and the words to X. A phone shares both at once. A post link cannot carry a picture, so elsewhere the picture
    goes on the clipboard and the person pastes it in. */
export async function postOnX(picture: Promise<Blob>, say: string, leaving?: () => void): Promise<{ how: 'shared' | 'cancelled' } | { how: 'opened'; copied: boolean; url: string }> {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare) {
    const file = new File([await picture], PICTURE, { type: 'image/png' });
    if (navigator.canShare({ files: [file] })) try { await navigator.share({ files: [file], text: say }); return { how: 'shared' }; } catch (e: any) { if (e?.name === 'AbortError') return { how: 'cancelled' }; }   // this phone will not share: use the link
  }
  const copied = await (async () => navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]))().then(() => true, () => false), url = `https://x.com/intent/post?text=${encodeURIComponent(say)}`;
  leaving?.(); window.open(url, '_blank', 'noopener,noreferrer'); return { how: 'opened', copied, url };
}

export function Card({ data, still }: { data: CardData; still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), back = useRef<HTMLCanvasElement>(null), [ready, setReady] = useState(false);
  useEffect(() => { cardFonts().then(() => setReady(true)); }, []);
  useLayoutEffect(() => { if (canvas.current) drawCard(canvas.current, data); }, [data.name, data.face, data.rank, data.tries, data.locks, data.took, data.block, data.tx, ready]);
  useLayoutEffect(() => { if (back.current) drawBack(back.current, data.rank === 3); }, [data.rank]);
  const x = useMotionValue(0), y = useMotionValue(0), sx = useSpring(x, SPRING), sy = useSpring(y, SPRING), spin = useMotionValue(0);
  const rotateY = useTransform([sx, spin], ([a, s]: number[]) => a * 22 + s), rotateX = useTransform(sy, (v) => v * -16), foil = useTransform(sx, (v) => `${v * 46}%`), glare = useTransform(sy, (v) => `${v * 40}%`);
  // a new rank turns the card once
  const was = useRef(data.rank);
  useEffect(() => { if (data.rank > was.current && !still) { spin.jump(-360); animate(spin, 0, { type: 'spring', stiffness: 60, damping: 13 }); } was.current = data.rank; }, [data.rank, still, spin]);
  const move = (e: PointerEvent<HTMLDivElement>) => { if (still) return; const r = e.currentTarget.getBoundingClientRect(); x.set((e.clientX - r.left) / r.width - .5); y.set((e.clientY - r.top) / r.height - .5); };
  const leave = () => { x.set(0); y.set(0); };
  return (
    <div className="rp-hold" onPointerMove={move} onPointerLeave={leave}>
      <motion.div className="rp-turn" style={{ rotateX, rotateY }}>
      <canvas ref={back} className="rp-back" width={900} height={1260} aria-hidden="true" />
      <div className="rp-card">
        <canvas ref={canvas} width={900} height={1260} role="img" aria-label={`Robber's card. ${data.name || 'Name unknown'}. ${data.rank < 0 ? 'New robber' : RANKS[data.rank].name}. ${data.locks} of 3 locks, ${data.tries} ${data.tries === 1 ? 'try' : 'tries'}, 0 OKB.`} />
        <motion.i className="rp-sheen" style={{ x: foil, y: glare }} />
      </div>
      </motion.div>
    </div>
  );
}
