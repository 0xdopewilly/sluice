import { useEffect, useState } from 'react';
import { NumberFlow } from '../ui';
import { ROUND_ENDS } from '../site';

/* Counts the robbery down, second by second. The digits roll like the ones in the Kites clip "Counter with buttery
   rolling digits" by @nater02. */
const two = (n: number) => String(n).padStart(2, '0');

/** True while the 24 hours are running. Checks again every second, so the page changes by itself when they end. */
export function useRound() {
  const [now, setNow] = useState(Date.now);
  const on = now < ROUND_ENDS;
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return { on, left: Math.max(0, ROUND_ENDS - now) };
}
/** The end of the round on the visitor's own clock. */
export const endsHere = () => new Date(ROUND_ENDS).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function RoundClock() {
  const { on, left } = useRound(), s = Math.floor(left / 1000);
  if (!on) return <p className="df-clock is-over"><span>The 24 hours are over.</span></p>;
  return (
    <p className="df-clock" role="timer">
      <b><NumberFlow value={`${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`} /></b>
      <span>left. It ends {endsHere()} on your clock.</span>
    </p>
  );
}
