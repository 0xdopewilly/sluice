import { useEffect, useId, useMemo, useState } from 'react';
import type { JSX, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import {
  AnimatePresence, animate, motion,
  useMotionValue, useReducedMotion, useSpring, useTransform,
} from 'motion/react';
import './RecoveryTicket.css';

/* RecoveryTicket: the Quantum Recovery Card as the one physical object in Sluice.

   Two Kites ideas, re-dressed for the house rule (chrome and ink mean sealed
   and still; green only for what is live or confirmed):
   1. "Cinema ticket checkout that prints your ticket" by @emaike_. The ticket
      waits as an empty silhouette, then feeds out of a slot, overshoots a
      little, wobbles like paper and settles. Stub, notches, perforation.
   2. "Holographic Halloween ticket with animated scenes" by @shirotatakajo.
      A wide foil ticket with a scalloped stamp window, vertical type, a
      barcode stub, and foil bands that slide as the card tilts to the pointer.
      Our foil is silver chrome with lime, teal and emerald bands. No rainbow.

   The card never moves on its own. It answers the print, the pointer and the
   verify stamp, and nothing else. Only transform and opacity animate. */

export type RecoveryTicketProps = {
  /** false: the slot waits. true: the card feeds out of the slot. */
  printed: boolean;
  /** data URL of the QR image. It is not drawn once the seed is wiped. */
  qr?: string;
  /** SLH-DSA root public key, hex. */
  rootPk: string;
  /** cold seed, hex. undefined once wiped from the browser. */
  seed?: string;
  /** true once the saved card was re-uploaded and matched. Stamps the card. */
  verified?: boolean;
  /** action row under the card: download, re-upload. */
  children?: ReactNode;
  /** Keep the landing area reserved before the card prints, so the page does
      not jump when it does. Default true. false shows the slot alone. */
  tray?: boolean;
  className?: string;
  /** What this card is called, such as Copper Falcon. Made from its public key. */
  name?: string;
};

type Phase = 'idle' | 'feeding' | 'out' | 'retracting';

const SMOOTH = { stiffness: 300, damping: 30 };
const SNAPPY = { type: 'spring', stiffness: 500, damping: 32 } as const;
/* The feed: a soft spring that overshoots the rest line by a few pixels. */
const FEED = { type: 'spring', stiffness: 70, damping: 12.5 } as const;
const EASE_IN = [0.7, 0, 0.84, 0] as const;
const EASE_MOVE = [0.65, 0, 0.35, 1] as const;
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const stripHex = (v: string) => v.trim().replace(/^0x/i, '');
const chunk = (v: string, n: number) => v.match(new RegExp(`.{1,${n}}`, 'g')) ?? [];

/* A barcode that belongs to this key: every hex digit of the root public key
   sets one bar and the gap after it. */
function barcode(hex: string) {
  const src = (hex.replace(/[^0-9a-f]/gi, '') || '0').slice(0, 30);
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  const put = (w: number, gap: number) => { bars.push({ x, w }); x += w + gap; };
  put(1, 1); put(1, 2);
  for (const ch of src) {
    const n = parseInt(ch, 16);
    put(1 + (n % 3), 1 + ((n >> 2) % 2));
  }
  put(1, 1); put(1, 0);
  return { bars, width: x };
}

function Hex({ groups, clamp }: { groups: string[]; clamp: 'seed' | 'key' }) {
  /* Inline spans with <wbr> between them: the line only breaks between groups,
     and a copy gives the hex back with no spaces in it. */
  return (
    <span className={`fx-recoveryticket-hex fx-recoveryticket-hex-${clamp}`}>
      {groups.map((g, i) => <span key={i}>{g}<wbr /></span>)}
    </span>
  );
}

export function RecoveryTicket({
  printed, qr, rootPk, seed, verified = false, children, tray = true, className, name,
}: RecoveryTicketProps): JSX.Element {
  const reduced = useReducedMotion() ?? false;
  const titleId = useId();

  /* Phase follows the printed prop. feeds and stamps count fresh events, so the
     one-shot flourishes never play for a card that was already out at mount. */
  const [wasPrinted, setWasPrinted] = useState(printed);
  const [phase, setPhase] = useState<Phase>(printed ? 'out' : 'idle');
  const [feeds, setFeeds] = useState(0);
  if (wasPrinted !== printed) {
    setWasPrinted(printed);
    setPhase(printed ? 'feeding' : 'retracting');
    if (printed) setFeeds(feeds + 1);
  }
  const [wasVerified, setWasVerified] = useState(verified);
  const [stamps, setStamps] = useState(0);
  if (wasVerified !== verified) {
    setWasVerified(verified);
    if (verified) setStamps(stamps + 1);
  }

  /* Pointer tilt. px and py run from -0.5 to 0.5 across the card. */
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const lit = useMotionValue(0);
  const sx = useSpring(px, SMOOTH);
  const sy = useSpring(py, SMOOTH);
  const glow = useSpring(lit, SMOOTH);
  const press = useMotionValue(1);
  const wobble = useMotionValue(0);
  const glint = useMotionValue(0);
  const rowO = useMotionValue(1);
  const rowY = useMotionValue(0);

  const rotateY = useTransform(sx, (v) => v * 16);
  const rotateX = useTransform(sy, (v) => v * -11);
  const scale = useTransform([glow, press], ([g, p]: number[]) => (1 + g * 0.012) * p);
  const foilX = useTransform(sx, (v) => `${v * -36}%`);
  const streakX = useTransform(sx, (v) => `${v * 40}%`);
  const glareX = useTransform(sx, (v) => `${v * 166}%`);
  const glareY = useTransform(sy, (v) => `${v * 62}%`);
  const glintX = useTransform(glint, [0, 1], ['-170%', '500%']);
  const glintO = useTransform(glint, [0, 0.12, 0.8, 1], [0, 1, 1, 0]);

  /* The paper wobble, the one glint that crosses the foil as the card lands,
     and the action row rising in once the card is out. */
  useEffect(() => {
    if (feeds === 0 || reduced) return;
    /* jump, not set: a set would hand the springs a huge starting velocity */
    wobble.jump(6);
    glint.jump(0);
    rowO.jump(0);
    rowY.jump(8);
    const runs = [
      animate(wobble, 0, { type: 'spring', stiffness: 90, damping: 8, velocity: 0, delay: 0.1 }),
      animate(glint, 1, { duration: 0.95, ease: EASE_MOVE, delay: 0.42 }),
      animate(rowO, 1, { duration: 0.32, ease: EASE_OUT, delay: 0.5 }),
      animate(rowY, 0, { duration: 0.32, ease: EASE_OUT, delay: 0.5 }),
    ];
    return () => {
      runs.forEach((r) => r.stop());
      wobble.jump(0); glint.jump(0); rowO.jump(1); rowY.jump(0);
    };
  }, [feeds, reduced, wobble, glint, rowO, rowY]);

  /* The stamp lands and the card gives a little under it. */
  useEffect(() => {
    if (stamps === 0 || reduced) return;
    const a = animate(press, [1, 0.98, 1], { duration: 0.36, times: [0, 0.3, 1], ease: 'easeOut', delay: 0.09 });
    return () => { a.stop(); press.jump(1); };
  }, [stamps, reduced, press]);

  const rest = () => { px.set(0); py.set(0); lit.set(0); };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (reduced) { lit.set(1); return; }
    /* While a button is held the card lies flat, so the hex is easy to select. */
    if (e.buttons !== 0) { px.set(0); py.set(0); return; }
    const r = e.currentTarget.getBoundingClientRect();
    px.set(Math.min(0.5, Math.max(-0.5, (e.clientX - r.left) / r.width - 0.5)));
    py.set(Math.min(0.5, Math.max(-0.5, (e.clientY - r.top) / r.height - 0.5)));
    lit.set(1);
  };

  const pk = stripHex(rootPk);
  const seedHex = seed === undefined ? undefined : stripHex(seed);
  const pkGroups = useMemo(() => {
    const g = chunk(pk, 4);
    if (g.length) g[0] = `0x${g[0]}`;
    return g;
  }, [pk]);
  const seedGroups = useMemo(() => (seedHex ? chunk(seedHex, 4) : []), [seedHex]);
  const code = useMemo(() => barcode(pk), [pk]);
  const serial = pk.length >= 8 ? `${pk.slice(0, 4)} ${pk.slice(-4)}`.toUpperCase() : 'PENDING';
  const wiped = seedHex === undefined;
  /* The QR holds the seed, so a wiped card must not keep showing it. */
  const showQr = !!qr && !wiped;
  /* The seed stays covered until somebody asks for it, so a screenshot of this page gives nothing away. */
  const [open, setOpen] = useState(false), covered = !wiped && !open;

  const status = phase === 'feeding' ? 'Printing'
    : phase === 'out' ? (verified ? 'Verified' : 'Issued')
    : 'Waiting for keys';
  const collapsed = !tray && phase === 'idle';

  const feed = reduced
    ? {
        in: { opacity: 0, y: '0%', transition: { duration: 0.14 } },
        out: { opacity: 1, y: '0%', transition: { duration: 0.22 } },
      }
    : {
        in: { opacity: 1, y: '-115%', transition: { duration: 0.26, ease: EASE_IN } },
        out: { opacity: 1, y: '0%', transition: FEED },
      };

  return (
    <div
      className={`fx-recoveryticket${className ? ` ${className}` : ''}`}
      data-phase={phase}
      data-verified={verified ? '' : undefined}
      role="group"
      aria-labelledby={titleId}
    >
      <div className="fx-recoveryticket-rig">
        <div className="fx-recoveryticket-printer">
          <span className="fx-recoveryticket-led" aria-hidden="true" />
          <span className="fx-recoveryticket-name" id={titleId}>Recovery Card</span>
          <span className="fx-recoveryticket-kind">SLH-DSA cold key</span>
          <span className="fx-recoveryticket-status" role="status">{status}</span>
          <span className="fx-recoveryticket-slit" aria-hidden="true" />
        </div>

        <div className="fx-recoveryticket-bay" data-collapsed={collapsed ? '' : undefined}>
          {tray && (
            <div className="fx-recoveryticket-tray fx-recoveryticket-shape" aria-hidden={printed}>
              <span className="fx-recoveryticket-tray-title">The card prints here</span>
              <span className="fx-recoveryticket-tray-sub">Make your keys and it comes out here. Only this card opens your savings.</span>
            </div>
          )}

          <motion.div
            className="fx-recoveryticket-card"
            variants={feed}
            initial={false}
            animate={printed ? 'out' : 'in'}
            onAnimationComplete={(def) => {
              if (def === 'out') setPhase((p) => (p === 'feeding' ? 'out' : p));
              if (def === 'in') setPhase((p) => (p === 'retracting' ? 'idle' : p));
            }}
            style={{ rotateX: wobble, transformPerspective: 1600, originX: 0.5, originY: 0 }}
            onPointerMove={onMove}
            onPointerLeave={rest}
            onPointerCancel={rest}
            inert={!printed}
            aria-hidden={!printed}
          >
            <motion.div
              className="fx-recoveryticket-tilt"
              style={{ rotateX, rotateY, scale, transformPerspective: 1100 }}
            >
              <span className="fx-recoveryticket-shadow" aria-hidden="true" />
              <span className="fx-recoveryticket-edge fx-recoveryticket-shape" aria-hidden="true" />

              <div className="fx-recoveryticket-face fx-recoveryticket-shape">
                <motion.span className="fx-recoveryticket-foil" style={{ x: foilX }} aria-hidden="true" />
                <motion.span className="fx-recoveryticket-streak" style={{ x: streakX }} aria-hidden="true" />
                <span className="fx-recoveryticket-grain" aria-hidden="true" />
                <motion.span className="fx-recoveryticket-glare" style={{ x: glareX, y: glareY, opacity: glow }} aria-hidden="true" />
                <motion.span className="fx-recoveryticket-glint" style={{ x: glintX, opacity: glintO, skewX: -16 }} aria-hidden="true" />

                <div className="fx-recoveryticket-qr">
                  <span className="fx-recoveryticket-micro">Cold seed QR</span>
                  <div className="fx-recoveryticket-stamp">
                    {showQr && covered ? (
                      <button type="button" className="fx-recoveryticket-cover" onClick={() => setOpen(true)}>Show the secret code</button>
                    ) : showQr ? (
                      <img src={qr} alt="QR code of the cold seed and the root public key" draggable={false} />
                    ) : (
                      <span className="fx-recoveryticket-void">{wiped ? 'QR wiped' : 'QR pending'}</span>
                    )}
                  </div>
                  {showQr && open
                    ? <button type="button" className="fx-recoveryticket-cover is-small" onClick={() => setOpen(false)}>Cover it again</button>
                    : <span className="fx-recoveryticket-micro">{covered && showQr ? 'Covered for you' : 'Print or save'}</span>}
                </div>

                <div className="fx-recoveryticket-spine">
                  <span className="fx-recoveryticket-mark-plus" aria-hidden="true" />
                  <span className="fx-recoveryticket-vert">Keep offline</span>
                  <span className="fx-recoveryticket-vert-sub fx-recoveryticket-micro">SLH-DSA-SHA2-128s</span>
                  <span className="fx-recoveryticket-mark-frame" aria-hidden="true" />
                </div>

                <div className="fx-recoveryticket-body">
                  <div className="fx-recoveryticket-kicker fx-recoveryticket-micro">
                    <span>Sluice</span>
                    <span>X Layer 196</span>
                  </div>
                  <div className="fx-recoveryticket-title">{name || 'Quantum Recovery Card'}</div>
                  <div className="fx-recoveryticket-lede">{name ? 'Quantum Recovery Card. Only this one opens the savings of its vault.' : 'Only this card opens the cold chamber.'}</div>

                  <div className={`fx-recoveryticket-field${wiped ? ' is-wiped' : ''}`}>
                    <div className="fx-recoveryticket-field-head fx-recoveryticket-micro">
                      <span>Cold seed</span>
                      <span>{wiped ? 'Not held here' : `${Math.floor((seedHex?.length ?? 0) / 2)} bytes`}</span>
                    </div>
                    {wiped ? (
                      <div className="fx-recoveryticket-wiped">
                        <strong>Wiped from this browser</strong>
                        <span>It lives only on the card you saved.</span>
                      </div>
                    ) : (
                      <Hex groups={covered ? seedGroups.map(() => '••••') : seedGroups} clamp="seed" />
                    )}
                  </div>

                  <div className="fx-recoveryticket-field">
                    <div className="fx-recoveryticket-field-head fx-recoveryticket-micro">
                      <span>Root public key</span>
                      <span>SLH-DSA</span>
                    </div>
                    {pkGroups.length ? <Hex groups={pkGroups} clamp="key" /> : <span className="fx-recoveryticket-hex">Pending</span>}
                  </div>
                </div>

                <div className="fx-recoveryticket-stub">
                  <div className="fx-recoveryticket-id">
                    <div className="fx-recoveryticket-brand">Sluice</div>
                    <div className="fx-recoveryticket-micro">Cold chamber</div>
                    <div className="fx-recoveryticket-num" aria-hidden="true">03</div>
                    <div className="fx-recoveryticket-micro">Key 3 of 3</div>
                  </div>
                  <div className="fx-recoveryticket-code">
                    <svg viewBox={`0 0 ${code.width} 10`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
                      {code.bars.map((b) => <rect key={b.x} x={b.x} y="0" width={b.w} height="10" />)}
                    </svg>
                    <div className="fx-recoveryticket-micro">No. {serial}</div>
                  </div>
                  <div className="fx-recoveryticket-box">
                    {!verified && <span className="fx-recoveryticket-micro">Not verified</span>}
                    <AnimatePresence initial={false}>
                      {verified && (
                        <motion.div
                          key="seal"
                          className={`fx-recoveryticket-seal${stamps > 0 ? ' is-fresh' : ''}`}
                          initial={reduced ? { opacity: 0, scale: 1, rotate: -7 } : { opacity: 0, scale: 1.7, rotate: -18 }}
                          animate={{ opacity: 1, scale: 1, rotate: -7 }}
                          exit={{ opacity: 0, transition: { duration: 0.14 } }}
                          transition={reduced ? { duration: 0.22 } : SNAPPY}
                        >
                          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                            <path d="M3 8.5l3.2 3.2L13 4.8" />
                          </svg>
                          Verified
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </div>

        <motion.div className="fx-recoveryticket-actions" style={{ opacity: rowO, y: rowY }}>{children}</motion.div>
      </div>
    </div>
  );
}

export default RecoveryTicket;
