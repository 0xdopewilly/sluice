import type { ReactNode } from 'react';

/* Settings most people never need, one press away. */
export function More({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return <details className="sw-more" open={open}><summary>{label}</summary><div>{children}</div></details>;
}
