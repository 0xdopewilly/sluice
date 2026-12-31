/* Reveal is the scroll reveal from the motion system, under its old name. */
export { Rise as Reveal } from './motion';

/* NumberFlow: digits roll vertically between values.
   `value` is a pre-formatted string, e.g. "1,310", "0.0004", "1.3110".
   Each 0-9 position is a wheel of ten stacked glyphs translated to the right one;
   the CSS transition does the roll. Reduced motion disables the transition (snaps). */
function Digit({ d }: { d: number }) {
  return (
    <span className="nf-wheel" aria-hidden="true">
      <span className="nf-col" style={{ transform: `translateY(-${d}em)` }}>
        {Array.from({ length: 10 }, (_, i) => <span key={i}>{i}</span>)}
      </span>
    </span>
  );
}

export function NumberFlow({ value }: { value: string }) {
  return (
    <span className="nf" role="img" aria-label={value}>
      {value.split('').map((ch, i) =>
        /[0-9]/.test(ch)
          ? <Digit key={i} d={Number(ch)} />
          : <span key={i} className="nf-sep" aria-hidden="true">{ch}</span>
      )}
    </span>
  );
}
