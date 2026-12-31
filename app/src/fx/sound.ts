/* The noises of the robbery: a dial that ticks, a bolt that slides, a lock that says no. Made here, no sound files.
   Nothing plays before the visitor touches something, and one button turns it all off. */
let ctx: AudioContext | null = null, off = false;
try { off = localStorage.getItem('sluice.quiet') === '1'; } catch { /* a private window */ }
export const quiet = () => off;
export const setQuiet = (v: boolean) => { off = v; try { localStorage.setItem('sluice.quiet', v ? '1' : '0'); } catch { /* it lasts until the page closes */ } };
function tone(at: number, long: number, from: number, to: number, loud: number, kind: OscillatorType = 'sine') {
  const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + at; o.type = kind;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(.0001, t + long); o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + long);
}
const play = (f: () => void) => { if (off) return; try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); f(); } catch { /* no sound here */ } };
export const tick = () => play(() => tone(0, .025, 2100, 900, .035, 'square'));
export const flip = () => play(() => tone(0, .06, 700, 1300, .05, 'triangle'));
export const nope = () => play(() => { tone(0, .16, 190, 120, .12, 'triangle'); tone(.11, .2, 150, 84, .12, 'triangle'); });
export const pass = () => play(() => tone(0, .12, 520, 780, .07, 'triangle'));
export const clunk = () => play(() => { tone(0, .3, 150, 44, .32); tone(.02, .5, 466, 440, .06, 'triangle'); tone(.3, .55, 932, 930, .05, 'triangle'); tone(.42, .8, 1244, 1240, .05, 'triangle'); });
