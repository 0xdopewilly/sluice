import type { ReactNode } from 'react';
import { okLink } from '../links';
import './Scan.css';

/* One thing on X Layer, two explorers. Some networks block okx.com, and OKLink is sometimes behind, so people get both. */
const Out = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 10.5l5-5M6.5 5.5h4v4" /></svg>;

/** Two short links, for rows. `what` finishes the sentence "Open ... on OKX Explorer". */
export function ScanPair({ href, what }: { href: string; what: string }) {
  return (
    <span className="fx-scan">
      <a href={href} data-exact="" target="_blank" rel="noreferrer" aria-label={`Open ${what} on OKX Explorer`}>OKX<Out /></a>
      <a href={okLink(href)} target="_blank" rel="noreferrer" aria-label={`Open ${what} on OKLink`}>OKLink<Out /></a>
    </span>
  );
}

/** A link with its own words, and the second explorer beside it. */
export function Scan({ href, mono, children }: { href: string; mono?: boolean; children: ReactNode }) {
  return <span className="fx-scan-in"><a className={mono ? 'mono' : undefined} href={href} target="_blank" rel="noreferrer">{children}</a> (<a href={okLink(href)} target="_blank" rel="noreferrer" aria-label="The same on OKLink">OKLink</a>)</span>;
}
