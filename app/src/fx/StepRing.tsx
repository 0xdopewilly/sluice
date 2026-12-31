import './StepRing.css';

/* A ring with one arc for each step. A finished step draws its arc, and the last one closes the ring and turns it into
   a tick. After the Kites clip "Onboarding checklist that completes step by step" by @dev_ya. */
export function StepRing({ done, of }: { done: number; of: number }) {
  const full = done >= of;
  return (
    <svg className={`fx-ring ${full ? 'is-full' : ''}`} viewBox="0 0 48 48" role="img" aria-label={`${done} of ${of} steps done`}>
      <circle className="fx-ring-fill" cx="24" cy="24" r="20" />
      {Array.from({ length: of }, (_, i) => (
        <g key={i} transform={`rotate(${(i * 360) / of - 90} 24 24)`}>
          <circle cx="24" cy="24" r="20" pathLength={of} strokeDasharray={`${full ? 1 : 0.45} ${of}`} />
          <circle className="fx-ring-on" cx="24" cy="24" r="20" pathLength={of} strokeDasharray={`${full ? 1 : 0.45} ${of}`} style={{ strokeDashoffset: i < done ? 0 : 1, transitionDelay: `${i * 60}ms`, opacity: i < done ? 1 : 0 }} />
        </g>
      ))}
      <path d="M15.5 24.5l6 6 11.5-13" pathLength={1} />
    </svg>
  );
}
