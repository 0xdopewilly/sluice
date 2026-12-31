import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { formatEther } from 'viem';
import { pub, vaultAbi } from '../chain';
import { ARENA, prizeWorth } from '../site';
import { RoundClock, useRound } from '../console/RoundClock';
import { saveRobber, type Robber } from '../robber';
import { seen } from '../count';
import { FACES, robberPicture, type CardData } from './robberCard';
import { Card, LINK, TAGS, XName, postOnX } from './RobberPack';

/* The way in. A robber says who they are, sees their name on the card, and tells X about it. When they come back from X the
   game opens by itself. Nobody checks the post, and anyone can walk past this. The name stays in the browser. */
export function RobberDoor({ me, setMe, onIn }: { me: Robber; setMe: (f: (r: Robber) => Robber) => void; onIn: () => void }) {
  const still = useReducedMotion() ?? false, round = useRound().on, [cold, setCold] = useState<bigint | null>(null);
  const [sent, setSent] = useState<{ copied: boolean; url: string } | null>(null), [busy, setBusy] = useState(false), [note, setNote] = useState('');
  useEffect(() => { let on = true; if (ARENA) pub.readContract({ address: ARENA.vault, abi: vaultAbi, functionName: 'coldBalance' }).then((v) => on && setCold(v as bigint), () => {}); return () => { on = false; }; }, []);
  const full = round ? prizeWorth(cold === null ? 0.28 : Number(formatEther(cold))) : '', sum = full ? `${full} of real OKB` : 'Real OKB';
  const data: CardData = { name: me.name, face: me.face, rank: -1, tries: 0, locks: 0, took: 0, block: '', tx: '', stake: full ? `${full} IS IN IT.` : 'REAL OKB IS IN IT.' };
  const say = `I'm about to try to rob a trading bot.\n\nIts private key is right there on the site, with ${full ? sum : 'real OKB'} behind it. Whoever gets it out keeps it.\n\nBeat me to it: ${LINK}\n\n${TAGS}`;
  useEffect(() => { if (me.name) saveRobber(me); setNote(''); }, [me]);

  // Browsers only open X right after a click, so the picture is drawn before anyone presses.
  const picture = useRef<{ of: string; blob: Promise<Blob> } | null>(null), of = `${me.name}|${me.face}|${data.stake}`;
  const draw = () => { if (picture.current?.of !== of) { const blob = robberPicture(data); blob.catch(() => { picture.current = null; }); picture.current = { of, blob }; } return picture.current!.blob; };
  useEffect(() => { if (!me.name) return; const t = setTimeout(draw, 350); return () => clearTimeout(t); }, [of]);

  const come = useRef(onIn); come.current = onIn;
  const box = useRef<HTMLDivElement>(null);
  async function post() {
    if (!me.name) { setNote('Type your X name first. It goes on the card.'); box.current?.querySelector('input')?.focus(); return; }
    setBusy(true); seen('/rob/post-pressed');
    try {
      const went = await postOnX(draw(), say, () => saveRobber({ ...me, in: true }));   // some phones open X in this same tab: on the way back they are in
      if (went.how === 'shared') return come.current();
      if (went.how === 'opened') setSent({ copied: went.copied, url: went.url });
    } catch { setNote('That did not open. Try again, or start without posting.'); } finally { setBusy(false); }
  }
  // They left for X. The next time this page is in front of them, the game starts.
  useEffect(() => {
    if (!sent) return;
    let away = !document.hasFocus(), hid = document.hidden;
    const left = () => { away = true; }, back = () => { if (away) come.current(); };
    const seen = () => { if (document.hidden) hid = true; else if (hid) come.current(); };   // phones do not always say focus
    addEventListener('blur', left); addEventListener('focus', back); document.addEventListener('visibilitychange', seen);
    return () => { removeEventListener('blur', left); removeEventListener('focus', back); document.removeEventListener('visibilitychange', seen); };
  }, [sent]);

  return (
    <section className="rd" aria-label="Before you start">
      <div className="rd-card"><Card data={data} still={still} /></div>
      <div className="rd-side" ref={box}>
        <h2>Who is robbing us?</h2>
        <p><b>{sum} is in this vault.</b> Open three locks, then get the money out. The first one to do it keeps it.</p>
        <RoundClock />
        {!sent ? <>
          <XName me={me} setMe={setMe} />
          <div className="rd-do"><button className="primary" onClick={post} disabled={busy}>{busy ? 'Opening X' : 'Post on X'}</button><button type="button" onClick={() => setMe((r) => ({ ...r, face: (r.face + 1) % FACES }))}>Change the face</button></div>
          <p className="rd-note" role="status">{note || 'Tell people you are going in. The game starts when you come back.'}</p>
        </> : <>
          <p className="rd-note" role="status">{sent.copied ? <><b>Your card is copied.</b> Paste it into the post.</> : 'Post it, then come back here.'} The game starts when you come back.</p>
          <div className="rd-do"><button className="primary" onClick={() => come.current()}>I am back. Start the game</button><a href={sent.url} target="_blank" rel="noreferrer">X did not open?</a></div>
        </>}
        <button type="button" className="linkbtn rd-skip" onClick={() => come.current()}>Start without posting</button>
      </div>
    </section>
  );
}
