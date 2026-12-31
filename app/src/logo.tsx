import './styles/logo.css';

/* The mark. Two gate plates slid past each other make an S, and the gap between
   them is the channel. Green is the side that is live, metal is the side that is
   sealed. The two halves are the same shape, turned half way round.
   On a 64 grid. public/favicon.svg and three/models.ts draw the same plates. */
export const PLATE = 'M20 8H53a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H36a6 6 0 0 0-6 6a2 2 0 0 1-2 2H20a11 11 0 0 1 0-22z';

/* Each half is its own svg, so each can fold on its own. After the Kites clip
   "App icon that springs and flips in the dock" by @avstorm. */
export function Mark({ className = '' }: { className?: string }) {
  return (
    <span className={`logo-mark ${className}`} aria-hidden="true">
      <svg viewBox="0 0 64 64" className="up"><path d={PLATE} /></svg>
      <svg viewBox="0 0 64 64" className="dn"><path d={PLATE} transform="rotate(180 32 32)" /></svg>
    </span>
  );
}
